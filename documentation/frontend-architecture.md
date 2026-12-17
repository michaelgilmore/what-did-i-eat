# Frontend architecture

What Did I Eat is an Expo and React Native app for logging meals and tracking calories, protein, carbs and fat. The code is in `src/`.

**Status (December 16, 2026):** version 1.0.0, with cloud sync written and tested against the backend code on a computer. It hasn't been run on a phone with the deployed backend yet.

## Technology

| Area | Choice |
| --- | --- |
| Framework | Expo SDK 58, React Native 0.88, React 19.3 |
| Language | TypeScript, strict mode |
| Navigation | Expo Router, with file-based and typed routes |
| Storage | AsyncStorage for meals, `expo-secure-store` for the sign-in |
| Sign-in | `expo-auth-session` with the Cognito sign-in page |
| Reminders | `expo-notifications`, scheduled on the device |
| Builds | EAS, with development, preview and production profiles in `eas.json` |
| Compiler | React Compiler is on |

## Overview

```mermaid
flowchart TD
  root["_layout.tsx (Stack)"] --> tabs["(tabs)/_layout.tsx (Tabs)"]
  tabs --> home["Home: index.tsx"]
  tabs --> add["Add Meal: add-meal.tsx"]
  tabs --> all["All Meals: meals.tsx"]
  tabs --> account["Account: account.tsx"]
  home --> grid[MacroGrid] --> card[MacroCard]
  home --> recent[RecentMeals] --> item[MealItem]
  home --> toggle[ReminderToggle]
  all --> item
  home --> store["storage/meals.ts"]
  add --> store
  all --> store
  item --> store
  toggle --> notify["utils/notifications.ts"]
  store --> async[(AsyncStorage)]
  account --> sync["cloud/sync.ts"]
  root --> sync
  sync --> store
  sync --> api["cloud/api.ts"] --> aws[(AWS backend)]
  sync --> auth["cloud/auth.ts"] --> cognito[Cognito]
  toggle --> async
```

`HomeHeader`, which shows today's date on Home, is left out of the diagram. So is the sync that Add Meal and MealItem start after a change.

## Screens

| Screen | File | What it does |
| --- | --- | --- |
| Home | `src/app/(tabs)/index.tsx` | Date, today's macro totals against goals, the five most recent meals, reminder switch |
| Add Meal | `src/app/(tabs)/add-meal.tsx` | Form for name, meal type, calories, protein, carbs and fat. The type starts as a guess from the time of day. Name and calories are required. Returns to Home after saving |
| All Meals | `src/app/(tabs)/meals.tsx` | Every saved meal, newest first |
| Account | `src/app/(tabs)/account.tsx` | Sign in, sign out, sync now, and the sync status |

Long-pressing a meal on Home or All Meals offers to delete it. There is no way to edit a meal.

## Code layout

| Folder | Contents |
| --- | --- |
| `src/app/` | Screens and navigation only |
| `src/components/` | Reusable interface pieces |
| `src/storage/` | The meals on this phone, and which changes still have to be uploaded |
| `src/cloud/` | Sign-in, backend calls and syncing |
| `src/config/` | Backend addresses, written by the backend's deploy command |
| `src/utils/` | Notification scheduling, dates |
| `src/styles/` | Shared colors and styles |

`@/` is a shortcut for `src/`.

## Data

Meals are one JSON array under the AsyncStorage key `meals`. Other keys are `mealsOwner` (the account the meals belong to) and `remindersEnabled`.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | UUID. Meals from before cloud sync have their creation time instead |
| `name` | string | |
| `type` | string | `breakfast`, `lunch`, `dinner` or `snack` |
| `date`, `time` | string | Local `YYYY-MM-DD` and `HH:MM`. Meals logged through Claude may have no time |
| `quantity`, `unit` | number, string | Only on meals logged through Claude |
| `calories`, `protein`, `carbs`, `fat` | number | Missing means unknown, not zero |
| `estimated` | boolean | The nutrition numbers are a guess. Shown as `~` |
| `createdAt` | string | UTC timestamp |
| `pending` | string | `upload` or `delete` until the server has the change |
| `rejected` | string | Why the server refused the meal |

Screens read meals with the `useMeals` hook, which updates them whenever a meal changes, here or through a sync. Changes are saved one at a time, so a sync and a tap can't overwrite each other.

Meals saved before cloud sync are upgraded when first read. Their type is guessed from the time they were saved, and they are uploaded at the first sign-in.

## Cloud sync

The app works without a connection and without signing in. Every change is saved on the phone first.

A sync runs when the app opens, when it comes back to the front, after a meal is added or deleted, after signing in, and on **Sync now**. It has two steps:

1. Upload each pending change. Both kinds are safe to repeat, so a lost answer can't create a duplicate.
2. Download the whole log and replace the copy on the phone, except for meals that still have a pending change. This is how meals logged, corrected or deleted through Claude reach the app.

| Situation | What happens |
| --- | --- |
| No connection | The change waits, and is sent by a later sync |
| The server refuses a meal | It stays on the phone, the rest still syncs, and Account names it |
| A change during a sync | The sync runs once more |
| The sign-in expires | Meals stay on the phone, and Account asks to sign in |
| Sign out | Meals are removed from the phone and stay in the cloud. Changes not yet uploaded are lost, after a warning |
| Signing in to a different account | Refused until the first account has signed out, so meals can't mix |

Sign-in opens the Cognito page in the browser and returns to `whatdidieat://account`. This needs an installed build, because Expo Go doesn't own that address. The refresh token is kept in the phone's secure storage, and the one-hour access token only in memory.

Limits: there is no background sync while the app is closed, meals can't be edited in the app, and the web version doesn't sync. Every sync downloads the whole log, which is fine for one person but would need to change for very large logs.

## Reminders

Turning the switch on asks for notification permission, then schedules three daily notifications: breakfast at 8:00 AM, lunch at 12:00 PM and dinner at 6:00 PM, local time. They are scheduled again whenever Home loads, so an app update that changes them takes effect. Turning it off cancels all scheduled notifications.

## Known issues

| Issue | Where |
| --- | --- |
| Daily goals are fixed in the code (2,000 calories, 150 g protein, 250 g carbs, 65 g fat) | `MacroGrid.tsx` |
| Some colors are written into components instead of coming from `global.ts` | `MacroCard.tsx`, `RecentMeals.tsx` |
| No automated tests in the app | |
