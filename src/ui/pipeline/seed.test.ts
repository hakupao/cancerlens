import { describe, expect, it } from 'vitest';
import { parseSeed, SEED_MAX, SEED_MIN } from './seed';

describe('parseSeed', () => {
  it('whole numbers in range', () => {
    expect(parseSeed('1016')).toEqual({ ok: true, seed: 1016 });
    expect(parseSeed(' 7 ')).toEqual({ ok: true, seed: 7 });
    expect(parseSeed(String(SEED_MIN))).toEqual({ ok: true, seed: SEED_MIN });
    expect(parseSeed(String(SEED_MAX))).toEqual({ ok: true, seed: SEED_MAX });
    expect(parseSeed('000042')).toEqual({ ok: true, seed: 42 });
  });
  it('the range is 1 to 999,999 (the page says so)', () => {
    expect([SEED_MIN, SEED_MAX]).toEqual([1, 999_999]);
    expect(parseSeed('999999')).toEqual({ ok: true, seed: 999_999 });
    expect(parseSeed('1000000')).toEqual({ ok: false, why: 'range' });
  });
  it('anything else says why', () => {
    expect(parseSeed('')).toEqual({ ok: false, why: 'empty' });
    expect(parseSeed('   ')).toEqual({ ok: false, why: 'empty' });
    for (const s of [
      '1.5',
      '-3',
      '+3',
      '1e3',
      '0x10',
      '1,016',
      '1 016',
      'abc',
      '١٠١٦',
      'Infinity',
      'NaN',
    ])
      expect(parseSeed(s), s).toEqual({ ok: false, why: 'notWhole' });
    for (const s of ['0', '000', String(SEED_MAX + 1), '99999999999999999999999'])
      expect(parseSeed(s), s).toEqual({ ok: false, why: 'range' });
  });
});
