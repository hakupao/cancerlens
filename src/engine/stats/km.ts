/**
 * Kaplan-Meier: the product-limit estimate, its Greenwood standard error, a pointwise interval
 * on the log-log scale, quantiles (the median) with the Brookmeyer-Crowley interval, survival at
 * a time, and the number at risk. Times are in any unit; the requests use days.
 */
import { events as checkEvents, level as checkLevel, times as checkTimes } from './check.ts';
import { zFor } from './dist.ts';

export interface KmRow {
  /** A distinct time (event or censoring). */
  t: number;
  /** Subjects with time >= t. */
  nRisk: number;
  nEvent: number;
  nCensor: number;
  /** S(t), right-continuous: after the events at t. */
  surv: number;
  /** Greenwood standard error of S(t); null where S(t) = 0. */
  se: number | null;
  /** Log-log interval; null where S(t) = 1 (no event yet) or S(t) = 0. */
  lower: number | null;
  upper: number | null;
}

export interface Km {
  n: number;
  events: number;
  level: number;
  rows: KmRow[];
}

export interface KmOptions {
  /** Confidence level of the pointwise interval (default 0.95). */
  level?: number;
}

/**
 * Kaplan-Meier estimate, one row per distinct time. An event and a censoring at the same time:
 * the censored subject is at risk at that time (events come first).
 */
export function kaplanMeier(time: unknown, event: unknown, options: KmOptions = {}): Km {
  const t = checkTimes(time);
  const e = checkEvents(event, t.length);
  const level = options.level === undefined ? 0.95 : checkLevel(options.level);
  const z = zFor(level);
  const n = t.length;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => t[a]! - t[b]! || a - b);
  const rows: KmRow[] = [];
  let atRisk = n;
  let surv = 1;
  let gw = 0; // Greenwood sum: sum of d / (n (n - d))
  let total = 0;
  for (let i = 0; i < n;) {
    const ti = t[order[i]!]!;
    let d = 0;
    let c = 0;
    for (; i < n && t[order[i]!]! === ti; i++) {
      if (e[order[i]!] === 1) d++;
      else c++;
    }
    if (d > 0) {
      surv *= 1 - d / atRisk;
      gw = atRisk > d ? gw + d / (atRisk * (atRisk - d)) : Infinity;
    }
    total += d;
    let lower: number | null = null;
    let upper: number | null = null;
    if (surv > 0 && surv < 1) {
      // theta = ln(-ln S), se(theta) = sqrt(gw) / |ln S|; S = exp(-exp(theta)).
      const w = (z * Math.sqrt(gw)) / Math.abs(Math.log(surv));
      lower = surv ** Math.exp(w);
      upper = surv ** Math.exp(-w);
    }
    rows.push({
      t: ti,
      nRisk: atRisk,
      nEvent: d,
      nCensor: c,
      surv,
      se: surv > 0 ? surv * Math.sqrt(gw) : null,
      lower,
      upper,
    });
    atRisk -= d + c;
  }
  return { n, events: total, level, rows };
}

/** Two values of a curve are "equal" within this absolute tolerance (the square root of the
 * double epsilon), for the midpoint rule of quantiles. */
export const QUANTILE_TOL = 1.4901161193847656e-8;

/**
 * The p-quantile of a step curve (values at `rows[i].t`, starting at 1 before the first row):
 * the smallest t with curve(t) <= 1 - p. If curve(t) equals 1 - p (within QUANTILE_TOL), the
 * curve is flat at that level, and the quantile is the midpoint between t and the next time where
 * the curve drops; with no later drop it is t. null when never reached.
 */
function curveQuantile(ts: readonly number[], c: readonly number[], p: number): number | null {
  const target = 1 - p;
  for (let i = 0; i < c.length; i++) {
    if (c[i]! > target + QUANTILE_TOL) continue;
    if (Math.abs(c[i]! - target) > QUANTILE_TOL) return ts[i]!;
    for (let j = i + 1; j < c.length; j++)
      if (c[j]! < c[i]! - QUANTILE_TOL) return (ts[i]! + ts[j]!) / 2;
    return ts[i]!;
  }
  return null;
}

export interface KmQuantile {
  /** The quantile; null when the curve does not reach 1 - p. */
  t: number | null;
  /** Brookmeyer-Crowley interval from the same log-log band: the quantile of the lower and of
   * the upper band. null where the band does not reach 1 - p (an undefined band never does). */
  lower: number | null;
  upper: number | null;
}

/** The p-quantile (p in (0, 1); 0.5 is the median) and its interval. */
export function kmQuantile(km: Km, p = 0.5): KmQuantile {
  if (!(typeof p === 'number' && p > 0 && p < 1)) checkLevel(p);
  const ts = km.rows.map((r) => r.t);
  const s = km.rows.map((r) => r.surv);
  // Where the band is undefined (S = 1 before the first event, S = 0 after the last subject
  // dies) it does not reach 1 - p: there the limit is "not reached".
  const lo = km.rows.map((r) => r.lower ?? 1);
  const hi = km.rows.map((r) => r.upper ?? 1);
  return {
    t: curveQuantile(ts, s, p),
    lower: curveQuantile(ts, lo, p),
    upper: curveQuantile(ts, hi, p),
  };
}

/** The median survival time and its interval. */
export const kmMedian = (km: Km) => kmQuantile(km, 0.5);

/** Last row index with rows[i].t <= t, or -1. */
function rowAt(km: Km, t: number): number {
  let lo = 0;
  let hi = km.rows.length - 1;
  let at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (km.rows[mid]!.t <= t) {
      at = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return at;
}

/** S(t) and its interval at any time t >= 0 (right-continuous; before the first time S = 1). */
export function survivalAt(
  km: Km,
  t: number,
): { surv: number; se: number | null; lower: number | null; upper: number | null } {
  checkTimes([t], 't');
  const i = rowAt(km, t);
  if (i < 0) return { surv: 1, se: 0, lower: null, upper: null };
  const r = km.rows[i]!;
  return { surv: r.surv, se: r.se, lower: r.lower, upper: r.upper };
}

/** Number at risk (time >= t) at each of `times`: the risk table under a curve. */
export function atRisk(km: Km, times: unknown): { t: number; n: number }[] {
  const ts = checkTimes(times, 'times');
  return ts.map((t) => {
    const i = rowAt(km, t);
    // The first row at or after t holds the subjects with time >= t.
    const r = i >= 0 && km.rows[i]!.t === t ? km.rows[i] : km.rows[i + 1];
    return { t, n: r ? r.nRisk : 0 };
  });
}
