import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { assertDeterministicModule, hashOf } from '../lib/determinism-trap.ts';

type ChainModule = typeof import('../lib/engine-chain.ts');
const CHAIN = fileURLToPath(new URL('../lib/engine-chain.ts', import.meta.url));

describe('pipeline + query engine under the determinism trap', () => {
  it('runPipeline(1, { plannedN: 120 }) -> prepare -> evaluate: fresh import, two identical hashes', async () => {
    const hash = await assertDeterministicModule<ChainModule>(CHAIN, (m) => m.run(1, 120));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('the groups hit non-empty, different sets, so the hash covers real work; another seed differs', async () => {
    const m = (await import(CHAIN)) as ChainModule;
    const a = m.run(1, 120);
    for (const r of a.results) {
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.count).toBeGreaterThan(0);
        expect(r.count).toBeLessThan(r.base);
      }
    }
    expect(a.keys.every((k) => (k as { ok: boolean }).ok)).toBe(true);
    expect(hashOf(m.run(2, 120))).not.toBe(hashOf(a));
  });
});
