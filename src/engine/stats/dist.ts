/**
 * Distribution functions: the standard normal, chi-square, Student t, and the regularized
 * incomplete gamma and beta functions they rest on (with the inverse of the beta, for
 * Clopper-Pearson). Upper tails are computed directly, never as 1 - cdf, so a p-value of 1e-12
 * keeps its relative accuracy. Every loop has an iteration cap.
 *
 * Methods: log-gamma by the Lanczos approximation (g = 7, 9 terms); P(a, x) by its power series
 * for x < a + 1 and Q(a, x) by Legendre's continued fraction otherwise; I_x(a, b) by its continued
 * fraction (modified Lentz), on the side of the symmetry point where it converges fast; inverses
 * by Newton steps on the log of the tail, kept inside a shrinking bracket (bisection fallback).
 */
import { StatsInputError } from './check.ts';

const EPS = 2.220446049250313e-16;

/** Entry checks: NaN anywhere, or a parameter outside its domain, is a programming error. */
function arg(ok: boolean, what: string) {
  if (!ok) throw new StatsInputError('VALUE', what);
}
const pos = (v: number) => v > 0 && v < Infinity;
const TINY = 1e-300;
const MAX_ITER = 10000;

const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
  1.5056327351493116e-7,
];
const HALF_LOG_2PI = 0.9189385332046728;

/** ln Γ(x) for x > 0. */
export function logGamma(x: number): number {
  arg(pos(x), 'logGamma takes a finite x > 0');
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  const y = x - 1;
  let a = LANCZOS[0]!;
  const t = y + 7.5;
  for (let i = 1; i < 9; i++) a += LANCZOS[i]! / (y + i);
  return HALF_LOG_2PI + (y + 0.5) * Math.log(t) - t + Math.log(a);
}

/** ln B(a, b). */
export const logBeta = (a: number, b: number) => logGamma(a) + logGamma(b) - logGamma(a + b);

/** Regularized incomplete gamma: [P(a, x), Q(a, x)], a > 0, x >= 0. The smaller one is accurate
 * to its own relative precision. */
export function gammaInc(a: number, x: number): [number, number] {
  arg(pos(a) && x >= 0, 'gammaInc takes a finite a > 0 and x >= 0');
  if (x <= 0) return [0, 1];
  if (x === Infinity) return [1, 0];
  const front = Math.exp(-x + a * Math.log(x) - logGamma(a));
  if (x < a + 1) {
    let term = 1 / a;
    let sum = term;
    for (let n = 1; n < MAX_ITER; n++) {
      term *= x / (a + n);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * EPS) break;
    }
    const p = Math.min(1, sum * front);
    return [p, 1 - p];
  }
  // Legendre continued fraction for Q, evaluated by modified Lentz.
  let b = x + 1 - a;
  let c = 1 / TINY;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < MAX_ITER; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < TINY) d = TINY;
    c = b + an / c;
    if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  const q = Math.min(1, front * h);
  return [1 - q, q];
}

/** Continued fraction of I_x(a, b) (y = 1 - x, given separately for accuracy). */
function betaCf(a: number, b: number, x: number): number {
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < TINY) d = TINY;
  d = 1 / d;
  let h = d;
  for (let m = 1; m < MAX_ITER; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < TINY) d = TINY;
    c = 1 + aa / c;
    if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < TINY) d = TINY;
    c = 1 + aa / c;
    if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/**
 * Regularized incomplete beta: [I_x(a, b), 1 - I_x(a, b)], a, b > 0. `y` is 1 - x when the
 * caller knows it more precisely than 1 - x (the t distribution does). The value computed
 * directly is the one on the fast side of the symmetry point and keeps its relative precision;
 * the other is 1 minus it and has only absolute precision.
 */
export function betaInc(x: number, a: number, b: number, y = 1 - x): [number, number] {
  arg(
    pos(a) && pos(b) && x >= 0 && x <= 1 && y >= 0 && y <= 1,
    'betaInc takes x in [0, 1], a, b > 0',
  );
  if (x <= 0) return [0, 1];
  if (y <= 0) return [1, 0];
  const lx = x < 0.5 ? Math.log(x) : Math.log1p(-y);
  const ly = y < 0.5 ? Math.log(y) : Math.log1p(-x);
  const front = Math.exp(a * lx + b * ly - logBeta(a, b));
  if (x < (a + 1) / (a + b + 2)) {
    const i = Math.min(1, (front * betaCf(a, b, x)) / a);
    return [i, 1 - i];
  }
  const j = Math.min(1, (front * betaCf(b, a, y)) / b);
  return [1 - j, j];
}

/** d/dx I_x(a, b). */
const betaDensity = (x: number, a: number, b: number) =>
  Math.exp((a - 1) * Math.log(x) + (b - 1) * Math.log1p(-x) - logBeta(a, b));

/**
 * The x in [0, 1] with I_x(a, b) = p. For p above one half the root is found on the upper tail
 * (1 - p, which the caller should pass as small as it knows it) and returned as 1 - root: then a
 * small x has only absolute precision (about 1e-16). Relative precision for p <= 1/2.
 */
export function betaIncInv(p: number, a: number, b: number): number {
  arg(pos(a) && pos(b) && p >= 0 && p <= 1, 'betaIncInv takes p in [0, 1], a, b > 0');
  if (!(p > 0)) return 0;
  if (!(p < 1)) return 1;
  if (p > 0.5) return 1 - betaIncInv(1 - p, b, a);
  // Solve ln I_x = ln p; I_x increases in x. Bracket [lo, hi].
  const lp = Math.log(p);
  let lo = 0;
  let hi = 1;
  let x = a / (a + b);
  for (let it = 0; it < 400; it++) {
    const ix = betaInc(x, a, b)[0];
    if (ix === p) return x;
    if (ix < p) lo = x;
    else hi = x;
    // Newton on ln I: step = (ln I - ln p) * I / I'.
    const dens = betaDensity(x, a, b);
    let next = ix > 0 && dens > 0 ? x - ((Math.log(ix) - lp) * ix) / dens : NaN;
    if (!(next > lo && next < hi)) next = lo > 0 ? Math.sqrt(lo * hi) : hi / 16;
    if (!(next > lo && next < hi)) next = (lo + hi) / 2;
    if (Math.abs(next - x) <= 4 * EPS * x || hi - lo <= 4 * EPS * hi) return next;
    x = next;
  }
  return x;
}

/** Upper tail of the standard normal, P(Z > z). */
export function normalSf(z: number): number {
  arg(!Number.isNaN(z), 'normalSf takes a number');
  if (z < 0) return 1 - normalSf(-z);
  return 0.5 * gammaInc(0.5, (z * z) / 2)[1];
}

/** P(Z <= z). */
export const normalCdf = (z: number) => normalSf(-z);

const normalPdf = (z: number) => Math.exp(-(z * z) / 2) / Math.sqrt(2 * Math.PI);

/** The standard normal quantile, p in (0, 1). */
export function normalQuantile(p: number): number {
  arg(p >= 0 && p <= 1, 'normalQuantile takes p in [0, 1]');
  if (p === 0) return -Infinity;
  if (p === 1) return Infinity;
  if (p === 0.5) return 0;
  const q = Math.min(p, 1 - p);
  // Abramowitz & Stegun 26.2.23 as the start (error < 4.5e-4), then Newton on ln sf.
  const t = Math.sqrt(-2 * Math.log(q));
  let z =
    t -
    (2.515517 + 0.802853 * t + 0.010328 * t * t) /
      (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t);
  let lo = 0;
  let hi = 40;
  const lq = Math.log(q);
  for (let it = 0; it < 200; it++) {
    const s = normalSf(z);
    if (s === q) break;
    if (s > q) lo = z;
    else hi = z;
    let next = s > 0 ? z + ((Math.log(s) - lq) * s) / normalPdf(z) : NaN;
    if (!(next > lo && next < hi)) next = (lo + hi) / 2;
    const done = Math.abs(next - z) <= 2 * EPS * Math.max(1, z);
    z = next;
    if (done || hi - lo <= 2 * EPS * hi) break;
  }
  return p < 0.5 ? -z : z;
}

/** The two-sided 95% normal quantile, z_{0.975} (also checked against normalQuantile). */
export const Z_975 = 1.959963984540054;

/** The normal quantile for a two-sided interval of the given level. */
export const zFor = (level: number) =>
  level === 0.95 ? Z_975 : normalQuantile(1 - (1 - level) / 2);

/** Upper tail of the chi-square distribution with df > 0 degrees of freedom. */
export function chiSquareSf(x: number, df: number): number {
  arg(pos(df) && !Number.isNaN(x), 'chiSquareSf takes a number x and a finite df > 0');
  if (!(x > 0)) return 1;
  return gammaInc(df / 2, x / 2)[1];
}

/** Upper tail of Student's t with df > 0, P(T > t). */
export function tSf(t: number, df: number): number {
  arg(pos(df) && !Number.isNaN(t), 'tSf takes a number t and a finite df > 0');
  if (t === Infinity) return 0;
  if (t < 0) return 1 - tSf(-t, df);
  const t2 = t * t;
  // P(T > t) = I_{df / (df + t^2)}(df / 2, 1/2) / 2, with 1 - x = t^2 / (df + t^2) exactly.
  return 0.5 * betaInc(df / (df + t2), df / 2, 0.5, t2 / (df + t2))[0];
}

/** P(T <= t). */
export const tCdf = (t: number, df: number) => tSf(-t, df);
