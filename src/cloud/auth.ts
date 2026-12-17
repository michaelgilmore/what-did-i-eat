import { AuthRequest, Prompt, ResponseType } from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';

import { cloud } from '@/config/cloud';
import { fetchWithTimeout } from './http';

/**
 * Must match APP_CALLBACK_URL in backend/lib/stack.ts. It points at the Account
 * tab because Expo Router also opens this address when the browser returns.
 */
const REDIRECT_URL = 'whatdidieat://account';
const REFRESH_TOKEN_KEY = 'refreshToken';

/** There is no usable sign-in, so the user has to sign in again. */
export class SignedOutError extends Error {}

type Access = { token: string; expiresAt: number };
export type NewSession = { access: Access; refreshToken: string; userId: string };

// Only the refresh token is stored. Access tokens last an hour.
let access: Access | undefined;
let refreshing: Promise<string> | undefined;

function requireCloud() {
  if (!cloud) throw new Error("Cloud sync isn't set up in this build.");
  return cloud;
}

const postForm = (path: string, fields: Record<string, string>) =>
  fetchWithTimeout(`${requireCloud().loginUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });

const toAccess = (body: any): Access => ({
  token: body.access_token,
  // A minute early, so that it doesn't expire on the way to the server.
  expiresAt: Date.now() + (body.expires_in - 60) * 1000,
});

function userIdFrom(accessToken: string): string {
  const payload = accessToken.split('.')[1];
  return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).sub;
}

/** Opens the sign-in page. Returns undefined if the user closes it. */
export async function authorize(): Promise<NewSession | undefined> {
  const { loginUrl, clientId } = requireCloud();
  const request = new AuthRequest({
    clientId,
    redirectUri: REDIRECT_URL,
    responseType: ResponseType.Code,
    scopes: ['openid'],
    usePKCE: true,
    // Always ask, or signing out wouldn't let you change accounts.
    prompt: Prompt.Login,
  });
  const result = await request.promptAsync({
    authorizationEndpoint: `${loginUrl}/oauth2/authorize`,
  });
  if (result.type === 'error') {
    throw new Error(result.error?.message ?? 'Sign-in failed.');
  }
  if (result.type !== 'success') return undefined;

  const response = await postForm('/oauth2/token', {
    grant_type: 'authorization_code',
    client_id: clientId,
    code: result.params.code,
    redirect_uri: REDIRECT_URL,
    code_verifier: request.codeVerifier ?? '',
  });
  if (!response.ok) throw new Error(`Sign-in failed (${response.status}).`);
  const body = await response.json();
  return {
    access: toAccess(body),
    refreshToken: body.refresh_token,
    userId: userIdFrom(body.access_token),
  };
}

export async function saveSession(session: NewSession): Promise<void> {
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, session.refreshToken);
  access = session.access;
}

export const isSignedIn = async (): Promise<boolean> =>
  !!cloud && (await SecureStore.getItemAsync(REFRESH_TOKEN_KEY)) !== null;

async function refresh(): Promise<string> {
  const refreshToken = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
  if (!refreshToken) throw new SignedOutError('Signed out');
  const response = await postForm('/oauth2/token', {
    grant_type: 'refresh_token',
    client_id: requireCloud().clientId,
    refresh_token: refreshToken,
  });
  if (response.status === 400) {
    // Cognito no longer accepts the token: it expired or was revoked.
    await forgetSession();
    throw new SignedOutError('Your sign-in expired.');
  }
  if (!response.ok) throw new Error(`Token refresh failed (${response.status})`);
  const body = await response.json();
  if (body.refresh_token) {
    await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, body.refresh_token);
  }
  access = toAccess(body);
  return access.token;
}

/** A token for the API. Pass the old one if the server just rejected it. */
export async function getAccessToken(rejected?: string): Promise<string> {
  if (access && access.token !== rejected && access.expiresAt > Date.now()) {
    return access.token;
  }
  refreshing ??= refresh().finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}

async function forgetSession(): Promise<void> {
  access = undefined;
  await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
}

/** Signs this phone out. Works offline. */
export async function endSession(): Promise<void> {
  const token = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
  await forgetSession();
  if (!token) return;
  try {
    await postForm('/oauth2/revoke', { token, client_id: requireCloud().clientId });
  } catch {
    // Offline. The token is already gone from this phone.
  }
}
