import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

import { handleApi } from './api';
import { type AuthConfig, verifyAccessToken } from './auth';
import { handleMcp } from './mcp';
import { FoodStore } from './store';

/** The parts of an API Gateway HTTP API (payload 2.0) event that are used here. */
export interface HttpEvent {
  rawPath: string;
  queryStringParameters?: Record<string, string | undefined>;
  headers: Record<string, string | undefined>;
  requestContext: { domainName: string; http: { method: string } };
  body?: string;
  isBase64Encoded?: boolean;
}

export interface Config extends AuthConfig {
  db: Pick<DynamoDBDocumentClient, 'send'>;
  table: string;
  timeZone: string;
  loginUrl: string;
}

const json = (statusCode: number, body: unknown, headers: Record<string, string> = {}) => ({
  statusCode,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

export const createHandler = (config: Config) => async (event: HttpEvent) => {
  const { method } = event.requestContext.http;
  const origin = `https://${event.requestContext.domainName}`;
  const resource = `${origin}/mcp`;

  if (method === 'GET') {
    switch (event.rawPath) {
      case '/.well-known/oauth-protected-resource':
      case '/.well-known/oauth-protected-resource/mcp':
        return json(200, {
          resource,
          authorization_servers: [origin],
          scopes_supported: ['openid'],
          bearer_methods_supported: ['header'],
        });
      // Sign-in and tokens are Cognito's. Its own metadata doesn't say that it
      // supports PKCE, which MCP clients check, so this server describes it.
      case '/.well-known/oauth-authorization-server':
        return json(200, {
          issuer: origin,
          authorization_endpoint: `${config.loginUrl}/oauth2/authorize`,
          token_endpoint: `${config.loginUrl}/oauth2/token`,
          revocation_endpoint: `${config.loginUrl}/oauth2/revoke`,
          response_types_supported: ['code'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
          scopes_supported: ['openid'],
        });
    }
  }

  const isApi = event.rawPath === '/entries' || event.rawPath.startsWith('/entries/');
  if (event.rawPath !== '/mcp' && !isApi) return json(404, { error: 'not_found' });

  const userId = await verifyAccessToken(event.headers.authorization, resource, config);
  if (!userId) {
    const metadata = `${origin}/.well-known/oauth-protected-resource/mcp`;
    return json(
      401,
      { error: 'invalid_token' },
      { 'www-authenticate': `Bearer resource_metadata="${metadata}", scope="openid"` },
    );
  }

  const body = event.isBase64Encoded
    ? Buffer.from(event.body ?? '', 'base64').toString('utf8')
    : (event.body ?? '');
  const store = new FoodStore(config.db, config.table, userId);

  if (isApi) {
    try {
      const query = event.queryStringParameters ?? {};
      const result = await handleApi({ method, path: event.rawPath, query, body }, store);
      return result.body === undefined
        ? { statusCode: result.status }
        : json(result.status, result.body);
    } catch (error) {
      console.error(`${method} /entries failed`, error);
      return json(500, { error: 'Internal error' });
    }
  }

  // No server-to-client stream and no sessions, so GET and DELETE don't apply.
  if (method !== 'POST') return json(405, { error: 'method_not_allowed' }, { allow: 'POST' });
  const response = await handleMcp(body, event.headers['mcp-protocol-version'], {
    store,
    timeZone: config.timeZone,
    now: () => new Date(),
  });
  return response.body === undefined
    ? { statusCode: response.status }
    : json(response.status, response.body);
};

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

let deployed: ReturnType<typeof createHandler> | undefined;

/** Lambda entry point. */
export const handler = (event: HttpEvent) => {
  deployed ??= createHandler({
    db: DynamoDBDocumentClient.from(new DynamoDBClient({}), {
      marshallOptions: { removeUndefinedValues: true },
    }),
    table: env('TABLE_NAME'),
    timeZone: env('TIME_ZONE'),
    issuer: env('USER_POOL_ISSUER'),
    allowedClientIds: env('ALLOWED_CLIENT_IDS').split(','),
    loginUrl: env('LOGIN_URL'),
  });
  return deployed(event);
};
