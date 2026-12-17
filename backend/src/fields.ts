import * as z from 'zod/v4';

import { MEALS } from './store';

/** Input rules that the MCP tools and the app's API share. */

const isRealDate = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
};

export const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isRealDate, 'Not a real calendar date');
export const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const meal = z.enum(MEALS);
export const food = z.string().trim().min(1).max(200);
export const quantity = z.number().positive().max(100_000);
export const unit = z.string().trim().min(1).max(40);
export const calories = z.number().min(0).max(20_000);
export const grams = z.number().min(0).max(5_000);
export const notes = z.string().trim().min(1).max(1_000);
