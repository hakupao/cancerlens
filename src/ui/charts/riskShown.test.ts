import { describe, expect, it } from 'vitest';
import { PHONE_MAX_NUMBERS, phoneTimes, RISK_MIN_GAP } from './riskShown.ts';

/** The numbers at risk a phone shows (Step 44d, round 2): a stride that keeps the row short and
 * its numbers apart, never a fixed number of months. */
const M = 30.4375;
const every = (months: number, last: number) =>
  Array.from({ length: Math.floor(last / months) + 1 }, (_, k) => k * months * M);

describe('phoneTimes', () => {
  it('the trial’s times (every 3 months to 24): every 6 months, as before', () => {
    const times = every(3, 24);
    // 320 px: 3 months ≈ 27 px, three-digit numbers 25 px wide
    const x = (t: number) => 48 + (t / M) * 9;
    expect(phoneTimes(times, x, 25).map((t) => Math.round(t / M))).toEqual([0, 6, 12, 18, 24]);
    // before the chart is drawn: the count alone
    expect(phoneTimes(times, () => null, 25)).toHaveLength(5);
  });
  it('the cohort’s times (every 12 months to 96): every 24 months, wider apart when needed', () => {
    const times = every(12, 96);
    const roomy = (t: number) => 48 + (t / M) * 2.6; // 12 months ≈ 31 px
    expect(phoneTimes(times, roomy, 37).map((t) => Math.round(t / M))).toEqual([0, 24, 48, 72, 96]);
    // narrower than the widest number and a gap at every second time: every third
    const tight = (t: number) => 48 + (t / M) * 1.8; // 24 months ≈ 43 px < 37 + 8
    const shown = phoneTimes(times, tight, 37).map((t) => Math.round(t / M));
    expect(shown).toEqual([0, 36, 72]);
  });
  it('other time lists fall on round months where a fitting stride allows', () => {
    const x = (t: number) => 48 + (t / M) * 9; // 9 px a month
    const months = (ts: number[]) => ts.map((t) => Math.round(t / M));
    // every month to 24: every 6 months (not every 5)
    expect(months(phoneTimes(every(1, 24), x, 25))).toEqual([0, 6, 12, 18, 24]);
    // every 4 months to 24: every 12 months (not every 8)
    expect(months(phoneTimes(every(4, 24), x, 25))).toEqual([0, 12, 24]);
    // every 3 months to 30: every 9 would fit in five, but 6 does not; 12 does
    expect(months(phoneTimes(every(3, 30), x, 25))).toEqual([0, 12, 24]);
  });
  it('never more than the cap, neighbours always apart', () => {
    for (const n of [1, 2, 5, 9, 17, 30]) {
      const times = every(1, n - 1);
      const x = (t: number) => (t / M) * 10;
      const shown = phoneTimes(times, x, 20);
      expect(shown.length).toBeLessThanOrEqual(PHONE_MAX_NUMBERS);
      expect(shown[0]).toBe(0);
      for (let i = 1; i < shown.length; i++)
        expect(x(shown[i]!) - x(shown[i - 1]!)).toBeGreaterThanOrEqual(20 + RISK_MIN_GAP);
    }
  });
});
