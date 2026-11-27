import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { assertDeterministicModule } from '../lib/determinism-trap.ts';

type PipelineModule = typeof import('../../src/pipeline/index.ts');
const PIPELINE = fileURLToPath(new URL('../../src/pipeline/index.ts', import.meta.url));

describe('conformance and injection under the determinism trap', () => {
  it('runPipeline(1) -> runConformance, and injectDefects -> runConformance: two identical hashes', async () => {
    const hash = await assertDeterministicModule<PipelineModule>(PIPELINE, (m) => {
      const p = m.runPipeline(1, { plannedN: 120 });
      const { data, injected } = m.injectDefects(p, { seed: 5 });
      const dirty = m.runConformance(data);
      return {
        clean: m.runConformance(p),
        injected,
        dirty: dirty.totals,
        detection: m.detection(injected, dirty),
      };
    });
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
