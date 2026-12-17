import { cloud } from '@/config/cloud';
import type { Meal, MealType } from '@/storage/meals';
import { getAccessToken, SignedOutError } from './auth';
import { fetchWithTimeout } from './http';

/** The server will never accept this meal as it is, so retrying is no use. */
export class RejectedError extends Error {}

/** An entry as the backend stores it. See documentation/backend-architecture.md. */
type Entry = {
  entryId: string;
  date: string;
  time?: string;
  meal: MealType;
  food: string;
  quantity?: number;
  unit?: string;
  calories?: number;
  proteinGrams?: number;
  carbsGrams?: number;
  fatGrams?: number;
  nutritionEstimated?: boolean;
  createdAt: string;
};

const fromEntry = (e: Entry): Meal => ({
  id: e.entryId,
  name: e.food,
  type: e.meal,
  date: e.date,
  time: e.time,
  quantity: e.quantity,
  unit: e.unit,
  calories: e.calories,
  protein: e.proteinGrams,
  carbs: e.carbsGrams,
  fat: e.fatGrams,
  estimated: e.nutritionEstimated,
  createdAt: e.createdAt,
});

async function request(method: string, path: string, body?: object) {
  const send = (token: string) =>
    fetchWithTimeout(`${cloud?.apiUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    });

  const token = await getAccessToken();
  let response = await send(token);
  if (response.status === 401) {
    response = await send(await getAccessToken(token));
    if (response.status === 401) {
      throw new SignedOutError('The server refused your sign-in.');
    }
  }
  if (response.status === 400) {
    throw new RejectedError((await response.json()).error);
  }
  if (!response.ok) throw new Error(`The server answered ${response.status}.`);
  return response;
}

/** Safe to repeat: the server ignores an id that it already has. */
export async function uploadMeal(meal: Meal): Promise<void> {
  await request('POST', '/entries', {
    entryId: meal.id,
    date: meal.date,
    time: meal.time,
    meal: meal.type,
    food: meal.name,
    calories: meal.calories,
    proteinGrams: meal.protein,
    carbsGrams: meal.carbs,
    fatGrams: meal.fat,
    createdAt: meal.createdAt,
  });
}

/** Safe to repeat: deleting a missing meal succeeds. */
export async function removeMeal(id: string): Promise<void> {
  await request('DELETE', `/entries/${id}`);
}

export async function downloadMeals(): Promise<Meal[]> {
  const meals: Meal[] = [];
  let cursor: string | undefined;
  do {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    const page: { entries: Entry[]; cursor?: string } = await (
      await request('GET', `/entries${query}`)
    ).json();
    meals.push(...page.entries.map(fromEntry));
    cursor = page.cursor;
  } while (cursor);
  return meals;
}
