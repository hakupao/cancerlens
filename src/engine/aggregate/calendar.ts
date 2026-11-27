/**
 * Calendar periods on whole days since 1970-01-01, UTC, with the pipeline's integer calendar
 * arithmetic (no Date object). Weeks start on Monday (ISO 8601); quarters are January-March,
 * April-June, July-September, October-December.
 */
import { civilFromDays, daysFromCivil } from '../../pipeline/generate/dates.ts';
import type { Interval } from './types.ts';

export const INTERVALS: readonly Interval[] = ['week', 'month', 'quarter', 'year'];

/** 1970-01-01 was a Thursday: (day + 3) mod 7 is 0 on Mondays. */
const weekday = (d: number) => (((d + 3) % 7) + 7) % 7;

/** First day of the period that contains day `d`. */
export function periodStart(interval: Interval, d: number): number {
  if (interval === 'week') return d - weekday(d);
  const { y, m } = civilFromDays(d);
  if (interval === 'month') return daysFromCivil(y, m, 1);
  if (interval === 'quarter') return daysFromCivil(y, m - ((m - 1) % 3), 1);
  return daysFromCivil(y, 1, 1);
}

/** First day of the period after the one that starts on `start`. */
export function nextStart(interval: Interval, start: number): number {
  if (interval === 'week') return start + 7;
  const { y, m } = civilFromDays(start);
  const step = interval === 'month' ? 1 : interval === 'quarter' ? 3 : 12;
  const mm = m - 1 + step;
  return daysFromCivil(y + Math.floor(mm / 12), (mm % 12) + 1, 1);
}

/** Number of periods from the one starting on `a` to the one starting on `b`, both included. */
export function periodCount(interval: Interval, a: number, b: number): number {
  if (interval === 'week') return Math.floor((b - a) / 7) + 1;
  const x = civilFromDays(a);
  const y = civilFromDays(b);
  const months = (y.y - x.y) * 12 + (y.m - x.m);
  return Math.floor(months / (interval === 'month' ? 1 : interval === 'quarter' ? 3 : 12)) + 1;
}
