/**
 * The Kaplan-Meier crosshair's reading at a time t (days), per curve, from the engine's rows
 * only (`km` result, docs/request-protocol.md §4.1):
 *
 * - S(t) and its interval: the row of the last time ≤ t (the estimate is a right-continuous step
 *   function: no interpolation); before the first row S = 1 and the interval is undefined.
 * - At risk: the patients with time ≥ t, as the protocol's `atRisk`: the `nRisk` of the first row
 *   at or after t, 0 after the last row.
 * - Events: the events at times ≤ t, the sum of the rows' `nEvent` up to t.
 *
 * At an event time the three agree with the result's rows at that time. The chart layer computes
 * no statistic; this sum of the engine's own event counts is the one count it adds, kept here as a
 * pure function with its tests.
 */
import type { KmCurve } from '../../engine/analysis/index.ts';

export interface Reading {
  surv: number;
  lower: number | null;
  upper: number | null;
  atRisk: number;
  events: number;
}

export function readAt(c: Pick<KmCurve, 'rows'>, t: number): Reading {
  let surv = 1;
  let lower: number | null = null;
  let upper: number | null = null;
  let events = 0;
  let atRisk = 0;
  let found = false;
  for (const r of c.rows) {
    if (r.t <= t) {
      surv = r.surv;
      lower = r.lower;
      upper = r.upper;
      events += r.nEvent;
    }
    if (!found && r.t >= t) {
      atRisk = r.nRisk;
      found = true;
    }
  }
  return { surv, lower, upper, atRisk, events };
}

/** The keyboard's stops: every distinct row time of any curve, in order. */
export function stopsOf(curves: readonly Pick<KmCurve, 'rows'>[]): number[] {
  const s = new Set<number>();
  for (const c of curves) for (const r of c.rows) s.add(r.t);
  return [...s].sort((a, b) => a - b);
}

/** The stop after (dir 1) or before (dir -1) a time; the first stop when there is none yet. */
export function step(stops: readonly number[], t: number | null, dir: 1 | -1): number | null {
  if (!stops.length) return null;
  if (t === null) return dir === 1 ? stops[0]! : stops[stops.length - 1]!;
  if (dir === 1) return stops.find((x) => x > t) ?? stops[stops.length - 1]!;
  for (let i = stops.length - 1; i >= 0; i--) if (stops[i]! < t) return stops[i]!;
  return stops[0]!;
}
