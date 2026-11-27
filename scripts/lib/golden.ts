import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generate, type CdashData } from '../../src/pipeline/generate/index.ts';
import { toAdam, type AdamData } from '../../src/pipeline/adam/index.ts';
import { toSdtm, type SdtmData } from '../../src/pipeline/sdtm/index.ts';
import { PUBLISHED_SEED } from '../../src/pipeline/published.ts';
import { hashOf } from './determinism-trap.ts';

/** The committed golden records of the published seed (only hashes and metadata, no data). */
export const GOLDEN_PATH = fileURLToPath(new URL('../../spec/golden/cdash.json', import.meta.url));
export const SDTM_GOLDEN_PATH = fileURLToPath(
  new URL('../../spec/golden/sdtm.json', import.meta.url),
);
export const ADAM_GOLDEN_PATH = fileURLToPath(
  new URL('../../spec/golden/adam.json', import.meta.url),
);
export const GOLDEN_SEED = PUBLISHED_SEED;

export interface Golden {
  description: string;
  seed: number;
  generatorVersion: number;
  sha256: string;
  records: Record<string, number>;
}

export interface SdtmGolden extends Golden {
  specVersion: number;
}

export function goldenOf(data: CdashData): Golden {
  return {
    description:
      'SHA-256 of the stable serialization (sorted keys) of generate(seed) for the published seed. ' +
      'Must be identical in every time zone and locale. Update with: node scripts/update-golden.ts',
    seed: data.meta.seed,
    generatorVersion: data.meta.generatorVersion,
    sha256: hashOf(data),
    records: Object.fromEntries(Object.entries(data.forms).map(([k, v]) => [k, v.length])),
  };
}

export function sdtmGoldenOf(cdash: CdashData, sdtm: SdtmData): SdtmGolden {
  return {
    description:
      'SHA-256 of the stable serialization (sorted keys) of toSdtm(generate(seed)) for the published ' +
      'seed. Must be identical in every time zone and locale. Update with: node scripts/update-golden.ts',
    seed: cdash.meta.seed,
    generatorVersion: cdash.meta.generatorVersion,
    specVersion: sdtm.meta.specVersion,
    sha256: hashOf(sdtm),
    records: Object.fromEntries(Object.entries(sdtm.domains).map(([k, v]) => [k, v.length])),
  };
}

export interface AdamGolden extends SdtmGolden {
  adamSpecVersion: number;
}

export function adamGoldenOf(cdash: CdashData, sdtm: SdtmData, adam: AdamData): AdamGolden {
  return {
    description:
      'SHA-256 of the stable serialization (sorted keys) of toAdam(toSdtm(generate(seed))) for the ' +
      'published seed. Must be identical in every time zone and locale. Update with: node scripts/update-golden.ts',
    seed: cdash.meta.seed,
    generatorVersion: cdash.meta.generatorVersion,
    specVersion: sdtm.meta.specVersion,
    adamSpecVersion: adam.meta.specVersion,
    sha256: hashOf(adam),
    records: Object.fromEntries(Object.entries(adam.datasets).map(([k, v]) => [k, v.length])),
  };
}

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
export const readGolden = (): Golden => readJson<Golden>(GOLDEN_PATH);
export const readSdtmGolden = (): SdtmGolden => readJson<SdtmGolden>(SDTM_GOLDEN_PATH);
export const currentGolden = (): Golden => goldenOf(generate(GOLDEN_SEED));
export const currentSdtmGolden = (): SdtmGolden => {
  const cdash = generate(GOLDEN_SEED);
  return sdtmGoldenOf(cdash, toSdtm(cdash));
};
export const readAdamGolden = (): AdamGolden => readJson<AdamGolden>(ADAM_GOLDEN_PATH);
export const currentAdamGolden = (): AdamGolden => {
  const cdash = generate(GOLDEN_SEED);
  const sdtm = toSdtm(cdash);
  return adamGoldenOf(cdash, sdtm, toAdam(sdtm));
};
