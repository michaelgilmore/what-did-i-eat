# Frontend architecture

What Did I Eat is an Expo and React Native app for logging meals and tracking calories, protein, carbs and fat. The code is in `src/`.

**Status (December 16, 2026):** version 1.0.0. All data stays on the device. The app isn't connected to the AWS backend yet.

## Technology

| Area | Choice |
| --- | --- |
| Framework | Expo SDK 58, React Native 0.88, React 19.3 |
| Language | TypeScript, strict mode |
| Navigation | Expo Router, with file-based and typed routes |
| Storage | AsyncStorage |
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
  toggle --> async
```

`HomeHeader`, which shows today's date on Home, is left out of the diagram.

## Screens

| Screen | File | What it does |
| --- | --- | --- |
| Home | `src/app/(tabs)/index.tsx` | Date, macro totals against goals, the five most recent meals, reminder switch |
| Add Meal | `src/app/(tabs)/add-meal.tsx` | Form for name, calories, protein, carbs and fat. Name and calories are required. Returns to Home after saving |
| All Meals | `src/app/(tabs)/meals.tsx` | Every saved meal, newest first |

Long-pressing a meal on Home or All Meals offers to delete it. There is no way to edit a meal.

## Code layout

| Folder | Contents |
| --- | --- |
| `src/app/` | Screens and navigation only |
| `src/components/` | Reusable interface pieces |
| `src/storage/` | Reading and writing meals |
| `src/utils/` | Notification scheduling |
| `src/styles/` | Shared colors and styles |

`@/` is a shortcut for `src/`.

## Data

Meals are one JSON array under the AsyncStorage key `meals`. The reminder switch is stored under `remindersEnabled`.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Creation time in milliseconds |
| `name` | string | |
| `calories` | number | |
| `protein`, `carbs`, `fat` | number | Grams. Blank is saved as 0 |
| `createdAt` | string | UTC timestamp, used as the time of the meal |

There is no shared state library. Each screen keeps its own list in React state and reloads it from storage whenever it gains focus. Deleting a meal calls back to the screen, which reloads.

## Reminders

Turning the switch on asks for notification permission, then schedules two daily notifications: lunch at 12:00 PM and dinner at 6:00 PM, local time. Turning it off cancels all scheduled notifications.

## Known issues

| Issue | Where |
| --- | --- |
| Home adds up every meal ever saved, not only today's, and compares that with daily goals | `index.tsx`, `MacroGrid.tsx` |
| Daily goals are fixed in the code (2,000 calories, 150 g protein, 250 g carbs, 65 g fat) | `MacroGrid.tsx` |
| Notifications are titled "MacroZone", not "What Did I Eat" | `notifications.ts` |
| Three type errors: a tab icon color can be null | `(tabs)/_layout.tsx` |
| Number fields accept text that isn't a number. Invalid calories are saved as `NaN`, which becomes `null` in storage | `add-meal.tsx` |
| Some colors are written into components instead of coming from `global.ts` | `MacroCard.tsx`, `RecentMeals.tsx` |
| No automated tests | |

## Connecting to the backend (proposed, not built)

`src/storage/meals.ts` is the only file that reads or writes meals, so most of the change can stay there.

| App field | Backend field |
| --- | --- |
| `id` | `entryId` |
| `name` | `food` |
| `calories` | `calories` (optional in the backend) |
| `protein`, `carbs`, `fat` | `proteinGrams`, `carbsGrams`, `fatGrams` (optional in the backend) |
| `createdAt` | `date` and `time`, in the user's time zone |
| None | `meal`, which the backend requires |

Work needed:

1. Create a public Cognito client with PKCE for the app and add its ID to `ALLOWED_CLIENT_IDS`.
2. Add sign-in, and keep the tokens in the device's secure storage, not AsyncStorage.
3. Replace the functions in `meals.ts` with backend calls. The app can call the existing `/mcp` endpoint, or a small REST API can be added.
4. Add a breakfast, lunch, dinner or snack choice to the Add Meal form.
5. Show meals with no nutrition numbers, because entries logged through Claude may not have any.
6. Decide what happens offline, and whether to upload meals already saved on the device.
