/**
 * Number display rules (one place for all of them). The engine returns raw values; this file
 * only rounds, converts days to months and writes a share of two counts that the engine
 * returned, with the denominators of docs/request-protocol.md §2.2. It is the only file of the
 * chart layer that divides: every percentage on a chart comes through `share`.
 */
import { DAYS_PER_MONTH } from '../../engine/analysis/index.ts';

export type Locale = 'en' | 'ja' | 'zh';
const BCP: Record<Locale, string> = { en: 'en-US', ja: 'ja-JP', zh: 'zh-CN' };

/** numerator / denominator, or null when the denominator is 0. Both must come from a result. */
export function share(numerator: number, denominator: number): number | null {
  return denominator > 0 ? numerator / denominator : null;
}

/** Days to months (days / 30.4375): for positions on a time axis. */
export const toMonths = (days: number): number => days / DAYS_PER_MONTH;

/** Months to days, for the inverse (axis ticks back to the engine's unit). */
export const toDays = (months: number): number => months * DAYS_PER_MONTH;

export interface Format {
  locale: Locale;
  /** Whole number with grouping. */
  int: (n: number) => string;
  /** A number with `digits` decimals, grouped. */
  num: (n: number, digits: number) => string;
  /** A share (0..1) as a percentage with one decimal; '–' for null. */
  pct: (x: number | null) => string;
  /** A share as a whole percentage (axis ticks). */
  pct0: (x: number) => string;
  /** Days as months with one decimal; NR for null (not reached). */
  months: (days: number | null) => string;
  /** A median's interval in months: an end not reached is NR; '–' only when both are missing. */
  monthsRange: (lo: number | null, hi: number | null) => string;
  /** Days as months for a label: at most one decimal, none when whole (3, 4.5). */
  monthsShort: (days: number) => string;
  /** A bin edge for an axis label: at most two decimals, no trailing zeros (38.4, 40). */
  edge: (x: number) => string;
  /** Hazard ratio, two decimals; '–' for null. */
  hr: (x: number | null) => string;
  /** An interval `lo–hi` with the given formatter. */
  range: (lo: number | null, hi: number | null, f: (x: number | null) => string) => string;
  /** p value: three decimals, `< 0.001` below that. */
  p: (x: number | null) => string;
  /** Difference of two shares in percentage points with a sign, one decimal. */
  points: (x: number | null) => string;
  /** An ISO date (YYYY-MM-DD) as year and month in the language. */
  month: (iso: string) => string;
  /** An ISO date as a full date. */
  date: (iso: string) => string;
  /** The text for "not reached". */
  nr: string;
}

export function makeFormat(locale: Locale, nr = 'NR'): Format {
  const tag = BCP[locale];
  const nf = (digits: number) =>
    new Intl.NumberFormat(tag, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const i0 = nf(0);
  const d1 = nf(1);
  const d2 = nf(2);
  const d3 = nf(3);
  const upTo1 = new Intl.NumberFormat(tag, { maximumFractionDigits: 1 });
  const upTo2 = new Intl.NumberFormat(tag, { maximumFractionDigits: 2 });
  const ym = new Intl.DateTimeFormat(tag, { year: 'numeric', month: 'short', timeZone: 'UTC' });
  const ymd = new Intl.DateTimeFormat(tag, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
  const fmt: Format = {
    locale,
    nr,
    int: (n) => i0.format(n),
    num: (n, digits) =>
      (digits === 0 ? i0 : digits === 1 ? d1 : digits === 2 ? d2 : nf(digits)).format(n),
    pct: (x) => (x === null ? '–' : `${d1.format(x * 100)}%`),
    pct0: (x) => `${i0.format(x * 100)}%`,
    months: (days) => (days === null ? nr : d1.format(toMonths(days))),
    monthsRange: (lo, hi) =>
      lo === null && hi === null
        ? '–'
        : `${lo === null ? nr : d1.format(toMonths(lo))}–${hi === null ? nr : d1.format(toMonths(hi))}`,
    monthsShort: (days) => upTo1.format(toMonths(days)),
    edge: (x) => upTo2.format(x),
    hr: (x) => (x === null ? '–' : d2.format(x)),
    range: (lo, hi, f) => (lo === null || hi === null ? '–' : `${f(lo)}–${f(hi)}`),
    p: (x) => (x === null ? '–' : x < 0.001 ? '< 0.001' : d3.format(x)),
    points: (x) =>
      x === null ? '–' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${d1.format(Math.abs(x * 100))}`,
    month: (iso) => ym.format(utc(iso)),
    date: (iso) => ymd.format(utc(iso)),
  };
  return fmt;
}

/**
 * A hazard ratio as a change in risk, in whole percent: 0.73 -> 27 (27% lower), 1.06 -> -6 (6%
 * higher). A conversion of the engine's ratio for a sentence, not a new estimate.
 */
export function riskChange(hr: number): number {
  return Math.round((1 - hr) * 100);
}

/** A hazard ratio at the two decimals it is shown with (2.004 -> 2, 1.996 -> 2): for a choice
 * of words that must agree with the number on screen, not a new estimate. */
export function hrAsShown(hr: number): number {
  return Math.round(hr * 100) / 100;
}
