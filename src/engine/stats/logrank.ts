/**
 * The log-rank test for K >= 2 groups, optionally stratified: per stratum, at each distinct event
 * time, observed minus expected events per group and their hypergeometric covariance; the
 * strata's O - E vectors and covariance matrices are summed before the quadratic form.
 */
import {
  events as checkEvents,
  labels as checkLabels,
  levelsOf,
  times as checkTimes,
  type Label,
} from './check.ts';
import { chiSquareSf } from './dist.ts';
import { solve } from './linalg.ts';

export interface LogRankGroup {
  group: Label;
  n: number;
  observed: number;
  expected: number;
}

export type LogRankStatus = 'ok' | 'one-group' | 'no-events' | 'singular';

export interface LogRank {
  status: LogRankStatus;
  /** In label order (numbers ascending, strings by code unit). */
  groups: LogRankGroup[];
  statistic: number | null;
  df: number;
  /** Two-sided p-value: the chi-square upper tail. */
  p: number | null;
  strata: number;
}

/**
 * Log-rank test. `strata` (optional) gives each subject's stratum; a stratum with one group or
 * no event adds nothing. The variance uses the hypergeometric factor (n - d) / (n - 1) (0 when
 * n = 1). Status: one-group (fewer than 2 groups), no-events, singular (the covariance matrix of
 * the first K - 1 groups cannot be inverted, e.g. a group never at risk at an event time).
 */
export function logRank(time: unknown, event: unknown, group: unknown, strata?: unknown): LogRank {
  const t = checkTimes(time);
  const n = t.length;
  const e = checkEvents(event, n);
  const g = levelsOf(checkLabels(group, n, 'group'));
  const s = strata === undefined ? null : levelsOf(checkLabels(strata, n, 'strata'));
  const K = g.levels.length;
  const nStrata = s ? s.levels.length : n > 0 ? 1 : 0;
  const O = new Array<number>(K).fill(0);
  const E = new Array<number>(K).fill(0);
  const N = new Array<number>(K).fill(0);
  const V = Array.from({ length: K }, () => new Array<number>(K).fill(0));
  for (let i = 0; i < n; i++) {
    N[g.index[i]!]!++;
    if (e[i] === 1) O[g.index[i]!]!++;
  }
  // Subjects of each stratum in time order.
  const byStratum: number[][] = Array.from({ length: Math.max(nStrata, 0) }, () => []);
  for (let i = 0; i < n; i++) byStratum[s ? s.index[i]! : 0]!.push(i);
  for (const members of byStratum) {
    members.sort((a, b) => t[a]! - t[b]! || a - b);
    const risk = new Array<number>(K).fill(0);
    for (const i of members) risk[g.index[i]!]!++;
    let nr = members.length;
    const dk = new Array<number>(K).fill(0);
    const ck = new Array<number>(K).fill(0);
    for (let a = 0; a < members.length;) {
      const ta = t[members[a]!]!;
      dk.fill(0);
      ck.fill(0);
      let d = 0;
      let b = a;
      for (; b < members.length && t[members[b]!]! === ta; b++) {
        const i = members[b]!;
        if (e[i] === 1) {
          dk[g.index[i]!]!++;
          d++;
        } else ck[g.index[i]!]!++;
      }
      if (d > 0) {
        const f = nr > 1 ? (d * (nr - d)) / (nr - 1) : 0;
        for (let k = 0; k < K; k++) {
          E[k]! += (risk[k]! * d) / nr;
          const pk = risk[k]! / nr;
          for (let l = 0; l < K; l++) V[k]![l]! += f * pk * ((k === l ? 1 : 0) - risk[l]! / nr);
        }
      }
      for (let k = 0; k < K; k++) risk[k]! -= dk[k]! + ck[k]!;
      nr -= b - a;
      a = b;
    }
  }
  const groups = g.levels.map((l, k) => ({ group: l, n: N[k]!, observed: O[k]!, expected: E[k]! }));
  const base = { groups, df: Math.max(K - 1, 0), strata: nStrata };
  if (K < 2) return { status: 'one-group', ...base, statistic: null, p: null };
  if (O.every((o) => o === 0)) return { status: 'no-events', ...base, statistic: null, p: null };
  const m = K - 1;
  const u = O.slice(0, m).map((o, k) => o - E[k]!);
  const x = solve(
    V.slice(0, m).map((row) => row.slice(0, m)),
    u,
  );
  if (!x) return { status: 'singular', ...base, statistic: null, p: null };
  let stat = 0;
  for (let k = 0; k < m; k++) stat += u[k]! * x[k]!;
  return { status: 'ok', ...base, statistic: stat, p: chiSquareSf(stat, m) };
}
