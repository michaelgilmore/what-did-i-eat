import { createPublicKey, verify } from 'node:crypto';

export interface AuthConfig {
  /** https://cognito-idp.<region>.amazonaws.com/<user pool id> */
  issuer: string;
  allowedClientIds: string[];
}

type Jwk = { kid: string; kty: string; n: string; e: string };

let cache: { keys: Jwk[]; fetchedAt: number } | undefined;

async function findKey(issuer: string, kid: string): Promise<Jwk | undefined> {
  const cached = cache?.keys.find((k) => k.kid === kid);
  if (cached) return cached;
  // An unknown key can mean that Cognito rotated its keys. Refetch, but no more
  // than once a minute, so that made-up key ids can't cause a flood of requests.
  if (cache && Date.now() - cache.fetchedAt < 60_000) return undefined;
  const response = await fetch(`${issuer}/.well-known/jwks.json`);
  if (!response.ok) throw new Error(`Could not load signing keys: HTTP ${response.status}`);
  cache = { keys: ((await response.json()) as { keys: Jwk[] }).keys, fetchedAt: Date.now() };
  return cache.keys.find((k) => k.kid === kid);
}

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

/**
 * Checks a Cognito access token and returns the user's id, or undefined if the
 * token isn't valid for this server.
 */
export async function verifyAccessToken(
  authorization: string | undefined,
  resource: string,
  config: AuthConfig,
): Promise<string | undefined> {
  const parts = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/i.exec(authorization ?? '');
  if (!parts) return undefined;
  const [, header = '', payload = '', signature = ''] = parts;

  let head: any;
  let claims: any;
  try {
    head = decode(header);
    claims = decode(payload);
  } catch {
    return undefined;
  }
  if (head?.alg !== 'RS256' || typeof head.kid !== 'string') return undefined;

  const jwk = await findKey(config.issuer, head.kid);
  if (!jwk) return undefined;
  const signed = verify(
    'RSA-SHA256',
    Buffer.from(`${header}.${payload}`),
    createPublicKey({ key: jwk, format: 'jwk' }),
    Buffer.from(signature, 'base64url'),
  );
  if (!signed) return undefined;

  const valid =
    claims.iss === config.issuer &&
    claims.token_use === 'access' &&
    typeof claims.exp === 'number' &&
    claims.exp > Date.now() / 1000 &&
    config.allowedClientIds.includes(claims.client_id) &&
    // Cognito adds aud only when the client asked for a token for one resource.
    (claims.aud === undefined || [claims.aud].flat().includes(resource)) &&
    typeof claims.sub === 'string' &&
    claims.sub !== '';
  return valid ? claims.sub : undefined;
}
