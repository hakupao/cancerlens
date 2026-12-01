import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { assertDeterministicModule, hashOf } from '../lib/determinism-trap.ts';

type ChainModule = typeof import('../lib/engine-chain.ts');
const CHAIN = fileURLToPath(new URL('../lib/engine-chain.ts', import.meta.url));

describe('pipeline + query engine + requests (aggregate, flow, km, tte, forest, response, table1) under the determinism trap', () => {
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
    for (const r of a.requests) {
      expect(r.ok).toBe(true);
      if (r.ok && r.type === 'aggregate') expect(r.cells.some((c) => c.subjects > 0)).toBe(true);
      if (r.ok && r.type === 'flow') expect(r.links.length).toBeGreaterThan(0);
      if (r.ok && r.type === 'km') expect(r.curves.every((c) => c.events > 0)).toBe(true);
      if (r.ok && r.type === 'tte') expect([r.status, r.cox?.status]).toEqual(['ok', 'ok']);
      if (r.ok && r.type === 'forest') expect(r.rows.some((x) => x.status === 'ok')).toBe(true);
      if (r.ok && r.type === 'response') expect(r.difference?.status).toBe('ok');
      if (r.ok && r.type === 'table1')
        expect(r.rows.every((x) => x.test.status === 'ok')).toBe(true);
    }
    expect(a.requestKeys.every((k) => (k as { ok: boolean }).ok)).toBe(true);
    expect(hashOf(m.run(2, 120))).not.toBe(hashOf(a));
  });

  it('the seed-selection judge on seed 1 (every target request): fresh import, two identical hashes', async () => {
    const path = fileURLToPath(new URL('../lib/targets-chain.ts', import.meta.url));
    type M = typeof import('../lib/targets-chain.ts');
    const hash = await assertDeterministicModule<M>(path, (m) => m.run(1));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('an equivalent spelling of each request: the same canonical key and the same result', async () => {
    const m = (await import(CHAIN)) as ChainModule;
    const { canonicalizeRequest, prepare, run } = await import('../../src/engine/index.ts');
    const { runPipeline } = await import('../../src/pipeline/index.ts');
    const p = prepare(runPipeline(1, { plannedN: 120 }).adam);
    // Reverse every key order and spell the defaults out: an equivalent request.
    const respell = (x: unknown): unknown => {
      if (Array.isArray(x)) return x.map(respell);
      if (typeof x !== 'object' || x === null) return x;
      const o = x as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(o).reverse()) out[k] = respell(o[k]);
      if ('field' in o && !('op' in o) && !('empty' in o)) out['empty'] = true;
      return out;
    };
    for (const r of m.CHAIN_REQUESTS) {
      const twin = respell(r);
      expect(JSON.stringify(twin)).not.toBe(JSON.stringify(r));
      expect(canonicalizeRequest(twin)).toEqual(canonicalizeRequest(r));
      expect(JSON.stringify(run(p, twin))).toBe(JSON.stringify(run(p, r)));
    }
  });
});
