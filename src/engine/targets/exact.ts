/**
 * Numbers of the seed-selection judge. A value is a double and, when it is a ratio of integers
 * (a count, a percentage of counts, a median in days), also that exact ratio, so that a value on a
 * bound is compared exactly and the same way in every JavaScript engine. Values computed through
 * exp, log or a distribution function (hazard ratios, p-values) have no exact form.
 */

/** A value: the double, and its exact ratio num / den (den > 0) when there is one. */
export interface Num {
  value: number | null;
  exact: [number, number] | null;
}

export const NONE: Num = { value: null, exact: null };

export const int = (n: number): Num => ({ value: n, exact: [n, 1] });

/** a / b * 100, exactly (null when b is 0). */
export const percent = (a: number, b: number): Num =>
  b === 0 ? NONE : { value: (100 * a) / b, exact: [100 * a, b] };

/** An inexact double. */
export const float = (v: number | null): Num => ({ value: v, exact: null });

/** A number written in decimal (a bound of the document) as an exact ratio. */
export function decimal(v: number): Num {
  const s = String(v);
  if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error(`not a plain decimal: ${s}`);
  const dot = s.indexOf('.');
  const places = dot < 0 ? 0 : s.length - dot - 1;
  return { value: v, exact: [Number(s.replace('.', '')), 10 ** places] };
}

/** Days as months (days / 30.4375 = 16 days / 487), exact for whole and half days. */
export function months(days: number | null, daysPerMonth: number): Num {
  if (days === null) return NONE;
  const value = days / daysPerMonth;
  if (daysPerMonth !== 30.4375 || !Number.isInteger(2 * days)) return float(value);
  return { value, exact: [8 * (2 * days), 487] };
}

const big = (n: number) => BigInt(n);

/** Sign of a - b: exact when both are exact, else on the doubles. Both values must be present. */
export function compare(a: Num, b: Num): -1 | 0 | 1 {
  if (a.exact && b.exact) {
    const l = big(a.exact[0]) * big(b.exact[1]);
    const r = big(b.exact[0]) * big(a.exact[1]);
    return l < r ? -1 : l > r ? 1 : 0;
  }
  const x = a.value as number;
  const y = b.value as number;
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Round to `places` decimals, ties away from zero. Exact ratios are rounded exactly; a double
 * by its exact binary value (Number.prototype.toFixed). The result is exact. */
export function round(a: Num, places: number): Num {
  if (a.value === null) return NONE;
  const scale = 10n ** BigInt(places);
  let n: bigint;
  if (a.exact) {
    const num = big(a.exact[0]);
    const den = big(a.exact[1]);
    const neg = num < 0n;
    const m = neg ? -num : num;
    const q = (2n * m * scale + den) / (2n * den);
    n = neg ? -q : q;
  } else {
    const s = a.value.toFixed(places);
    n = BigInt(s.replace('.', ''));
  }
  const d = Number(scale);
  return { value: Number(n) / d, exact: [Number(n), d] };
}

/** The literal ambiguity test: |v - b| below `tol` relative to b (absolute when b is 0). */
export function near(v: number, b: number, tol: number): boolean {
  const d = Math.abs(v - b);
  return b === 0 ? d < tol : d < tol * Math.abs(b);
}

/** The points where a comparison with bound b can change: b itself in the raw mode; in the
 * rounded mode the rounding boundaries b +- half a unit (a value next to b rounds to b in every
 * engine, so b itself decides nothing there). */
export const decisionPoints = (b: number, places: number | null): number[] =>
  places === null ? [b] : [b - 0.5 * 10 ** -places, b + 0.5 * 10 ** -places];

/** A value and its exact ratio are written separately in places: they must agree, otherwise
 * the comparison (on the ratio) and the report (on the double) would disagree. Agreement is to
 * 1e-12 relative (absolute below 1): a difference of two percentages computed in doubles loses
 * a few digits to cancellation, while any real mistake (a sign, a factor) is far larger. The
 * double is kept as computed, so reported values do not change. Throws on a mismatch. */
export function assertConsistent(a: Num, what: string): void {
  if (a.exact === null || a.value === null) return;
  const r = a.exact[0] / a.exact[1];
  if (!(Math.abs(r - a.value) <= 1e-12 * Math.max(1, Math.abs(r))))
    throw new Error(
      `${what}: value ${a.value} is not its exact ratio ${a.exact[0]} / ${a.exact[1]}`,
    );
}
