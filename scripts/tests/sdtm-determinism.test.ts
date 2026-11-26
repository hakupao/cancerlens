import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { assertDeterministicModule, hashOf } from '../lib/determinism-trap.ts';
import { miniCdash } from '../lib/sdtm-fixture.ts';

type PipelineModule = typeof import('../../src/pipeline/index.ts');
type SdtmModule = typeof import('../../src/pipeline/sdtm/index.ts');
const PIPELINE = fileURLToPath(new URL('../../src/pipeline/index.ts', import.meta.url));
const SDTM = fileURLToPath(new URL('../../src/pipeline/sdtm/index.ts', import.meta.url));

describe('CDASH -> SDTM under the determinism trap', () => {
  it('whole path generate(1) -> toSdtm: fresh import under the trap, two identical hashes', async () => {
    const hash = await assertDeterministicModule<PipelineModule>(PIPELINE, (m) =>
      m.toSdtm(m.generate(1)),
    );
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('the mapping alone, on the hand-written fragment, and other seeds differ', async () => {
    const mini = await assertDeterministicModule<SdtmModule>(SDTM, (m) => m.toSdtm(miniCdash()));
    expect(mini).toMatch(/^[0-9a-f]{64}$/);
    const h2 = await assertDeterministicModule<PipelineModule>(PIPELINE, (m) =>
      m.toSdtm(m.generate(2, { plannedN: 40 })),
    );
    expect(h2).not.toBe(mini);
    const { generate, toSdtm } = (await import(PIPELINE)) as PipelineModule;
    expect(hashOf(toSdtm(generate(3, { plannedN: 40 })))).not.toBe(h2);
  });
});
