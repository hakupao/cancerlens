import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { assertDeterministicModule, hashOf } from '../lib/determinism-trap.ts';

type RwdModule = typeof import('../../src/pipeline/rwd/index.ts');
const MODULE = fileURLToPath(new URL('../../src/pipeline/rwd/index.ts', import.meta.url));

describe('OSKELAN-RW cohort under the determinism trap', () => {
  it('each stage, fresh import under the trap, twice: SRC, CDM, ANL and conformance', async () => {
    const src = await assertDeterministicModule<RwdModule>(MODULE, (m) =>
      m.generateRwdSrc(1, { n: 400 }),
    );
    const cdm = await assertDeterministicModule<RwdModule>(MODULE, (m) =>
      m.toCdm(m.generateRwdSrc(1, { n: 400 })),
    );
    const anl = await assertDeterministicModule<RwdModule>(MODULE, (m) =>
      m.toAnl(m.toCdm(m.generateRwdSrc(1, { n: 400 }))),
    );
    const conf = await assertDeterministicModule<RwdModule>(MODULE, (m) =>
      m.runRwdConformance(m.runRwd(1, { n: 400 })),
    );
    for (const h of [src, cdm, anl, conf]) expect(h).toMatch(/^[0-9a-f]{64}$/);
  });

  it('the full published run is deterministic, and seeds differ', async () => {
    const full = await assertDeterministicModule<RwdModule>(MODULE, (m) =>
      m.runRwd(m.RWD_PUBLISHED_SEED),
    );
    const { runRwd } = (await import(MODULE)) as RwdModule;
    expect(hashOf(runRwd(2))).not.toBe(full);
  }, 60_000);
});
