import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { assertDeterministicModule, hashOf } from '../lib/determinism-trap.ts';
import { sdtmOf, subject } from '../lib/adam-fixture.ts';

type PipelineModule = typeof import('../../src/pipeline/index.ts');
type AdamModule = typeof import('../../src/pipeline/adam/index.ts');
const PIPELINE = fileURLToPath(new URL('../../src/pipeline/index.ts', import.meta.url));
const ADAM = fileURLToPath(new URL('../../src/pipeline/adam/index.ts', import.meta.url));

describe('SDTM -> ADaM under the determinism trap', () => {
  it('whole chain runPipeline(1) = generate -> toSdtm -> toAdam: fresh import, two identical hashes', async () => {
    const hash = await assertDeterministicModule<PipelineModule>(PIPELINE, (m) => m.runPipeline(1));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('the derivation alone, on a hand-written fragment; another seed differs', async () => {
    const frag = sdtmOf(subject(1, { ovr: [[56, 'PR']] }), subject(2, { screenFailure: true }));
    const mini = await assertDeterministicModule<AdamModule>(ADAM, (m) => m.toAdam(frag));
    expect(mini).toMatch(/^[0-9a-f]{64}$/);
    const h2 = await assertDeterministicModule<PipelineModule>(
      PIPELINE,
      (m) => m.runPipeline(2, { plannedN: 40 }).adam,
    );
    const { runPipeline } = (await import(PIPELINE)) as PipelineModule;
    expect(hashOf(runPipeline(3, { plannedN: 40 }).adam)).not.toBe(h2);
  });
});
