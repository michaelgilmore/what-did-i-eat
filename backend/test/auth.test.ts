import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, sign } from 'node:crypto';
import { before, test } from 'node:test';

import { createHandler, type HttpEvent } from '../src/handler';
import { FakeDb } from './fake-db';

const ISSUER = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_test';
const HOST = 'abc.execute-api.us-east-1.amazonaws.com';
const LOGIN = 'https://whatdidieat-test.auth.us-east-1.amazoncognito.com';

const good = generateKeyPairSync('rsa', { modulusLength: 2048 });
const bad = generateKeyPairSync('rsa', { modulusLength: 2048 });
const handle = createHandler({
  db: new FakeDb(),
  table: 'table',
  timeZone: 'America/New_York',
  issuer: ISSUER,
  allowedClientIds: ['claude'],
  loginUrl: LOGIN,
});

before(() => {
  const jwk = { ...good.publicKey.export({ format: 'jwk' }), kid: 'k1' };
  globalThis.fetch = (async (url: string) => {
    assert.equal(url, `${ISSUER}/.well-known/jwks.json`);
    return Response.json({ keys: [jwk] });
  }) as any;
});

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

const claims = {
  iss: ISSUER,
  sub: 'mike',
  token_use: 'access',
  client_id: 'claude',
  exp: Math.floor(Date.now() / 1000) + 3600,
};

function token(overrides: object = {}, key = good.privateKey, kid = 'k1') {
  const body = `${encode({ alg: 'RS256', kid })}.${encode({ ...claims, ...overrides })}`;
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`;
}

const request = async (method: string, rawPath: string, rest: Partial<HttpEvent> = {}) => {
  const response: any = await handle({
    rawPath,
    headers: {},
    requestContext: { domainName: HOST, http: { method } },
    ...rest,
  });
  return { ...response, json: response.body && JSON.parse(response.body) };
};

const ping = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' });
const post = (jwt?: string) =>
  request('POST', '/mcp', { headers: jwt ? { authorization: `Bearer ${jwt}` } : {}, body: ping });

test('accepts a valid access token, with or without a matching audience', async () => {
  assert.equal((await post(token())).statusCode, 200);
  assert.equal((await post(token({ aud: `https://${HOST}/mcp` }))).statusCode, 200);
});

test('rejects every other token', async () => {
  const unsigned = `${encode({ alg: 'none', kid: 'k1' })}.${encode(claims)}.x`;
  const hmacBody = `${encode({ alg: 'HS256', kid: 'k1' })}.${encode(claims)}`;
  const pem = good.publicKey.export({ type: 'spki', format: 'pem' });
  const hmac = `${hmacBody}.${createHmac('sha256', pem).update(hmacBody).digest('base64url')}`;
  const [head, , signature] = token().split('.');

  const cases: Record<string, string | undefined> = {
    missing: undefined,
    garbage: 'a.b.c',
    expired: token({ exp: 1 }),
    'no expiry': token({ exp: undefined }),
    'ID token': token({ token_use: 'id' }),
    'other client': token({ client_id: 'other' }),
    'other issuer': token({ iss: 'https://evil.example' }),
    'other audience': token({ aud: 'https://other.example/mcp' }),
    'wrong key': token({}, bad.privateKey),
    'unknown key id': token({}, good.privateKey, 'k2'),
    'changed payload': `${head}.${encode({ ...claims, sub: 'eve' })}.${signature}`,
    unsigned,
    hmac,
  };
  for (const [name, jwt] of Object.entries(cases)) {
    const response = await post(jwt);
    assert.equal(response.statusCode, 401, name);
    assert.match(
      response.headers['www-authenticate'],
      /resource_metadata="https:\/\/abc\..*\/\.well-known\/oauth-protected-resource\/mcp"/,
    );
  }
});

test('sign-in discovery leads from the MCP server to Cognito', async () => {
  const resource = (await request('GET', '/.well-known/oauth-protected-resource/mcp')).json;
  assert.equal(resource.resource, `https://${HOST}/mcp`);
  assert.deepEqual(resource.authorization_servers, [`https://${HOST}`]);

  const server = (await request('GET', '/.well-known/oauth-authorization-server')).json;
  assert.equal(server.issuer, resource.authorization_servers[0]);
  assert.equal(server.authorization_endpoint, `${LOGIN}/oauth2/authorize`);
  assert.deepEqual(server.code_challenge_methods_supported, ['S256']);
});

test('other requests', async () => {
  const headers = { authorization: `Bearer ${token()}` };
  assert.equal((await request('GET', '/mcp', { headers })).statusCode, 405);
  assert.equal((await request('GET', '/')).statusCode, 404);
  const body = Buffer.from(ping).toString('base64');
  const encoded = await request('POST', '/mcp', { headers, body, isBase64Encoded: true });
  assert.deepEqual(encoded.json.result, {});
});

test("the app's API needs the same sign-in", async () => {
  assert.equal((await request('GET', '/entries')).statusCode, 401);
  const headers = { authorization: `Bearer ${token()}` };
  const entries = await request('GET', '/entries', { headers });
  assert.equal(entries.statusCode, 200);
  assert.deepEqual(entries.json, { entries: [] });
  assert.equal((await request('DELETE', '/entries/x', { headers })).statusCode, 204);
});
