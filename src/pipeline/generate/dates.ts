/**
 * Dates are integers: days since 1970-01-01 (UTC). Conversion to and from the civil calendar uses
 * only integer arithmetic (H. Hinnant's days_from_civil / civil_from_days), so no Date object and
 * no time zone is ever involved.
 */
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export function daysFromCivil(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const mp = (m + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function civilFromDays(z: number): { y: number; m: number; d: number } {
  const zz = z + 719468;
  const era = Math.floor(zz / 146097);
  const doe = zz - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  );
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { y: era * 400 + yoe + (m <= 2 ? 1 : 0), m, d };
}

const pad = (n: number, w: number) => String(n).padStart(w, '0');

/** ISO 8601 `YYYY-MM-DD`. */
export function isoDate(days: number): string {
  const { y, m, d } = civilFromDays(days);
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

/** CRF date `DD-MON-YYYY` (data-spec §1: dates are collected this way). */
export function crfDate(days: number): string {
  const { y, m, d } = civilFromDays(days);
  return `${pad(d, 2)}-${MON[m - 1]}-${pad(y, 4)}`;
}

/** CRF date with an unknown day: `UN-MON-YYYY`. */
export function crfDateNoDay(days: number): string {
  const { y, m } = civilFromDays(days);
  return `UN-${MON[m - 1]}-${pad(y, 4)}`;
}

/** Parse a full or day-unknown CRF date back to days (day-unknown -> the 1st). Null if invalid. */
export function parseCrfDate(s: string): number | null {
  const m = /^(\d\d|UN)-([A-Z]{3})-(\d{4})$/.exec(s);
  if (!m) return null;
  const month = MON.indexOf(m[2] as string) + 1;
  if (month === 0) return null;
  const y = Number(m[3]);
  const d = m[1] === 'UN' ? 1 : Number(m[1]);
  const days = daysFromCivil(y, month, d);
  const back = civilFromDays(days);
  return back.y === y && back.m === month && back.d === d ? days : null;
}
