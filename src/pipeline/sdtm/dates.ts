import { civilFromDays, daysFromCivil, isoDate } from '../generate/dates.ts';

/**
 * Dates in the SDTM mapping are whole days (days since 1970-01-01), converted with the same
 * integer civil-calendar arithmetic as the generator. No Date object, so no time zone.
 */
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const CRF = /^(\d\d|UN)-([A-Z]{3})-(\d{4}|UNKN)$/;
const pad2 = (n: number) => String(n).padStart(2, '0');

function validDay(y: number, m: number, d: number): boolean {
  const back = civilFromDays(daysFromCivil(y, m, d));
  return back.y === y && back.m === m && back.d === d;
}

/**
 * CRF date (DD-MON-YYYY, unknown parts UN / UNK / UNKN) to ISO 8601 (SDTMIG §4.4.2):
 * full -> YYYY-MM-DD; UN-MON-YYYY -> YYYY-MM; UN-UNK-YYYY -> YYYY; DD-UNK-YYYY -> YYYY---DD;
 * a completely unknown date -> null. Returns `{ ok: false }` for text that is not a valid CRF
 * date (for example 31-FEB-2023): the caller keeps the text unchanged, so conformance reports it.
 */
export function crfToIso(text: string): CrfIso {
  return cached(ISO_CACHE, text, parseCrf);
}

type CrfIso = { ok: true; iso: string | null } | { ok: false };

// Pure functions of a string, memoized on purpose: the same few thousand dates recur in every
// domain. The cache can only change speed, never a result; it is emptied when it grows past
// CACHE_LIMIT entries, so memory stays bounded.
const CACHE_LIMIT = 100_000;
const ISO_CACHE = new Map<string, CrfIso>();
const DAYS_CACHE = new Map<string, number | null>();
function cached<T>(cache: Map<string, T>, key: string, make: (k: string) => T): T {
  const hit = cache.get(key);
  if (hit !== undefined || cache.has(key)) return hit as T;
  if (cache.size > CACHE_LIMIT) cache.clear();
  const v = make(key);
  cache.set(key, v);
  return v;
}

function parseCrf(text: string): CrfIso {
  const m = CRF.exec(text);
  if (!m) return { ok: false };
  const [, dd, mon, yyyy] = m as unknown as [string, string, string, string];
  const month = mon === 'UNK' ? 0 : MON.indexOf(mon) + 1;
  if (mon !== 'UNK' && month === 0) return { ok: false };
  if (yyyy === 'UNKN') {
    return dd === 'UN' && month === 0 ? { ok: true, iso: null } : { ok: false };
  }
  const y = Number(yyyy);
  if (dd === 'UN') return { ok: true, iso: month === 0 ? yyyy : `${yyyy}-${pad2(month)}` };
  const d = Number(dd);
  if (month === 0) return d >= 1 && d <= 31 ? { ok: true, iso: `${yyyy}---${dd}` } : { ok: false };
  return validDay(y, month, d) ? { ok: true, iso: `${yyyy}-${pad2(month)}-${dd}` } : { ok: false };
}

/** Days of a complete ISO date `YYYY-MM-DD`; null for a partial or invalid value. */
export function isoToDays(v: unknown): number | null {
  return typeof v === 'string' ? cached(DAYS_CACHE, v, parseIso) : null;
}

function parseIso(v: string): number | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(v);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  return validDay(y, mo, d) ? daysFromCivil(y, mo, d) : null;
}

/** Days of a complete CRF date (DD-MON-YYYY); null for a partial or invalid one. */
export function crfToDays(v: unknown): number | null {
  if (typeof v !== 'string') return null;
  const r = crfToIso(v);
  return r.ok ? isoToDays(r.iso) : null;
}

export const daysToIso = isoDate;
export { civilFromDays };
