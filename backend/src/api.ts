import * as z from 'zod/v4';

import { calories, date, food, grams, meal, time } from './fields';
import type { FoodStore } from './store';

/**
 * The REST API that the mobile app syncs with. Both writes are safe to repeat,
 * so the app can retry when it doesn't know whether a request got through.
 *
 *   GET    /entries[?cursor=]  newest first, in pages
 *   POST   /entries            create; does nothing if the entryId exists
 *   DELETE /entries/{entryId}  delete; succeeds if it is already gone
 */

const PAGE_SIZE = 500;

export interface ApiRequest {
  method: string;
  path: string;
  query: Record<string, string | undefined>;
  body: string;
}

export interface ApiResponse {
  status: number;
  body?: unknown;
}

const id = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);

const newEntry = z.strictObject({
  entryId: id,
  date,
  time: time.optional(),
  meal,
  food,
  calories: calories.optional(),
  proteinGrams: grams.optional(),
  carbsGrams: grams.optional(),
  fatGrams: grams.optional(),
  /** When the user logged it, which is earlier than now after working offline. */
  createdAt: z.iso.datetime(),
});

const position = z.strictObject({ entryId: z.string(), eatenAt: z.string() });

const badRequest = (message: string): ApiResponse => ({ status: 400, body: { error: message } });

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export async function handleApi(request: ApiRequest, store: FoodStore): Promise<ApiResponse> {
  const { method, path } = request;

  if (path === '/entries' && method === 'GET') {
    const { cursor } = request.query;
    const after = position
      .optional()
      .safeParse(cursor && (parseJson(Buffer.from(cursor, 'base64url').toString()) ?? null));
    if (!after.success && cursor) return badRequest('Invalid cursor');
    const { entries, next } = await store.page(PAGE_SIZE, after.data);
    return {
      status: 200,
      body: { entries, cursor: next && Buffer.from(JSON.stringify(next)).toString('base64url') },
    };
  }

  if (path === '/entries' && method === 'POST') {
    const entry = newEntry.safeParse(parseJson(request.body));
    if (!entry.success) return badRequest(z.prettifyError(entry.error));
    const created = await store.create({ ...entry.data, updatedAt: new Date().toISOString() });
    return { status: created ? 201 : 200, body: { entryId: entry.data.entryId } };
  }

  const entryId = id.safeParse(path.slice('/entries/'.length));
  if (path.startsWith('/entries/') && method === 'DELETE' && entryId.success) {
    await store.remove(entryId.data);
    return { status: 204 };
  }

  return { status: 404, body: { error: 'Not found' } };
}
