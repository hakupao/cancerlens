/**
 * The tests of a baseline table (Table 1): Pearson chi-square (r x c), Fisher's exact test
 * (2 x 2, two-sided), Welch's t test, and the Wilcoxon rank-sum test (normal approximation with
 * tie and continuity corrections).
 */
import { count, list, StatsInputError, values } from './check.ts';
import { chiSquareSf, logGamma, normalSf, tSf } from './dist.ts';

/** A contingency table: rows of non-negative integer counts, all of the same length. */
function table(x: unknown, rows?: number, cols?: number): number[][] {
  const t = list(x, 'table').map((r, i) => list(r, `table[${i}]`));
  const c = t[0]?.length ?? 0;
  if ((rows !== undefined && t.length !== rows) || (cols !== undefined && c !== cols))
    throw new StatsInputError('TABLE', `table is not ${rows} x ${cols}`);
  return t.map((r, i) => {
    if (r.length !== c) throw new StatsInputError('TABLE', 'table rows differ in length');
    return r.map((v, j) => count(v, `table[${i}][${j}]`));
  });
}

export interface ChiSquare {
  /** degenerate: fewer than 2 non-empty rows or columns. */
  status: 'ok' | 'degenerate';
  statistic: number | null;
  df: number;
  p: number | null;
  /** The smallest expected count (the interface warns below 5); null when degenerate. */
  minExpected: number | null;
}

/**
 * Pearson chi-square test of independence, no continuity correction. Rows and columns whose total
 * is 0 are left out (they carry no information); df = (r - 1)(c - 1) of what remains.
 */
export function chiSquareTest(x: unknown): ChiSquare {
  const t = table(x);
  const rowSum = t.map((r) => r.reduce((a, b) => a + b, 0));
  const colSum = (t[0] ?? []).map((_, j) => t.reduce((a, r) => a + r[j]!, 0));
  const rs = rowSum.map((s, i) => [s, i] as const).filter(([s]) => s > 0);
  const cs = colSum.map((s, j) => [s, j] as const).filter(([s]) => s > 0);
  const df = Math.max(rs.length - 1, 0) * Math.max(cs.length - 1, 0);
  if (rs.length < 2 || cs.length < 2)
    return { status: 'degenerate', statistic: null, df, p: null, minExpected: null };
  const n = rs.reduce((a, [s]) => a + s, 0);
  let stat = 0;
  let minE = Infinity;
  for (const [ri, i] of rs)
    for (const [cj, j] of cs) {
      const e = (ri * cj) / n;
      minE = Math.min(minE, e);
      const d = t[i]![j]! - e;
      stat += (d * d) / e;
    }
  return { status: 'ok', statistic: stat, df, p: chiSquareSf(stat, df), minExpected: minE };
}

/** Relative tolerance of "probability not above the observed table" (equal probabilities survive rounding). */
export const FISHER_REL_TOL = 1e-7;

/**
 * Fisher's exact test of a 2 x 2 table [[a, b], [c, d]], two-sided: the sum of the probabilities
 * (hypergeometric, margins fixed) of every table whose probability is at most that of the
 * observed one, times 1 + 1e-7. An empty table gives p = 1.
 */
export function fisherExact(x: unknown): { p: number } {
  const [[a, b], [c, d]] = table(x, 2, 2) as [[number, number], [number, number]];
  const r1 = a + b;
  const c1 = a + c;
  const n = a + b + c + d;
  const lf = (k: number) => logGamma(k + 1);
  const lo = Math.max(0, r1 + c1 - n);
  const hi = Math.min(r1, c1);
  const logp = (k: number) =>
    lf(r1) +
    lf(n - r1) +
    lf(c1) +
    lf(n - c1) -
    lf(n) -
    lf(k) -
    lf(r1 - k) -
    lf(c1 - k) -
    lf(n - r1 - c1 + k);
  const ls: number[] = [];
  for (let k = lo; k <= hi; k++) ls.push(logp(k));
  let top = -Infinity;
  for (const l of ls) top = Math.max(top, l);
  const obs = ls[a - lo]!;
  let all = 0;
  let sel = 0;
  for (const l of ls) {
    const w = Math.exp(l - top);
    all += w;
    if (l <= obs + Math.log1p(FISHER_REL_TOL)) sel += w;
  }
  return { p: Math.min(1, sel / all) };
}

export interface WelchT {
  /** too-few: a group with fewer than 2 values; zero-variance: both variances are 0. */
  status: 'ok' | 'too-few' | 'zero-variance';
  /** mean(a) - mean(b). */
  difference: number | null;
  t: number | null;
  df: number | null;
  p: number | null;
}

const meanVar = (v: readonly number[]) => {
  let m = 0;
  for (const x of v) m += x;
  m /= v.length;
  let s = 0;
  for (const x of v) s += (x - m) * (x - m);
  return [m, s / (v.length - 1)] as const;
};

/** Welch's two-sample t test (unequal variances, Welch-Satterthwaite df), two-sided. */
export function welchT(a: unknown, b: unknown): WelchT {
  const x = values(a, 'a');
  const y = values(b, 'b');
  const none = { difference: null, t: null, df: null, p: null };
  if (x.length < 2 || y.length < 2) return { status: 'too-few', ...none };
  const [mx, vx] = meanVar(x);
  const [my, vy] = meanVar(y);
  const qx = vx / x.length;
  const qy = vy / y.length;
  const se2 = qx + qy;
  if (!(se2 > 0)) return { status: 'zero-variance', ...none, difference: mx - my };
  const t = (mx - my) / Math.sqrt(se2);
  const df = (se2 * se2) / ((qx * qx) / (x.length - 1) + (qy * qy) / (y.length - 1));
  return { status: 'ok', difference: mx - my, t, df, p: Math.min(1, 2 * tSf(Math.abs(t), df)) };
}

export interface RankSum {
  /** empty: a group without values; all-tied: every value is equal (no variance). */
  status: 'ok' | 'empty' | 'all-tied';
  /** Rank sum of the first group (mid-ranks for ties). */
  w: number | null;
  /** (W - E[W] -+ 1/2) / sd, the continuity correction towards 0 (0 when |W - E| <= 1/2). */
  z: number | null;
  p: number | null;
}

/**
 * Wilcoxon rank-sum (Mann-Whitney) test, normal approximation: E[W] = n1 (N + 1) / 2,
 * Var[W] = n1 n2 / 12 * (N + 1 - sum(t^3 - t) / (N (N - 1))) over the tie groups, continuity
 * correction 1/2, two-sided p = 2 P(Z > |z|).
 */
export function wilcoxonRankSum(a: unknown, b: unknown): RankSum {
  const x = values(a, 'a');
  const y = values(b, 'b');
  const n1 = x.length;
  const n2 = y.length;
  if (n1 === 0 || n2 === 0) return { status: 'empty', w: null, z: null, p: null };
  const all = [...x.map((v) => [v, 0] as const), ...y.map((v) => [v, 1] as const)];
  all.sort((p, q) => p[0] - q[0]);
  const N = all.length;
  let w = 0;
  let ties = 0;
  for (let i = 0; i < N;) {
    let j = i;
    while (j < N && all[j]![0] === all[i]![0]) j++;
    const k = j - i;
    const rank = (i + 1 + j) / 2; // mid-rank of positions i + 1 .. j
    for (let m = i; m < j; m++) if (all[m]![1] === 0) w += rank;
    ties += k * k * k - k;
    i = j;
  }
  const mean = (n1 * (N + 1)) / 2;
  const v = ((n1 * n2) / 12) * (N + 1 - ties / (N * (N - 1)));
  if (!(v > 0)) return { status: 'all-tied', w, z: null, p: null };
  const dev = w - mean;
  const z = (Math.sign(dev) * Math.max(Math.abs(dev) - 0.5, 0)) / Math.sqrt(v);
  return { status: 'ok', w, z, p: Math.min(1, 2 * normalSf(Math.abs(z))) };
}
