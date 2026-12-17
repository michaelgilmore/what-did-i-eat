import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { useSyncExternalStore } from 'react';

import { localDate, localTime } from '@/utils/dates';

export const MEAL_TYPES = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type MealType = (typeof MEAL_TYPES)[number];

export type Meal = {
  id: string;
  name: string;
  type: MealType;
  /** YYYY-MM-DD, local time. */
  date: string;
  /** HH:MM, local time. Missing if it was logged without a time. */
  time?: string;
  quantity?: number;
  unit?: string;
  // Missing means unknown, which is not the same as zero.
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  /** The nutrition numbers are a guess. */
  estimated?: boolean;
  createdAt: string;
};

/** What the server still has to be told about a meal. */
export type Change = 'upload' | 'delete';

type StoredMeal = Meal & { pending?: Change; rejected?: string };

const MEALS_KEY = 'meals';
const OWNER_KEY = 'mealsOwner';

let stored: StoredMeal[] | undefined;
let visible: Meal[] = [];
let problems: string[] = [];
let waiting = 0;
const listeners = new Set<() => void>();

/** A guess for meals without a type, from the hour they were eaten. */
export function guessMealType(when: Date): MealType {
  const hour = when.getHours();
  if (hour >= 4 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 15) return 'lunch';
  if (hour >= 17 && hour < 21) return 'dinner';
  return 'snack';
}

/** Meals saved before cloud sync had no date or type, and were never uploaded. */
function upgrade(old: any): StoredMeal {
  if (old.date) return old;
  const when = new Date(old.createdAt);
  return {
    id: old.id,
    name: old.name,
    type: guessMealType(when),
    date: localDate(when),
    time: localTime(when),
    calories: old.calories ?? undefined,
    protein: old.protein ?? undefined,
    carbs: old.carbs ?? undefined,
    fat: old.fat ?? undefined,
    createdAt: old.createdAt,
    pending: 'upload',
  };
}

const newestFirst = (a: Meal, b: Meal) =>
  b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);

function publish(meals: StoredMeal[]) {
  stored = meals;
  visible = meals.filter((m) => m.pending !== 'delete').sort(newestFirst);
  waiting = meals.filter((m) => m.pending && !m.rejected).length;
  problems = meals.filter((m) => m.rejected).map((m) => m.name);
  listeners.forEach((listener) => listener());
}

// Changes run one at a time, so that a sync and a tap can't overwrite each other.
let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
}

async function load(): Promise<StoredMeal[]> {
  if (!stored) {
    const data = await AsyncStorage.getItem(MEALS_KEY);
    publish(data ? JSON.parse(data).map(upgrade) : []);
  }
  return stored ?? [];
}

const change = (update: (meals: StoredMeal[]) => StoredMeal[]) =>
  enqueue(async () => {
    const next = update(await load());
    await AsyncStorage.setItem(MEALS_KEY, JSON.stringify(next));
    publish(next);
  });

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!stored) {
    enqueue(load).catch((error) => console.error('Could not load meals', error));
  }
  return () => {
    listeners.delete(listener);
  };
}

const NONE: never[] = [];

/** Every meal, newest first. Updates when a meal changes here or in the cloud. */
export const useMeals = (): Meal[] =>
  useSyncExternalStore(subscribe, () => visible, () => NONE);

/** How many changes are waiting for a sync. */
export const useWaitingCount = (): number =>
  useSyncExternalStore(subscribe, () => waiting, () => 0);

/** Names of the meals that the server refused. */
export const useProblemMeals = (): string[] =>
  useSyncExternalStore(subscribe, () => problems, () => NONE);

export const addMeal = (
  meal: Pick<Meal, 'name' | 'type' | 'calories' | 'protein' | 'carbs' | 'fat'>,
): Promise<void> => {
  const now = new Date();
  return change((meals) => [
    {
      ...meal,
      id: randomUUID(),
      date: localDate(now),
      time: localTime(now),
      createdAt: now.toISOString(),
      pending: 'upload',
    },
    ...meals,
  ]);
};

/** Hides the meal now. It is dropped once the server has deleted it too. */
export const deleteMeal = (id: string): Promise<void> =>
  change((meals) =>
    meals.map((m) =>
      m.id === id ? { ...m, pending: 'delete', rejected: undefined } : m,
    ),
  );

// --- For cloud/sync.ts ------------------------------------------------------

export const getPendingMeals = () =>
  enqueue(async () =>
    (await load()).flatMap((meal) =>
      meal.pending ? [{ meal: meal as Meal, change: meal.pending }] : [],
    ),
  );

/** The server has this change. If the meal changed again meanwhile, that stays. */
export const finishChange = (id: string, done: Change): Promise<void> =>
  change((meals) =>
    meals.flatMap((m) => {
      if (m.id !== id || m.pending !== done) return [m];
      return done === 'delete'
        ? []
        : [{ ...m, pending: undefined, rejected: undefined }];
    }),
  );

export const rejectChange = (id: string, reason: string): Promise<void> =>
  change((meals) =>
    meals.map((m) => (m.id === id ? { ...m, rejected: reason } : m)),
  );

/** Takes over the server's log, except where this phone has newer changes. */
export const replaceSyncedMeals = (fromServer: Meal[]): Promise<void> =>
  change((meals) => {
    const pending = meals.filter((m) => m.pending);
    const ids = new Set(pending.map((m) => m.id));
    return [...pending, ...fromServer.filter((m) => !ids.has(m.id))];
  });

/** Ties the meals on this phone to one account, or throws if they have another. */
export const claimMeals = (userId: string): Promise<void> =>
  enqueue(async () => {
    const owner = await AsyncStorage.getItem(OWNER_KEY);
    if (owner && owner !== userId) {
      throw new Error(
        'This phone has meals from another account. Sign in to that account, then sign out to remove them.',
      );
    }
    await AsyncStorage.setItem(OWNER_KEY, userId);
  });

export const clearMeals = (): Promise<void> =>
  enqueue(async () => {
    await AsyncStorage.multiRemove([MEALS_KEY, OWNER_KEY]);
    publish([]);
  });
