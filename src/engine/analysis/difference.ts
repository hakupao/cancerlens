/**
 * The difference of two rates whose counts the engine returned (the safety section's event rates:
 * patients with an event over an arm's patients, from an aggregate result), other minus reference,
 * with the Wald 95% interval (`stats/proportions.ts`, docs/statistical-methods.md §4). The same
 * rule as the `response` request's difference: when the standard error is not a positive finite
 * number (each rate 0 or 1) the interval is a point and the difference is `out-of-range` (not
 * estimated); with no subject in either level it is `empty`. Not a request of its own: its inputs
 * are the cells and bucket totals of the aggregate result the view shows.
 */
import { riskDifference } from '../stats/proportions.ts';

export interface RateDifference {
  status: 'ok' | 'empty' | 'out-of-range';
  estimate: number | null;
  lower: number | null;
  upper: number | null;
}

export function rateDifference(x1: number, n1: number, x2: number, n2: number): RateDifference {
  if (n1 === 0 || n2 === 0) return { status: 'empty', estimate: null, lower: null, upper: null };
  const d = riskDifference(x1, n1, x2, n2);
  if (!(typeof d.se === 'number' && Number.isFinite(d.se) && d.se > 0))
    return { status: 'out-of-range', estimate: null, lower: null, upper: null };
  return { status: 'ok', estimate: d.estimate, lower: d.lower, upper: d.upper };
}
