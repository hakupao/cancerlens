/**
 * Dates for the rules, in whole days since 1970-01-01, worked out here from the text of the data.
 * The calendar arithmetic is written again (a day count by years and months) rather than shared
 * with the generator or the mapping, so a date bug there cannot hide itself here. No Date object
 * is used.
 */
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const BEFORE_MONTH = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const monthLength = (y: number, m: number) =>
  m === 2 ? (leap(y) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31;
/** Days from 0001-01-01 to y-m-d (proleptic Gregorian, y >= 1). */
const ordinal = (y: number, m: number, d: number) => {
  const p = y - 1;
  return (
    365 * p +
    Math.floor(p / 4) -
    Math.floor(p / 100) +
    Math.floor(p / 400) +
    (BEFORE_MONTH[m - 1] as number) +
    (m > 2 && leap(y) ? 1 : 0) +
    d -
    1
  );
};
const EPOCH = ordinal(1970, 1, 1);

/** Days since 1970-01-01 of a calendar date, or null if the date does not exist. */
export function daysOf(y: number, m: number, d: number): number | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > monthLength(y, m)) return null;
  return ordinal(y, m, d) - EPOCH;
}

/** The ISO 8601 date (`YYYY-MM-DD`) of a day count, by the same year / month arithmetic. */
export function isoOf(days: number): string {
  const o = days + EPOCH;
  let y = Math.floor(o / 365.2425) + 1;
  while (ordinal(y, 1, 1) > o) y -= 1;
  while (ordinal(y + 1, 1, 1) <= o) y += 1;
  let m = 12;
  while (ordinal(y, m, 1) > o) m -= 1;
  const d = o - ordinal(y, m, 1) + 1;
  const pad = (n: number, w: number) => String(n).padStart(w, '0');
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

/** Whether a day count agrees with an ISO date at that date's precision (`YYYY`, `YYYY-MM`,
 * `YYYY---DD` or complete). False for anything that is not an ISO 8601 date. */
export function sameAtPrecision(days: number, iso: string): boolean {
  if (!ISO_DATE.test(iso)) return false;
  const full = isoOf(days);
  if (iso.includes('---'))
    return full.slice(0, 4) === iso.slice(0, 4) && full.slice(8) === iso.slice(7);
  return full.startsWith(iso);
}

export const FULL_ISO = /^(\d{4})-(\d\d)-(\d\d)$/;
/** ISO 8601 date, complete or reduced precision (YYYY, YYYY-MM), or with an omitted month (YYYY---DD). */
export const ISO_DATE =
  /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?|---(0[1-9]|[12]\d|3[01]))?$/;

/** Days of a complete ISO date (`YYYY-MM-DD`) that exists in the calendar; otherwise null. */
export function isoDays(v: unknown): number | null {
  if (typeof v !== 'string') return null;
  const m = FULL_ISO.exec(v);
  return m ? daysOf(Number(m[1]), Number(m[2]), Number(m[3])) : null;
}

/** Days of a CRF date (`DD-MON-YYYY`; `UN-MON-YYYY` counts as the 1st); null if not one. */
export function crfDays(v: unknown): number | null {
  if (typeof v !== 'string') return null;
  const m = /^(\d\d|UN)-([A-Z]{3})-(\d{4})$/.exec(v);
  if (!m) return null;
  const month = MONTHS.indexOf(m[2] as string) + 1;
  if (month === 0) return null;
  return daysOf(Number(m[3]), month, m[1] === 'UN' ? 1 : Number(m[1]));
}

/** A numeric ADaM value, or null. */
export const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);
