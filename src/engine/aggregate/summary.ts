/**
 * Numeric summary of one list of values, in unit order. Quantiles use the empirical distribution
 * function with averaging (SAS QNTLDEF=5, R quantile type 2): for p = k/4 and n sorted values,
 * if n·k/4 is a whole number j the quantile is the mean of the j-th and (j+1)-th values, otherwise
 * the value at position ceil(n·k/4). The standard deviation is the sample one (n − 1).
 */
import type { Summary } from './types.ts';

/** Quartile k (1, 2, 3) of sorted values, n >= 1. Integer arithmetic on n·k: exact. */
function quartile(x: readonly number[], k: number): number {
  const nk = x.length * k;
  const j = Math.floor(nk / 4);
  return nk % 4 === 0 ? (x[j - 1]! + x[j]!) / 2 : x[j]!;
}

/** `values` are the non-missing values in unit order; `missing` counts the others. */
export function summarize(values: readonly number[], missing: number): Summary {
  const n = values.length;
  if (n === 0)
    return {
      n,
      missing,
      mean: null,
      sd: null,
      median: null,
      q1: null,
      q3: null,
      min: null,
      max: null,
    };
  let sum = 0;
  for (const v of values) sum += v;
  const mean = sum / n;
  let ss = 0;
  for (const v of values) ss += (v - mean) * (v - mean);
  const sorted = [...values].sort((a, b) => a - b);
  return {
    n,
    missing,
    mean,
    sd: n < 2 ? null : Math.sqrt(ss / (n - 1)),
    median: quartile(sorted, 2),
    q1: quartile(sorted, 1),
    q3: quartile(sorted, 3),
    min: sorted[0]!,
    max: sorted[n - 1]!,
  };
}
