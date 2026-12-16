import { randomUUID } from 'node:crypto';

import * as z from 'zod/v4';

import { type FoodEntry, type FoodStore, MEALS } from './store';

export interface ToolContext {
  store: FoodStore;
  timeZone: string;
  now: () => Date;
}

/** A problem the caller can fix. Its message is shown to Claude. */
export class ToolError extends Error {}

interface Tool {
  name: string;
  title: string;
  description: string;
  annotations: Record<string, boolean>;
  inputSchema: unknown;
  run(args: unknown, ctx: ToolContext): Promise<Record<string, unknown>>;
}

function defineTool<S extends z.ZodType>(
  tool: Omit<Tool, 'inputSchema' | 'run'> & {
    input: S;
    run(args: z.infer<S>, ctx: ToolContext): Promise<Record<string, unknown>>;
  },
): Tool {
  const { input, run, ...rest } = tool;
  return {
    ...rest,
    inputSchema: z.toJSONSchema(input, { io: 'input' }),
    run: async (args, ctx) => {
      const parsed = input.safeParse(args);
      if (!parsed.success) throw new ToolError(`Invalid input:\n${z.prettifyError(parsed.error)}`);
      return run(parsed.data, ctx);
    },
  };
}

const MAX_RANGE_DAYS = 92;

const isRealDate = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
};

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isRealDate, 'Not a real calendar date');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const meal = z.enum(MEALS);
const food = z.string().trim().min(1).max(200);
const quantity = z.number().positive().max(100_000);
const unit = z.string().trim().min(1).max(40);
const calories = z.number().min(0).max(20_000);
const grams = z.number().min(0).max(5_000);
const notes = z.string().trim().min(1).max(1_000);
const entryId = z.string().min(1).max(64);

const ESTIMATED =
  'Set true when the nutrition numbers are your estimate, not from a label or the user.';

const today = (ctx: ToolContext) =>
  // The en-CA locale formats dates as YYYY-MM-DD.
  new Intl.DateTimeFormat('en-CA', { timeZone: ctx.timeZone }).format(ctx.now());

const NUTRIENTS = ['calories', 'proteinGrams', 'carbsGrams', 'fatGrams'] as const;
const hasNutrition = (e: Partial<FoodEntry>) => NUTRIENTS.some((n) => e[n] !== undefined);

const logFood = defineTool({
  name: 'log_food',
  title: 'Log food',
  description:
    'Save what the user ate or drank. Use one item per food ("eggs and toast" is two items) and ' +
    'keep the quantity as the user said it. Include nutrition numbers only if the user gave them, ' +
    'or if you can make a reasonable estimate, and then set nutritionEstimated. ' +
    'Not safe to repeat: calling it twice saves the food twice.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  input: z.strictObject({
    meal: meal.describe('Infer from what the user said, or from the time of day.'),
    date: date
      .optional()
      .describe("YYYY-MM-DD. Leave out for today in the user's time zone."),
    time: time.optional().describe('HH:MM, 24-hour. Only if the user said when they ate.'),
    items: z
      .array(
        z.strictObject({
          food: food.describe('For example "scrambled eggs". No quantity here.'),
          quantity: quantity.optional(),
          unit: unit.optional().describe('For example "cup", "oz", "slice".'),
          calories: calories.optional().describe('For the whole quantity, not per unit.'),
          proteinGrams: grams.optional(),
          carbsGrams: grams.optional(),
          fatGrams: grams.optional(),
          nutritionEstimated: z.boolean().optional().describe(ESTIMATED),
          notes: notes.optional(),
        }),
      )
      .min(1)
      .max(25),
  }),
  async run(args, ctx) {
    const stamp = ctx.now().toISOString();
    const day = args.date ?? today(ctx);
    const entries: FoodEntry[] = args.items.map((item) => ({
      entryId: randomUUID(),
      date: day,
      time: args.time,
      meal: args.meal,
      ...item,
      createdAt: stamp,
      updatedAt: stamp,
    }));
    await ctx.store.add(entries);
    return { saved: entries };
  },
});

const getFoodLog = defineTool({
  name: 'get_food_log',
  title: 'Get food log',
  description:
    'Read logged food for one day or a range of days, with daily totals. ' +
    `A range can cover up to ${MAX_RANGE_DAYS} days. Use it to find the entryId for a change or ` +
    'deletion. A total only counts entries that have that number; check entriesWithoutCalories.',
  annotations: { readOnlyHint: true, openWorldHint: false },
  input: z.strictObject({
    startDate: date.optional().describe("YYYY-MM-DD. Leave out for today in the user's time zone."),
    endDate: date.optional().describe('YYYY-MM-DD, included. Leave out for a single day.'),
  }),
  async run(args, ctx) {
    const startDate = args.startDate ?? args.endDate ?? today(ctx);
    const endDate = args.endDate ?? startDate;
    const days = (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000 + 1;
    if (days < 1) throw new ToolError('endDate is before startDate.');
    if (days > MAX_RANGE_DAYS) {
      throw new ToolError(`That is ${days} days. Ask for ${MAX_RANGE_DAYS} or fewer at a time.`);
    }
    const entries = await ctx.store.list(startDate, endDate);
    const byDay = Map.groupBy(entries, (e) => e.date);
    return {
      startDate,
      endDate,
      days: [...byDay].map(([day, list]) => ({ date: day, totals: totals(list), entries: list })),
    };
  },
});

function totals(entries: FoodEntry[]) {
  const sum = (key: (typeof NUTRIENTS)[number]) =>
    Math.round(entries.reduce((total, e) => total + (e[key] ?? 0), 0) * 10) / 10;
  return {
    calories: sum('calories'),
    proteinGrams: sum('proteinGrams'),
    carbsGrams: sum('carbsGrams'),
    fatGrams: sum('fatGrams'),
    entriesWithoutCalories: entries.filter((e) => e.calories === undefined).length,
    includesEstimates: entries.some((e) => e.nutritionEstimated === true),
  };
}

const CLEAR = 'null clears it.';

const updateFoodEntry = defineTool({
  name: 'update_food_entry',
  title: 'Update food entry',
  description:
    'Correct one logged entry. Send only the fields that change. If the quantity changes, ' +
    'send new nutrition numbers too, because they are not recalculated.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  input: z.strictObject({
    entryId: entryId.describe('From get_food_log or log_food.'),
    date: date.optional(),
    time: time.nullable().optional().describe(`HH:MM, 24-hour. ${CLEAR}`),
    meal: meal.optional(),
    food: food.optional(),
    quantity: quantity.nullable().optional().describe(CLEAR),
    unit: unit.nullable().optional().describe(CLEAR),
    calories: calories.nullable().optional().describe(CLEAR),
    proteinGrams: grams.nullable().optional().describe(CLEAR),
    carbsGrams: grams.nullable().optional().describe(CLEAR),
    fatGrams: grams.nullable().optional().describe(CLEAR),
    nutritionEstimated: z.boolean().optional().describe(ESTIMATED),
    notes: notes.nullable().optional().describe(CLEAR),
  }),
  async run({ entryId: id, ...changes }, ctx) {
    const changed = Object.entries(changes).filter(([, value]) => value !== undefined);
    if (changed.length === 0) throw new ToolError('No changes were given.');
    const before = await ctx.store.get(id);
    if (!before) throw new ToolError(`No entry with entryId ${id}.`);

    const after = { ...before, updatedAt: ctx.now().toISOString() } as Record<string, unknown>;
    for (const [key, value] of changed) {
      if (value === null) delete after[key];
      else after[key] = value;
    }
    if (!hasNutrition(after)) delete after.nutritionEstimated;
    await ctx.store.replace(after as unknown as FoodEntry);
    return { updated: after };
  },
});

const deleteFoodEntry = defineTool({
  name: 'delete_food_entry',
  title: 'Delete food entry',
  description: 'Permanently delete one logged entry. Make sure it is the one the user means.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  input: z.strictObject({ entryId: entryId.describe('From get_food_log or log_food.') }),
  async run(args, ctx) {
    const deleted = await ctx.store.remove(args.entryId);
    if (!deleted) throw new ToolError(`No entry with entryId ${args.entryId}.`);
    return { deleted };
  },
});

export const TOOLS: Tool[] = [logFood, getFoodLog, updateFoodEntry, deleteFoodEntry];
