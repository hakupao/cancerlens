/**
 * The seed a reader may ask for in the reproduction demonstration: a whole number from SEED_MIN
 * to SEED_MAX, typed in decimal digits (spaces around it are ignored; no sign, no exponent, no
 * separators). The generator accepts any 32-bit unsigned integer; the page keeps to six digits.
 * Pure: no DOM.
 */
export const SEED_MIN = 1;
export const SEED_MAX = 999_999;

export type SeedInput =
  { ok: true; seed: number } | { ok: false; why: 'empty' | 'notWhole' | 'range' };

export function parseSeed(text: string): SeedInput {
  const s = text.trim();
  if (s === '') return { ok: false, why: 'empty' };
  if (!/^\d+$/.test(s)) return { ok: false, why: 'notWhole' };
  // compared as text first: a long run of digits is out of range, never a rounded number
  if (s.replace(/^0+/, '').length > String(SEED_MAX).length) return { ok: false, why: 'range' };
  const n = Number(s);
  return n >= SEED_MIN && n <= SEED_MAX ? { ok: true, seed: n } : { ok: false, why: 'range' };
}
