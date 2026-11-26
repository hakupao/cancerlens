import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { assertDeterministicModule, hashOf } from '../lib/determinism-trap.ts';

type GeneratorModule = typeof import('../../src/pipeline/generate/index.ts');
const MODULE = fileURLToPath(new URL('../../src/pipeline/generate/index.ts', import.meta.url));

describe('CDASH generator under the determinism trap', () => {
  it('full 460-subject run: fresh import under the trap, two identical hashes', async () => {
    const hash = await assertDeterministicModule<GeneratorModule>(MODULE, (m) => m.generate(1));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('other seeds and a small run are deterministic too, and seeds differ', async () => {
    const h2 = await assertDeterministicModule<GeneratorModule>(MODULE, (m) => m.generate(2));
    const small = await assertDeterministicModule<GeneratorModule>(MODULE, (m) =>
      m.generate(2, { plannedN: 40 }),
    );
    expect(h2).not.toBe(small);
    const { generate } = (await import(MODULE)) as GeneratorModule;
    expect(hashOf(generate(3))).not.toBe(h2);
  });
});
