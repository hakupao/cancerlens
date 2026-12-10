/**
 * Cut-point analysis of a continuous baseline marker: the sample quantile that defines the cut,
 * and per cut the treatment comparison (Cox hazard ratio, Efron ties, and the log-rank test) in the
 * subjects at or above the cut ("high") and below it ("low"), with a descriptive test of the
 * difference between the two log hazard ratios. docs/statistical-methods.md §9.
 */
import {
  events as checkEvents,
  StatsInputError,
  times as checkTimes,
  values as checkValues,
} from './check.ts';
import { coxph, type Cox } from './cox.ts';
import { normalSf } from './dist.ts';
import { logRank, type LogRank } from './logrank.ts';

/** The percentiles of the cut-point slider: 20, 25, ..., 80. */
export const CUTPOINT_PERCENTS: readonly number[] = Array.from(
  { length: 13 },
  (_, i) => 20 + 5 * i,
);

/**
 * The P-th percentile (P an integer, 1..100) by inverting the empirical distribution function:
 * the k-th smallest value with k = ceil(P n / 100), computed in integers (Hyndman & Fan type 1).
 * null for an empty sample.
 */
export function percentile(values: unknown, P: number): number | null {
  if (!(Number.isInteger(P) && P >= 1 && P <= 100))
    throw new StatsInputError('OPTION', 'P is an integer from 1 to 100');
  const v = checkValues(values, 'values');
  const n = v.length;
  if (n === 0) return null;
  const sorted = [...v].sort((a, b) => a - b);
  const k = Math.floor((P * n + 99) / 100);
  return sorted[k - 1]!;
}

/**
 * Whether the arms can be compared on one side of the cut: `empty` (no subject: ties at the cut
 * move them all to the high side), `one-arm` (subjects of one arm only), `no-events` (no event);
 * then `cox` and `logRank` carry their own non-ok statuses and the interaction is null.
 */
export type CutSideStatus = 'ok' | 'empty' | 'one-arm' | 'no-events';

export interface CutSide {
  status: CutSideStatus;
  n: number;
  events: number;
  /** n in the experimental group (arm 1) and in the reference (arm 0). */
  n1: number;
  n0: number;
  /** Arm 1 vs arm 0, unstratified, Efron ties. */
  cox: Cox;
  logRank: LogRank;
}

export interface CutRow {
  percent: number;
  /** The cut: high is value >= cut, low is value < cut. */
  cut: number;
  high: CutSide;
  low: CutSide;
  /** z = (ln HR high - ln HR low) / sqrt(se high^2 + se low^2) and its two-sided p; null unless
   * both fits are ok. Descriptive: no adjustment for looking at several cuts. */
  interaction: { z: number; p: number } | null;
}

/**
 * For each percentile, the cut and the arm comparison above and below it. `arm` is 1 for the
 * experimental group, 0 for the reference; subjects are those with a marker value (filter missing
 * values out before calling).
 */
export function cutpointAnalysis(
  value: unknown,
  time: unknown,
  event: unknown,
  arm: unknown,
  percents: readonly number[] = CUTPOINT_PERCENTS,
): CutRow[] {
  const x = checkValues(value, 'value');
  const n = x.length;
  const t = checkTimes(time);
  const e = checkEvents(event, n);
  const a = checkEvents(arm, n, 'arm');
  if (t.length !== n)
    throw new StatsInputError('LENGTH', `time has ${t.length} entries, expected ${n}`);
  const side = (keep: (v: number) => boolean): CutSide => {
    const idx: number[] = [];
    for (let i = 0; i < n; i++) if (keep(x[i]!)) idx.push(i);
    const ts = idx.map((i) => t[i]!);
    const es = idx.map((i) => e[i]!);
    const as = idx.map((i) => a[i]!);
    let n1 = 0;
    let ev = 0;
    for (let j = 0; j < idx.length; j++) {
      n1 += as[j]!;
      ev += es[j]!;
    }
    const status: CutSideStatus =
      idx.length === 0
        ? 'empty'
        : n1 === 0 || n1 === idx.length
          ? 'one-arm'
          : ev === 0
            ? 'no-events'
            : 'ok';
    return {
      status,
      n: idx.length,
      events: ev,
      n1,
      n0: idx.length - n1,
      cox: coxph(ts, es, as),
      logRank: logRank(ts, es, as),
    };
  };
  return percents.map((P) => {
    const cut = percentile(x, P);
    if (cut === null) throw new StatsInputError('LENGTH', 'no subject has a value');
    const high = side((v) => v >= cut);
    const low = side((v) => v < cut);
    let interaction: CutRow['interaction'] = null;
    if (high.cox.status === 'ok' && low.cox.status === 'ok') {
      const z = (high.cox.beta! - low.cox.beta!) / Math.sqrt(high.cox.se! ** 2 + low.cox.se! ** 2);
      interaction = { z, p: 2 * normalSf(Math.abs(z)) };
    }
    return { percent: P, cut, high, low, interaction };
  });
}
