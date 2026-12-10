/**
 * Competing risks: the Aalen-Johansen cumulative incidence function of one cause, its delta-method
 * (Greenwood-type) standard error and a pointwise log(-log) interval; and Gray's K-sample test of
 * equal cumulative incidence (rho = 0), optionally stratified. Status codes: 0 = censored, a
 * positive integer = the cause of the event; one cause is "of interest", every other positive code
 * is a competing event. docs/statistical-methods.md §8.
 */
import {
  cause as checkCause,
  causes as checkCauses,
  labels as checkLabels,
  level as checkLevel,
  levelsOf,
  times as checkTimes,
  type Label,
} from './check.ts';
import { chiSquareSf, zFor } from './dist.ts';
import { solve } from './linalg.ts';

export interface CifRow {
  /** A distinct time (event of any cause, or censoring). */
  t: number;
  /** Subjects with time >= t. */
  nRisk: number;
  /** Events of the cause of interest at t. */
  nEvent: number;
  /** Events of any other cause at t. */
  nCompeting: number;
  nCensor: number;
  /** F(t), right-continuous: after the events at t. */
  cif: number;
  /** Delta-method standard error of F(t); null where the variance is 0 times infinity (every
   * subject at risk at t has an event at t). */
  se: number | null;
  /** log(-log F) interval; null where F(t) is 0 or 1, or se is null. */
  lower: number | null;
  upper: number | null;
}

export interface Cif {
  n: number;
  cause: number;
  /** Events of the cause of interest, and of the other causes. */
  events: number;
  competing: number;
  level: number;
  rows: CifRow[];
}

export interface CifOptions {
  /** The cause of interest (default 1). */
  cause?: number;
  /** Confidence level of the pointwise interval (default 0.95). */
  level?: number;
}

/**
 * Aalen-Johansen estimate of the cumulative incidence of one cause, one row per distinct time:
 * F(t) = sum over t_j <= t of S(t_j-) d1_j / n_j, with S the all-cause Kaplan-Meier. An event and a
 * censoring at the same time: the censored subject is at risk at that time.
 */
export function cumulativeIncidence(time: unknown, status: unknown, options: CifOptions = {}): Cif {
  const t = checkTimes(time);
  const n = t.length;
  const st = checkCauses(status, n);
  const c1 = options.cause === undefined ? 1 : checkCause(options.cause);
  const level = options.level === undefined ? 0.95 : checkLevel(options.level);
  const z = zFor(level);
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => t[a]! - t[b]! || a - b);
  const rows: CifRow[] = [];
  let atRisk = n;
  let sMinus = 1; // all-cause S(t-)
  let F = 0;
  // Var F(t) = sum (F(t) - F_j)^2 a_j + sum b_j - 2 sum (F(t) - F_j) c_j, expanded in running sums:
  // a_j = d_j / (n_j (n_j - d_j)), b_j = S(t_j-)^2 d1_j (n_j - d1_j) / n_j^3,
  // c_j = S(t_j-) d1_j / n_j^2 (Marubini & Valsecchi 1995).
  let A = 0;
  let AF = 0;
  let AF2 = 0;
  let B = 0;
  let C = 0;
  let CF = 0;
  let infinite = false;
  let events = 0;
  let competing = 0;
  for (let i = 0; i < n;) {
    const ti = t[order[i]!]!;
    let d1 = 0;
    let d2 = 0;
    let c = 0;
    for (; i < n && t[order[i]!]! === ti; i++) {
      const s = st[order[i]!]!;
      if (s === 0) c++;
      else if (s === c1) d1++;
      else d2++;
    }
    const d = d1 + d2;
    if (d > 0) {
      const m = atRisk;
      F += (sMinus * d1) / m;
      if (m > d) {
        const a = d / (m * (m - d));
        A += a;
        AF += a * F;
        AF2 += a * F * F;
      } else infinite = true;
      B += (sMinus * sMinus * d1 * (m - d1)) / (m * m * m);
      const cc = (sMinus * d1) / (m * m);
      C += cc;
      CF += cc * F;
      sMinus *= 1 - d / m;
    }
    events += d1;
    competing += d2;
    let se: number | null = null;
    if (!infinite) {
      const v = F * F * A - 2 * F * AF + AF2 + B - 2 * (F * C - CF);
      se = Math.sqrt(Math.max(v, 0));
    }
    let lower: number | null = null;
    let upper: number | null = null;
    if (se !== null && F > 0 && F < 1) {
      // theta = ln(-ln F), se(theta) = se / (F |ln F|); F = exp(-exp(theta)).
      const w = (z * se) / (F * Math.abs(Math.log(F)));
      lower = F ** Math.exp(w);
      upper = F ** Math.exp(-w);
    }
    rows.push({
      t: ti,
      nRisk: atRisk,
      nEvent: d1,
      nCompeting: d2,
      nCensor: c,
      cif: F,
      se,
      lower,
      upper,
    });
    atRisk -= d + c;
  }
  return { n, cause: c1, events, competing, level, rows };
}

export interface GrayGroup {
  group: Label;
  n: number;
  /** Events of the cause of interest, and of the other causes. */
  events: number;
  competing: number;
}

/**
 * `negative-statistic`: the covariance estimate is not positive definite and the quadratic form is
 * below 0 (possible with tied events, where a tie factor can be negative: §8.2). The statistic is
 * given as computed and p is 1, as cmprsk reports it; the test has no meaning then.
 */
export type GrayStatus = 'ok' | 'one-group' | 'no-events' | 'singular' | 'negative-statistic';

export interface Gray {
  status: GrayStatus;
  cause: number;
  /** In label order (numbers ascending, strings by code unit). */
  groups: GrayGroup[];
  /** The score of each group (sums to 0); null unless ok or negative-statistic. */
  score: number[] | null;
  /** Null unless ok or negative-statistic. */
  statistic: number | null;
  df: number;
  /** The chi-square upper tail; 1 with negative-statistic. */
  p: number | null;
  strata: number;
}

export interface GrayOptions {
  /** The cause of interest (default 1). */
  cause?: number;
  strata?: unknown;
}

/** One distinct time with an event of any cause, as the variance pass needs it. */
interface Step {
  /** h_r = Y_r / S_r(t-) per group (0 when not at risk). */
  h: number[];
  /** D[k][r] = h_k (delta_kr - h_r / h.) (§8.2). */
  D: number[][];
  /** dF0 / G0(t-): the null subdistribution hazard of F0 (0 where G0(t-) = 0). */
  dLambda: number;
  dF0: number;
  /** G0(t) = 1 - F0(t), the jump at t included. */
  G0: number;
  /** S_r(t), after the events at t. */
  S: number[];
  /** Jump of the competing-cause incidence of group r. */
  dF2: number[];
  /** Tie factors of the cause-of-interest and competing terms of group r (1 without ties). */
  f1: number[];
  f2: number[];
}

/**
 * Gray's test (1988) with rho = 0: per stratum, at each event time, the score
 * z_k = sum (d1_k - R_k d1. / R.), R_k = Y_k (1 - F1_k(t-)) / S_k(t-), and Gray's covariance
 * estimate; scores and covariances are summed over the strata before the quadratic form over the
 * first K - 1 groups. The estimate, its tie corrections and the agreement with R cmprsk:
 * docs/statistical-methods.md §8.2.
 */
export function grayTest(
  time: unknown,
  status: unknown,
  group: unknown,
  options: GrayOptions = {},
): Gray {
  const t = checkTimes(time);
  const n = t.length;
  const st = checkCauses(status, n);
  const c1 = options.cause === undefined ? 1 : checkCause(options.cause);
  const g = levelsOf(checkLabels(group, n, 'group'));
  const s =
    options.strata === undefined ? null : levelsOf(checkLabels(options.strata, n, 'strata'));
  const K = g.levels.length;
  const nStrata = s ? s.levels.length : n > 0 ? 1 : 0;
  const groups: GrayGroup[] = g.levels.map((l) => ({ group: l, n: 0, events: 0, competing: 0 }));
  for (let i = 0; i < n; i++) {
    const gr = groups[g.index[i]!]!;
    gr.n++;
    if (st[i] === c1) gr.events++;
    else if (st[i]! > 0) gr.competing++;
  }
  const base = { cause: c1, groups, df: Math.max(K - 1, 0), strata: nStrata };
  const none = { score: null, statistic: null, p: null };
  if (K < 2) return { status: 'one-group', ...base, ...none };
  if (groups.every((x) => x.events === 0)) return { status: 'no-events', ...base, ...none };

  const zs = new Array<number>(K).fill(0);
  const V = Array.from({ length: K }, () => new Array<number>(K).fill(0));
  const byStratum: number[][] = Array.from({ length: nStrata }, () => []);
  for (let i = 0; i < n; i++) byStratum[s ? s.index[i]! : 0]!.push(i);
  for (const members of byStratum) {
    members.sort((a, b) => t[a]! - t[b]! || a - b);
    const Y = new Array<number>(K).fill(0);
    for (const i of members) Y[g.index[i]!]!++;
    const sMinus = new Array<number>(K).fill(1);
    const F1 = new Array<number>(K).fill(0);
    let F0 = 0;
    const steps: Step[] = [];
    const d1 = new Array<number>(K);
    const d2 = new Array<number>(K);
    const cn = new Array<number>(K);
    for (let a = 0; a < members.length;) {
      const ta = t[members[a]!]!;
      d1.fill(0);
      d2.fill(0);
      cn.fill(0);
      let any = false;
      for (; a < members.length && t[members[a]!]! === ta; a++) {
        const i = members[a]!;
        const k = g.index[i]!;
        if (st[i] === 0) cn[k]!++;
        else {
          any = true;
          if (st[i] === c1) d1[k]!++;
          else d2[k]!++;
        }
      }
      if (any) {
        const h = Y.map((y, r) => (y > 0 ? y / sMinus[r]! : 0));
        const R = Y.map((y, r) => (y > 0 ? (y * (1 - F1[r]!)) / sMinus[r]! : 0));
        let hDot = 0;
        let rDot = 0;
        let dDot = 0;
        for (let r = 0; r < K; r++) {
          hDot += h[r]!;
          rDot += R[r]!;
          dDot += d1[r]!;
        }
        const dGamma = dDot > 0 ? dDot / rDot : 0;
        const dF0 = dDot / hDot;
        // F0 can reach 1 (every subject left has had the event) only up to rounding: then the
        // hazard is not defined and is taken as 0.
        const dLambda = 1 - F0 <= 1e-12 ? 0 : dF0 / (1 - F0);
        F0 += dF0;
        for (let k = 0; k < K; k++) zs[k]! += d1[k]! - R[k]! * dGamma;
        // The events at t are weighed with the values just before t (h_k, h_r, G0(t-)); their
        // effect on later times with the values just after t (G0(t), S_r(t)). sum_k D[k][r] = 0,
        // so the covariance rows add up to 0 like the scores: §8.2.
        const D = h.map((hk, k) => h.map((hr, r) => hk * ((k === r ? 1 : 0) - hr / hDot)));
        const dF2 = Y.map((y, r) => (y > 0 ? (sMinus[r]! * d2[r]!) / y : 0));
        // Tied events (§8.2): f1_r = 1 - (d1. - 1) / (h. S_r(t-) - 1), f2_r = (Y_r - d2_r) / (Y_r - 1).
        // f1_r is below 0 when group r has few subjects left and a small S_r(t-) (as in cmprsk);
        // the quadratic form can then be negative: status negative-statistic.
        const f1 = Y.map((y, r) =>
          y > 0 && dDot > 1 ? 1 - (dDot - 1) / (hDot * sMinus[r]! - 1) : 1,
        );
        const f2 = Y.map((y, r) => (d2[r]! > 1 ? (y - d2[r]!) / (y - 1) : 1));
        for (let r = 0; r < K; r++) {
          if (Y[r]! === 0) continue;
          F1[r]! += (sMinus[r]! * d1[r]!) / Y[r]!;
          sMinus[r] = sMinus[r]! * (1 - (d1[r]! + d2[r]!) / Y[r]!);
        }
        steps.push({ h, D, dLambda, dF0, G0: 1 - F0, S: [...sMinus], dF2, f1, f2 });
      }
      for (let r = 0; r < K; r++) Y[r]! -= d1[r]! + d2[r]! + cn[r]!;
    }
    // Backwards: C[k][r] = sum over later event times of D[k][r] dLambda.
    const C = Array.from({ length: K }, () => new Array<number>(K).fill(0));
    const a1 = new Array<number>(K);
    const b2 = new Array<number>(K);
    for (let j = steps.length - 1; j >= 0; j--) {
      const p = steps[j]!;
      for (let r = 0; r < K; r++) {
        const hr = p.h[r]!;
        if (hr > 0) {
          for (let k = 0; k < K; k++) {
            const ck = C[k]![r]!;
            const q = ck === 0 ? 0 : p.G0 / p.S[r]!;
            a1[k] = p.D[k]![r]! + (ck === 0 ? 0 : (1 - q) * ck);
            b2[k] = ck === 0 ? 0 : -q * ck;
          }
          for (let k = 0; k < K; k++)
            for (let l = 0; l < K; l++)
              V[k]![l]! +=
                (a1[k]! * a1[l]! * p.dF0 * p.f1[r]! + b2[k]! * b2[l]! * p.dF2[r]! * p.f2[r]!) / hr;
        }
        for (let k = 0; k < K; k++) C[k]![r]! += p.D[k]![r]! * p.dLambda;
      }
    }
  }
  const m = K - 1;
  const u = zs.slice(0, m);
  const finite = u.every(Number.isFinite) && V.every((row) => row.every(Number.isFinite));
  const x = finite
    ? solve(
        V.slice(0, m).map((row) => row.slice(0, m)),
        u,
      )
    : null;
  if (!x) return { status: 'singular', ...base, ...none };
  let stat = 0;
  for (let k = 0; k < m; k++) stat += u[k]! * x[k]!;
  if (stat < 0) return { status: 'negative-statistic', ...base, score: zs, statistic: stat, p: 1 };
  return { status: 'ok', ...base, score: zs, statistic: stat, p: chiSquareSf(stat, m) };
}
