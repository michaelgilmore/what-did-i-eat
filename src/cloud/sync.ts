import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { cloud } from '@/config/cloud';
import {
  claimMeals,
  clearMeals,
  finishChange,
  getPendingMeals,
  rejectChange,
  replaceSyncedMeals,
} from '@/storage/meals';
import { downloadMeals, RejectedError, removeMeal, uploadMeal } from './api';
import {
  authorize,
  endSession,
  isSignedIn,
  saveSession,
  SignedOutError,
} from './auth';

export type SyncStatus = {
  state: 'unavailable' | 'signedOut' | 'syncing' | 'synced' | 'failed';
  lastSyncedAt?: Date;
  message?: string;
};

let status: SyncStatus = { state: cloud ? 'signedOut' : 'unavailable' };
const listeners = new Set<() => void>();

function setStatus(next: SyncStatus) {
  status = { lastSyncedAt: status.lastSyncedAt, ...next };
  listeners.forEach((listener) => listener());
}

export const useSyncStatus = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => status,
    () => status,
  );

/** Sends this phone's changes, then takes the server's log as the truth. */
async function syncOnce(): Promise<void> {
  for (const { meal, change } of await getPendingMeals()) {
    try {
      if (change === 'upload') await uploadMeal(meal);
      else await removeMeal(meal.id);
      await finishChange(meal.id, change);
    } catch (error) {
      if (!(error instanceof RejectedError)) throw error;
      // Keep it on the phone, and don't let it hold up the rest.
      await rejectChange(meal.id, error.message);
    }
  }
  await replaceSyncedMeals(await downloadMeals());
}

let running: Promise<void> | undefined;
let runAgain = false;
let signingOut = false;

/**
 * Syncs if signed in. Never throws: the outcome is in the status. A call during
 * a sync makes it run once more, so that a change made meanwhile isn't missed.
 */
export function sync(): Promise<void> {
  if (!cloud || signingOut) return Promise.resolve();
  if (running) {
    runAgain = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        runAgain = false;
        if (!(await isSignedIn())) {
          // Keep the reason if the sign-in just expired.
          setStatus({ state: 'signedOut', message: status.message });
          return;
        }
        setStatus({ state: 'syncing' });
        await syncOnce();
      } while (runAgain && !signingOut);
      setStatus({ state: 'synced', lastSyncedAt: new Date() });
    } catch (error) {
      if (error instanceof SignedOutError) {
        setStatus({ state: 'signedOut', message: error.message });
      } else {
        console.warn('Sync failed', error);
        setStatus({
          state: 'failed',
          message: "Couldn't reach the cloud. It will try again later.",
        });
      }
    } finally {
      running = undefined;
    }
  })();
  return running;
}

/** Throws if sign-in fails. Does nothing if the user closes the sign-in page. */
export async function signIn(): Promise<void> {
  const session = await authorize();
  if (!session) return;
  // Before saving, so that one person's meals never go to another's account.
  await claimMeals(session.userId);
  await saveSession(session);
  setStatus({ state: 'syncing' });
  await sync();
}

/** Signs out and removes the meals from this phone. */
export async function signOut(): Promise<void> {
  signingOut = true;
  try {
    await running;
    await endSession();
    await clearMeals();
    status = { state: 'signedOut' };
    setStatus(status);
  } finally {
    signingOut = false;
  }
}

/** Syncs now and whenever the app comes to the front. Returns a stop function. */
export function startSync(): () => void {
  void sync();
  const subscription = AppState.addEventListener('change', (state) => {
    if (state === 'active') void sync();
  });
  return () => subscription.remove();
}
