import { describe, expect, it } from 'vitest';
import { generate } from '../../src/pipeline/generate/index.ts';
import { hashOf } from '../lib/determinism-trap.ts';
import { GOLDEN_SEED, readGolden } from '../lib/golden.ts';

/**
 * Engines may compute Math.log / exp / pow / cos a few ulp apart. Perturb every result by up to
 * +-64 ulp (a deterministic pattern, no randomness) and require the hash of the published seed
 * to stay the golden one: the output does not depend on the last bits of these functions.
 */
function nudge(x: number, ulps: number): number {
  if (!Number.isFinite(x) || x === 0) return x;
  const f = new Float64Array([x]);
  const b = new BigInt64Array(f.buffer);
  b[0] = (b[0] as bigint) + BigInt(ulps);
  return f[0] as number;
}

describe('output is insensitive to last-bit differences in Math functions', () => {
  it('+-64 ulp on every Math.log / exp / pow / cos call leaves the golden hash unchanged', () => {
    const names = ['log', 'exp', 'pow', 'cos'] as const;
    const M = Math as unknown as Record<string, (...a: number[]) => number>;
    const real = names.map((n) => M[n] as (...a: number[]) => number);
    let i = 0;
    names.forEach((n, k) => {
      const f = real[k] as (...a: number[]) => number;
      M[n] = (...a: number[]) => {
        const k = ((i++ * 37) % 128) - 64; // -64..63, then skip 0: every call is moved by 1..64 ulp
        return nudge(f(...a), k >= 0 ? k + 1 : k);
      };
    });
    try {
      expect(hashOf(generate(GOLDEN_SEED))).toBe(readGolden().sha256);
      expect(i).toBeGreaterThan(10000);
    } finally {
      names.forEach((n, k) => (M[n] = real[k] as (...a: number[]) => number));
    }
  });
});
