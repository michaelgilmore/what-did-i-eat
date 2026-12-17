import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { handleApi } from '../src/api';
import { FoodStore } from '../src/store';
import { FakeDb } from './fake-db';

let db: FakeDb;

beforeEach(() => {
  db = new FakeDb();
});

const send = (method: string, path: string, body?: unknown, cursor?: string, user = 'mike') =>
  handleApi(
    { method, path, query: { cursor }, body: body === undefined ? '' : JSON.stringify(body) },
    new FoodStore(db, 'table', user),
  ) as Promise<{ status: number; body: any }>;

const entry = (entryId: string, date = '2026-12-16', extra: object = {}) => ({
  entryId,
  date,
  meal: 'lunch',
  food: 'soup',
  createdAt: '2026-12-16T17:00:00.000Z',
  ...extra,
});

async function all(user?: string) {
  const entries: any[] = [];
  let cursor: string | undefined;
  do {
    const { status, body } = await send('GET', '/entries', undefined, cursor, user);
    assert.equal(status, 200);
    entries.push(...body.entries);
    cursor = body.cursor;
  } while (cursor);
  return entries;
}

test('creates entries and reads every page, newest day first', async () => {
  for (const day of [11, 15, 12, 14, 13]) {
    assert.equal((await send('POST', '/entries', entry(`e${day}`, `2026-12-${day}`))).status, 201);
  }
  assert.deepEqual((await all()).map((e) => e.entryId), ['e15', 'e14', 'e13', 'e12', 'e11']);
  assert.equal((await all())[0].createdAt, '2026-12-16T17:00:00.000Z');
});

test("repeating a create doesn't undo a later change", async () => {
  await send('POST', '/entries', entry('a'));
  const store = new FoodStore(db, 'table', 'mike');
  await store.replace({ ...(await store.get('a'))!, food: 'stew' });
  assert.equal((await send('POST', '/entries', entry('a'))).status, 200);
  assert.deepEqual((await all()).map((e) => e.food), ['stew']);
});

test('deletes, also when repeated', async () => {
  await send('POST', '/entries', entry('a'));
  assert.equal((await send('DELETE', '/entries/a')).status, 204);
  assert.equal((await send('DELETE', '/entries/a')).status, 204);
  assert.deepEqual(await all(), []);
});

test('keeps users apart', async () => {
  await send('POST', '/entries', entry('a'));
  await send('DELETE', '/entries/a', undefined, undefined, 'eve');
  assert.deepEqual(await all('eve'), []);
  assert.equal((await all()).length, 1);
  const forged = Buffer.from(
    JSON.stringify({ entryId: 'a', eatenAt: '2026-12-16', userId: 'mike' }),
  ).toString('base64url');
  assert.equal((await send('GET', '/entries', undefined, forged, 'eve')).status, 400);
});

test('rejects bad requests', async () => {
  const bad = [
    undefined,
    null,
    entry('a b'),
    entry('a', '2026-02-30'),
    entry('a', undefined, { calories: null }),
    entry('a', undefined, { calories: -1 }),
    entry('a', undefined, { meal: 'brunch' }),
    entry('a', undefined, { userId: 'eve' }),
    entry('a', undefined, { createdAt: 'yesterday' }),
  ];
  for (const body of bad) assert.equal((await send('POST', '/entries', body)).status, 400);
  assert.equal((await send('GET', '/entries', undefined, 'zzz')).status, 400);
  assert.equal((await send('PUT', '/entries')).status, 404);
  assert.equal((await send('DELETE', '/entries/a/b')).status, 404);
  assert.equal(db.items.size, 0);
});
