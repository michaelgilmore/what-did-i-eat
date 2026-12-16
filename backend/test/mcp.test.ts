import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { handleMcp } from '../src/mcp';
import { FoodStore } from '../src/store';
import { FakeDb } from './fake-db';

let db: FakeDb;
// 02:30 UTC on the 17th is still the evening of the 16th in New York.
const now = () => new Date('2026-12-17T02:30:00Z');

beforeEach(() => {
  db = new FakeDb();
});

const send = (message: unknown, version?: string, user = 'mike') =>
  handleMcp(typeof message === 'string' ? message : JSON.stringify(message), version, {
    store: new FoodStore(db, 'table', user),
    timeZone: 'America/New_York',
    now,
  }) as Promise<{ status: number; body: any }>;

async function call(name: string, args: unknown, user?: string) {
  const { status, body } = await send(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    '2025-11-25',
    user,
  );
  assert.equal(status, 200);
  return body.result;
}

const ok = async (name: string, args: unknown, user?: string) => {
  const result = await call(name, args, user);
  assert.equal(result.isError, undefined, result.content[0].text);
  assert.deepEqual(JSON.parse(result.content[0].text), JSON.parse(JSON.stringify(result.structuredContent)));
  return result.structuredContent;
};

const fails = async (name: string, args: unknown, pattern: RegExp) => {
  const result = await call(name, args);
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, pattern);
};

test('handshake', async () => {
  const init = (protocolVersion: string) =>
    send({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion } });
  assert.equal((await init('2025-06-18')).body.result.protocolVersion, '2025-06-18');
  assert.equal((await init('1999-01-01')).body.result.protocolVersion, '2025-11-25');
  assert.equal((await init('2025-06-18')).body.id, 0);
  const note = await send({ jsonrpc: '2.0', method: 'notifications/initialized' }, '2025-11-25');
  assert.deepEqual(note, { status: 202 });
});

test('a 2026-07-28 request gets a 400 that makes the client fall back', async () => {
  const response = await send(
    { jsonrpc: '2.0', id: 1, method: 'server/discover', params: {} },
    '2026-07-28',
  );
  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, -32600);
});

test('bad messages', async () => {
  assert.equal((await send('{')).body.error.code, -32700);
  assert.equal((await send('null')).body.error.code, -32600);
  assert.equal((await send([])).body.error.code, -32600);
  assert.equal((await send({ jsonrpc: '2.0', id: 1, method: 'nope' })).body.error.code, -32601);
  const unknown = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'nope' } };
  assert.equal((await send(unknown)).body.error.code, -32602);
});

test('lists the tools with object schemas', async () => {
  const { tools } = (await send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).body.result;
  assert.deepEqual(
    tools.map((t: any) => t.name),
    ['log_food', 'get_food_log', 'update_food_entry', 'delete_food_entry'],
  );
  for (const tool of tools) {
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal('run' in tool, false);
  }
});

test('logs a meal for today in the local time zone and reads it back', async () => {
  const { saved } = await ok('log_food', {
    meal: 'breakfast',
    items: [
      { food: 'eggs', quantity: 2, calories: 140, proteinGrams: 12.4, nutritionEstimated: true },
      { food: 'toast', quantity: 1, unit: 'slice' },
    ],
  });
  assert.equal(saved.length, 2);
  assert.equal(saved[0].date, '2026-12-16');

  const log = await ok('get_food_log', {});
  assert.equal(log.days.length, 1);
  assert.equal(log.days[0].entries.length, 2);
  assert.deepEqual(log.days[0].totals, {
    calories: 140,
    proteinGrams: 12.4,
    carbsGrams: 0,
    fatGrams: 0,
    entriesWithoutCalories: 1,
    includesEstimates: true,
  });
  assert.equal('userId' in log.days[0].entries[0], false);
});

test('reads a range in order, across pages, including late on the last day', async () => {
  const log = (date: string, time: string | undefined, food: string) =>
    ok('log_food', { meal: 'snack', date, time, items: [{ food }] });
  await log('2026-12-11', '23:59', 'd');
  await log('2026-12-12', '00:00', 'outside');
  await log('2026-12-10', '09:00', 'b');
  await log('2026-12-10', undefined, 'a');
  await log('2026-12-11', '08:00', 'c');
  await log('2026-12-09', '23:59', 'outside');
  const { days } = await ok('get_food_log', { startDate: '2026-12-10', endDate: '2026-12-11' });
  assert.deepEqual(
    days.map((d: any) => [d.date, d.entries.map((e: any) => e.food).join('')]),
    [['2026-12-10', 'ab'], ['2026-12-11', 'cd']],
  );
});

test('updates an entry, and moving it to another day moves it in the log', async () => {
  const { saved } = await ok('log_food', {
    meal: 'lunch',
    items: [{ food: 'soup', quantity: 1, calories: 200, nutritionEstimated: true }],
  });
  const id = saved[0].entryId;
  const { updated } = await ok('update_food_entry', {
    entryId: id,
    date: '2026-12-15',
    quantity: 2,
    calories: null,
  });
  assert.equal(updated.quantity, 2);
  assert.equal(updated.food, 'soup');
  assert.equal('calories' in updated, false);
  assert.equal('nutritionEstimated' in updated, false);
  assert.equal((await ok('get_food_log', {})).days.length, 0);
  const moved = await ok('get_food_log', { startDate: '2026-12-15' });
  assert.equal(moved.days[0].entries[0].entryId, id);
  await fails('update_food_entry', { entryId: id }, /No changes/);
  await fails('update_food_entry', { entryId: 'x', food: 'y' }, /No entry/);
});

test('deletes an entry once', async () => {
  const { saved } = await ok('log_food', { meal: 'snack', items: [{ food: 'apple' }] });
  const id = saved[0].entryId;
  assert.equal((await ok('delete_food_entry', { entryId: id })).deleted.food, 'apple');
  await fails('delete_food_entry', { entryId: id }, /No entry/);
});

test("one user can't see or change another user's entries", async () => {
  const { saved } = await ok('log_food', { meal: 'snack', items: [{ food: 'apple' }] });
  assert.deepEqual((await ok('get_food_log', {}, 'someone-else')).days, []);
  const result = await call('delete_food_entry', { entryId: saved[0].entryId }, 'someone-else');
  assert.equal(result.isError, true);
  assert.equal(db.items.size, 1);
});

test('rejects bad input without saving', async () => {
  const items = [{ food: 'apple' }];
  await fails('log_food', { meal: 'brunch', items }, /meal/);
  await fails('log_food', { meal: 'snack', items: [] }, /items/);
  await fails('log_food', { meal: 'snack', items: [{ food: ' ' }] }, /food/);
  await fails('log_food', { meal: 'snack', items, date: '2026-02-30' }, /calendar/);
  await fails('log_food', { meal: 'snack', items, time: '24:00' }, /time/);
  await fails('log_food', { meal: 'snack', items, userId: 'x' }, /userId/);
  await fails('get_food_log', { startDate: '2026-12-02', endDate: '2026-12-01' }, /before/);
  await fails('get_food_log', { startDate: '2026-01-01', endDate: '2026-12-01' }, /fewer/);
  assert.equal(db.items.size, 0);
});

test('hides the details of an internal error', async (t) => {
  t.mock.method(console, 'error', () => {});
  db.send = async () => {
    throw new Error('secret table arn');
  };
  const result = await call('get_food_log', {});
  assert.equal(result.isError, true);
  assert.doesNotMatch(result.content[0].text, /secret/);
});
