/** Binomial proportions: the Clopper-Pearson exact interval and the difference of two. */
import { count, level as checkLevel, StatsInputError } from './check.ts';
import { betaIncInv, zFor } from './dist.ts';

export interface Proportion {
  x: number;
  n: number;
  /** x / n; null when n = 0. */
  estimate: number | null;
  lower: number | null;
  upper: number | null;
}

function counts(x: unknown, n: unknown, xs = 'x', ns = 'n') {
  const k = count(x, xs);
  const m = count(n, ns);
  if (k > m) throw new StatsInputError('COUNT', `${xs} is greater than ${ns}`);
  return [k, m] as const;
}

/**
 * Clopper-Pearson interval: lower = B^-1(alpha/2; x, n - x + 1), upper = B^-1(1 - alpha/2;
 * x + 1, n - x), the beta quantiles. x = 0: lower 0, upper 1 - (alpha/2)^(1/n); x = n: lower
 * (alpha/2)^(1/n), upper 1. n = 0: everything null.
 */
export function clopperPearson(x: unknown, n: unknown, level = 0.95): Proportion {
  const [k, m] = counts(x, n);
  const a = (1 - checkLevel(level)) / 2;
  if (m === 0) return { x: k, n: m, estimate: null, lower: null, upper: null };
  const lower = k === 0 ? 0 : k === m ? a ** (1 / m) : betaIncInv(a, k, m - k + 1);
  // The upper limit u solves I_u(x + 1, n - x) = 1 - a, i.e. I_{1-u}(n - x, x + 1) = a.
  const upper = k === m ? 1 : k === 0 ? 1 - a ** (1 / m) : 1 - betaIncInv(a, m - k, k + 1);
  return { x: k, n: m, estimate: k / m, lower, upper };
}

export interface RiskDifference {
  /** p1 - p2; null when n1 or n2 is 0. */
  estimate: number | null;
  se: number | null;
  lower: number | null;
  upper: number | null;
}

/** p1 - p2 with the Wald interval: d +- z sqrt(p1 (1 - p1) / n1 + p2 (1 - p2) / n2). */
export function riskDifference(
  x1: unknown,
  n1: unknown,
  x2: unknown,
  n2: unknown,
  level = 0.95,
): RiskDifference {
  const [a, m] = counts(x1, n1, 'x1', 'n1');
  const [b, k] = counts(x2, n2, 'x2', 'n2');
  const z = zFor(checkLevel(level));
  if (m === 0 || k === 0) return { estimate: null, se: null, lower: null, upper: null };
  const p1 = a / m;
  const p2 = b / k;
  const d = p1 - p2;
  const se = Math.sqrt((p1 * (1 - p1)) / m + (p2 * (1 - p2)) / k);
  return { estimate: d, se, lower: d - z * se, upper: d + z * se };
}
