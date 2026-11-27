/**
 * Cox proportional hazards with one covariate (a 0 / 1 group indicator or a number), Efron or
 * Breslow ties, optional strata (each with its own risk sets, one shared coefficient). Fitted by
 * Newton-Raphson with step halving and an iteration cap. Cases where the coefficient cannot be
 * estimated return a status, never an infinite loop or an infinite estimate.
 */
import {
  events as checkEvents,
  labels as checkLabels,
  level as checkLevel,
  levelsOf,
  StatsInputError,
  times as checkTimes,
  values as checkValues,
} from './check.ts';
import { chiSquareSf, normalSf, zFor } from './dist.ts';

export type Ties = 'efron' | 'breslow';

export type CoxStatus =
  | 'ok'
  | 'empty'
  | 'no-events'
  | 'constant-covariate'
  | 'monotone-likelihood'
  | 'not-converged'
  | 'out-of-range';

export interface CoxOptions {
  strata?: unknown;
  /** Default efron. */
  ties?: Ties;
  /** Confidence level of the Wald interval (default 0.95). */
  level?: number;
}

export interface Cox {
  status: CoxStatus;
  n: number;
  events: number;
  /** Estimates: null unless status is ok. With out-of-range the fit exists but beta, se or
   * exp(beta +- z se) is not a positive finite double: z, p, logLik (and beta, se when finite)
   * are given, hr, lower, upper are null. */
  beta: number | null;
  se: number | null;
  hr: number | null;
  lower: number | null;
  upper: number | null;
  /** Wald z = beta / se and its two-sided p (ok and out-of-range). */
  z: number | null;
  p: number | null;
  /** Score test at beta = 0: U(0)^2 / I(0), 1 df. Defined whenever I(0) > 0 (also for a
   * monotone likelihood); null if it is not a finite number. */
  score: { statistic: number; p: number } | null;
  /** Log partial likelihood at beta = 0 and at the estimate. */
  logLik0: number | null;
  logLik: number | null;
  iterations: number;
}

/** Iteration cap of Newton-Raphson, and of step halving within one iteration. */
export const COX_MAX_ITER = 50;
const MAX_HALVING = 40;

interface Block {
  /** Subjects with this time (all are at risk at it). */
  members: number[];
  /** Those with an event. */
  dead: number[];
}

/** One stratum's tie blocks in descending time order. */
function blocksOf(idx: number[], t: readonly number[], e: readonly number[]): Block[] {
  idx.sort((a, b) => t[b]! - t[a]! || a - b);
  const out: Block[] = [];
  for (let i = 0; i < idx.length;) {
    const ti = t[idx[i]!]!;
    const members: number[] = [];
    const dead: number[] = [];
    for (; i < idx.length && t[idx[i]!]! === ti; i++) {
      members.push(idx[i]!);
      if (e[idx[i]!] === 1) dead.push(idx[i]!);
    }
    out.push({ members, dead });
  }
  return out;
}

/**
 * The running sums of a risk set are kept as sums of exp(beta x - shift) times powers of
 * (x - ref). Shift and ref stay 0 (the plain arithmetic) until a term would exceed exp(SHIFT_AT)
 * (or, for the first term of a stratum, fall below exp(-SHIFT_AT)); then the sums are rescaled
 * to that term and re-centred on its x (log-sum-exp, and the weighted
 * variance without cancellation when one subject dominates the risk set).
 */
const SHIFT_AT = 30;

/** Log partial likelihood, score and information at beta (x normalised). Finite for any finite
 * beta * x. */
function evaluate(strata: Block[][], x: Float64Array, beta: number, ties: Ties) {
  let ll = 0;
  let U = 0;
  let I = 0;
  for (const blocks of strata) {
    let r0 = 0;
    let r1 = 0;
    let r2 = 0;
    let shift = 0;
    let ref = 0;
    for (const b of blocks) {
      for (const i of b.members) {
        const bx = beta * x[i]!;
        if (r0 === 0 ? Math.abs(bx - shift) > SHIFT_AT : bx - shift > SHIFT_AT) {
          if (r0 !== 0) {
            const f = Math.exp(shift - bx);
            r0 *= f;
            r1 *= f;
            r2 *= f;
            const dx = ref - x[i]!;
            r2 += 2 * dx * r1 + dx * dx * r0;
            r1 += dx * r0;
          }
          shift = bx;
          ref = x[i]!;
        }
        const w = Math.exp(bx - shift);
        const c = x[i]! - ref;
        r0 += w;
        r1 += w * c;
        r2 += w * c * c;
      }
      const d = b.dead.length;
      if (d === 0) continue;
      let e0 = 0;
      let e1 = 0;
      let e2 = 0;
      let sx = 0;
      let sc = 0;
      for (const i of b.dead) {
        const w = Math.exp(beta * x[i]! - shift);
        const c = x[i]! - ref;
        e0 += w;
        e1 += w * c;
        e2 += w * c * c;
        sx += x[i]!;
        sc += c;
      }
      ll += beta * sx;
      U += sc;
      if (ties === 'breslow') {
        const m = r1 / r0;
        ll -= d * (Math.log(r0) + shift);
        U -= d * m;
        I += d * (r2 / r0 - m * m);
      } else
        for (let j = 0; j < d; j++) {
          // Efron: the j-th of the d tied deaths sees the risk set minus j/d of the deaths.
          const f = j / d;
          const a0 = r0 - f * e0;
          const m = (r1 - f * e1) / a0;
          ll -= Math.log(a0) + shift;
          U -= m;
          I += (r2 - f * e2) / a0 - m * m;
        }
    }
  }
  return { ll, U, I };
}

/** The power of two p with 1 <= m / p < 2 (m > 0 finite); exact scaling, bounded loops. */
function binade(m: number): number {
  let p = 1;
  while (m / p >= 2) p *= 2;
  while (m / p < 1) p /= 2;
  return p;
}

/** A fitted beta is a stationary point when |U| / sqrt(I) is at most this (scale-free). */
export const COX_STATIONARY_TOL = 1e-8;
/** Without a small step after COX_MAX_ITER iterations, the last iterate is still accepted when
 * |U| / sqrt(I) is at most this. */
const COX_FLAT_TOL = 1e-9;

/** Fit a one-covariate Cox model. */
export function coxph(
  time: unknown,
  event: unknown,
  covariate: unknown,
  options: CoxOptions = {},
): Cox {
  const t = checkTimes(time);
  const n = t.length;
  const e = checkEvents(event, n);
  const xr = checkValues(covariate, 'x', n);
  const ties = options.ties ?? 'efron';
  if (ties !== 'efron' && ties !== 'breslow')
    throw new StatsInputError('OPTION', 'ties is "efron" or "breslow"');
  const level = options.level === undefined ? 0.95 : checkLevel(options.level);
  const s =
    options.strata === undefined ? null : levelsOf(checkLabels(options.strata, n, 'strata'));
  let events = 0;
  for (let i = 0; i < n; i++) events += e[i]!;
  const out: Cox = {
    status: 'ok',
    n,
    events,
    beta: null,
    se: null,
    hr: null,
    lower: null,
    upper: null,
    z: null,
    p: null,
    score: null,
    logLik0: null,
    logLik: null,
    iterations: 0,
  };
  if (n === 0) return { ...out, status: 'empty' };
  if (events === 0) return { ...out, status: 'no-events' };

  // Normalise the covariate: centre it and divide by powers of two, so that its largest
  // absolute value is in [1, 2). Powers of two scale exactly: the fit on the normalised covariate
  // is the fit on x, its coefficient gamma = beta * scale, and nothing overflows for any finite x.
  let mx = 0;
  for (let i = 0; i < n; i++) mx = Math.max(mx, Math.abs(xr[i]!));
  const p0 = mx > 0 ? binade(mx) : 1;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += xr[i]! / p0;
  mean /= n;
  const x = new Float64Array(n);
  let mc = 0;
  for (let i = 0; i < n; i++) {
    x[i] = xr[i]! / p0 - mean;
    mc = Math.max(mc, Math.abs(x[i]!));
  }
  const p1 = mc > 0 ? binade(mc) : 1;
  for (let i = 0; i < n; i++) x[i] = x[i]! / p1;

  const idx: number[][] = Array.from({ length: s ? s.levels.length : 1 }, () => []);
  for (let i = 0; i < n; i++) idx[s ? s.index[i]! : 0]!.push(i);
  const strata = idx.map((members) => blocksOf(members, t, e));

  // Is there a finite maximum? It exists iff some death has x below the largest x of its risk
  // set and some death has x above the smallest (then the log likelihood falls both ways).
  let below = false;
  let above = false;
  for (const blocks of strata) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const b of blocks) {
      for (const i of b.members) {
        lo = Math.min(lo, xr[i]!);
        hi = Math.max(hi, xr[i]!);
      }
      for (const i of b.dead) {
        if (xr[i]! < hi) below = true;
        if (xr[i]! > lo) above = true;
      }
    }
  }
  if (!below && !above) return { ...out, status: 'constant-covariate' };

  const at0 = evaluate(strata, x, 0, ties);
  out.logLik0 = at0.ll;
  if (at0.I > 0) {
    const stat = (at0.U * at0.U) / at0.I;
    if (Number.isFinite(stat)) out.score = { statistic: stat, p: chiSquareSf(stat, 1) };
  }
  if (!below || !above) return { ...out, status: 'monotone-likelihood' };

  // Newton-Raphson on gamma, the coefficient of the normalised covariate.
  let gamma = 0;
  let cur = at0;
  let converged = false;
  let it = 0;
  while (it < COX_MAX_ITER) {
    it++;
    let step = cur.U / cur.I;
    if (!Number.isFinite(step)) break;
    let next = evaluate(strata, x, gamma + step, ties);
    for (let h = 0; h < MAX_HALVING && !(next.ll >= cur.ll - 1e-12 * Math.abs(cur.ll)); h++) {
      step /= 2;
      next = evaluate(strata, x, gamma + step, ties);
    }
    gamma += step;
    cur = next;
    if (!Number.isFinite(cur.ll) || !(cur.I > 0)) break;
    if (Math.abs(step) <= 5e-13 * Math.max(1, Math.abs(gamma))) {
      converged = true;
      break;
    }
  }
  out.iterations = it;
  // A likelihood so flat that rounding keeps the step from vanishing: accept the last iterate
  // when the score is negligible against its standard deviation.
  if (
    !converged &&
    Number.isFinite(cur.U) &&
    cur.I > 0 &&
    Math.abs(cur.U) / Math.sqrt(cur.I) <= COX_FLAT_TOL
  )
    converged = true;
  // A small step is not enough: the estimate must be a stationary point of the likelihood.
  if (
    !converged ||
    !Number.isFinite(cur.U) ||
    !(Math.abs(cur.U) / Math.sqrt(cur.I) <= COX_STATIONARY_TOL)
  )
    return { ...out, status: 'not-converged' };
  const seG = 1 / Math.sqrt(cur.I);
  const zv = gamma / seG;
  const fit = {
    ...out,
    z: zv,
    p: 2 * normalSf(Math.abs(zv)),
    logLik: cur.ll,
  };
  // Back to the scale of x (exact division by powers of two, unless it leaves the double range).
  const beta = gamma / p1 / p0;
  const se = seG / p1 / p0;
  const q = zFor(level);
  const hr = Math.exp(beta);
  const lower = Math.exp(beta - q * se);
  const upper = Math.exp(beta + q * se);
  const finite = (v: number) => Number.isFinite(v) && v !== 0;
  // A beta that underflows to 0 (its true value is below the smallest subnormal) is the correctly
  // rounded value: it stays ok, with hazard ratio 1.
  if (!Number.isFinite(beta)) return { ...fit, status: 'out-of-range' };
  if (!finite(se) || !finite(hr) || !finite(lower) || !finite(upper))
    return {
      ...fit,
      status: 'out-of-range',
      beta: Number.isFinite(beta) ? beta : null,
      se: finite(se) ? se : null,
    };
  return { ...fit, beta, se, hr, lower, upper };
}
