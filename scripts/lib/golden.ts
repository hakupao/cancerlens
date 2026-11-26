import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generate, type CdashData } from '../../src/pipeline/generate/index.ts';
import { hashOf } from './determinism-trap.ts';

/** The committed golden record for the temporary seed (only the hash and metadata, no data). */
export const GOLDEN_PATH = fileURLToPath(
  new URL('../../spec/golden/cdash-seed1.json', import.meta.url),
);
export const GOLDEN_SEED = 1;

export interface Golden {
  description: string;
  seed: number;
  generatorVersion: number;
  sha256: string;
  records: Record<string, number>;
}

export function goldenOf(data: CdashData): Golden {
  return {
    description:
      'SHA-256 of the stable serialization (sorted keys) of generate(seed) for the temporary seed. ' +
      'Must be identical in every time zone and locale. Update with: node scripts/update-golden.ts',
    seed: data.meta.seed,
    generatorVersion: data.meta.generatorVersion,
    sha256: hashOf(data),
    records: Object.fromEntries(Object.entries(data.forms).map(([k, v]) => [k, v.length])),
  };
}

export const readGolden = (): Golden => JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as Golden;
export const currentGolden = (): Golden => goldenOf(generate(GOLDEN_SEED));
