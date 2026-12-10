import { describe, expect, it } from 'vitest';
import {
  civilFromDays,
  crfDate,
  crfDateNoDay,
  daysFromCivil,
  isoDate,
  parseCrfDate,
} from '../../src/pipeline/generate/dates.ts';
import { applyFixedPoint, fixedPoint, fixedText } from '../../src/pipeline/generate/fixed.ts';
import type { Course } from '../../src/pipeline/generate/course.ts';
import { applyDoseDelays } from '../../src/pipeline/generate/dosing.ts';
import type { Randomized } from '../../src/pipeline/generate/population.ts';
import { Rng } from '../../src/pipeline/generate/rng.ts';

describe('Rng (mulberry32)', () => {
  it('matches the reference mulberry32 sequence', () => {
    // Reference values from the published mulberry32 algorithm, seed 42 (same as determinism-trap.test.ts).
    const ref = (seed: number) => {
      let s = seed >>> 0;
      return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };
    const a = new Rng(42);
    const b = ref(42);
    for (let i = 0; i < 1000; i += 1) expect(a.next()).toBe(b());
  });

  it('rejects seeds that are not 32-bit unsigned integers', () => {
    for (const bad of [-1, 1.5, 2 ** 32, Number.NaN]) expect(() => new Rng(bad)).toThrow(/seed/);
  });

  it('fork depends only on the initial seed and the label, not on draws made so far', () => {
    const a = new Rng(7);
    const b = new Rng(7);
    for (let i = 0; i < 50; i += 1) b.next();
    expect(a.fork('ae').next()).toBe(b.fork('ae').next());
    expect(a.fork('ae').fork(3).next()).toBe(b.fork('ae').fork(3).next());
    expect(a.fork('ae').next()).not.toBe(a.fork('tte').next());
    expect(a.fork(1).next()).not.toBe(a.fork(2).next());
    expect(new Rng(7).fork('x').next()).not.toBe(new Rng(8).fork('x').next());
  });

  it('distributions have the right shape (large-sample means)', () => {
    const r = new Rng(123);
    const n = 20000;
    const mean = (f: () => number) => {
      let s = 0;
      for (let i = 0; i < n; i += 1) s += f();
      return s / n;
    };
    expect(mean(() => r.normal(5, 2))).toBeCloseTo(5, 1);
    expect(mean(() => r.exponential(0.5))).toBeCloseTo(2, 1);
    // Weibull(shape 1) is exponential with mean = scale.
    expect(mean(() => r.weibull(1, 3))).toBeCloseTo(3, 1);
    const ints = new Set<number>();
    for (let i = 0; i < 2000; i += 1) ints.add(r.int(2, 5));
    expect([...ints].sort()).toEqual([2, 3, 4, 5]);
    const w = { a: 0, b: 0 };
    for (let i = 0; i < n; i += 1)
      w[
        r.weighted([
          ['a', 1],
          ['b', 3],
        ] as const)
      ] += 1;
    expect(w.b / n).toBeCloseTo(0.75, 1);
  });

  it('permuted blocks are balanced within every complete block', () => {
    const next = new Rng(9).blocks(['KVR', 'SOC'] as const, 2);
    for (let b = 0; b < 50; b += 1) {
      const block = [next(), next(), next(), next()];
      expect(block.filter((x) => x === 'KVR')).toHaveLength(2);
    }
  });
});

describe('integer dates (no Date objects)', () => {
  it('round-trips every day from 1900 to 2100 and agrees with Date.UTC', () => {
    for (let z = daysFromCivil(1900, 1, 1); z <= daysFromCivil(2100, 12, 31); z += 1) {
      const { y, m, d } = civilFromDays(z);
      expect(daysFromCivil(y, m, d)).toBe(z);
    }
    for (const [y, m, d] of [
      [1970, 1, 1],
      [2000, 2, 29],
      [2022, 9, 12],
      [2025, 1, 2],
      [1900, 3, 1],
    ] as const) {
      expect(daysFromCivil(y, m, d)).toBe(Date.UTC(y, m - 1, d) / 86400000);
    }
  });

  it('formats ISO and CRF dates, and parses CRF dates back', () => {
    const z = daysFromCivil(2025, 1, 2);
    expect(isoDate(z)).toBe('2025-01-02');
    expect(crfDate(z)).toBe('02-JAN-2025');
    expect(crfDateNoDay(z)).toBe('UN-JAN-2025');
    expect(parseCrfDate('02-JAN-2025')).toBe(z);
    expect(parseCrfDate('UN-JAN-2025')).toBe(daysFromCivil(2025, 1, 1));
    expect(parseCrfDate('31-FEB-2025')).toBeNull();
    expect(parseCrfDate('2025-01-02')).toBeNull();
  });
});

describe('fixed-point output', () => {
  it('rounds to the declared decimals and normalizes -0', () => {
    expect(fixedPoint(12.345, 1)).toBe(12.3);
    expect(Object.is(fixedPoint(-0.0001, 2), 0)).toBe(true);
    expect(fixedText('TRORRES_MM', 23.6)).toBe('24');
    expect(() => fixedPoint(Number.NaN, 0)).toThrow();
  });

  it('refuses a numeric field without a declared precision', () => {
    expect(() => applyFixedPoint({ F99: [{ SOMETHING: 1.5 }] })).toThrow(/no declared precision/);
    const forms = { F01: [{ BRTHYY: 1960.4 as number | string | null }] };
    applyFixedPoint(forms);
    expect(forms.F01[0]?.BRTHYY).toBe(1960);
  });
});

describe('dose delays: whole cycles, first and last dose fixed (data-spec F12)', () => {
  type Ae = Parameters<typeof applyDoseDelays>[3][number];
  const ae = (start: number, grade: number, action: Ae['action'] = 'DRUG INTERRUPTED'): Ae =>
    ({ start, grade, action }) as Ae;
  const delayed = (cycles: number[], aes: Ae[], index = 1) => {
    const course = { cycles: [...cycles] } as Course;
    applyDoseDelays(new Rng(7), { index } as Randomized, course, aes);
    return course.cycles;
  };
  const grid = [0, 14, 29, 41, 56, 70];
  it('skips the first slot after the onset; later doses keep their dates', () => {
    expect(delayed(grid, [ae(5, 2)])).toEqual([0, 29, 41, 56, 70]);
    // onset on a dose day: the next slot is skipped
    expect(delayed(grid, [ae(14, 1)])).toEqual([0, 14, 41, 56, 70]);
  });
  it('interruptions add up; other actions delay nothing', () => {
    expect(delayed(grid, [ae(5, 2), ae(6, 1)])).toEqual([0, 41, 56, 70]);
    expect(delayed(grid, [ae(5, 2, 'DOSE REDUCED'), ae(6, 2, 'DRUG WITHDRAWN')])).toEqual(grid);
  });
  it('the last slot is never skipped: an interruption before it delays nothing', () => {
    expect(delayed(grid, [ae(60, 2)])).toEqual(grid);
    expect(delayed([0, 14], [ae(3, 2)])).toEqual([0, 14]);
  });
  it('a grade 3-4 interruption skips one or two slots, never the last; first and last dose stay', () => {
    const seen = new Set<number>();
    for (let index = 0; index < 200; index += 1) {
      const out = delayed(grid, [ae(5, 3)], index);
      seen.add(grid.length - out.length);
      expect(out[0]).toBe(0);
      expect(out.at(-1)).toBe(70);
      for (const d of out) expect(grid).toContain(d);
    }
    expect([...seen].sort()).toEqual([1, 2]);
  });
});
