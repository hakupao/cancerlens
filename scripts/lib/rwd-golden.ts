import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { RWD_PUBLISHED_SEED, runRwd, type RwdData } from '../../src/pipeline/rwd/index.ts';
import { hashOf } from './determinism-trap.ts';

/**
 * The committed fingerprints of the published cohort seed, one file per layer
 * (spec/golden/rwd-src.json, rwd-cdm.json, rwd-anl.json), kept apart from the trial's golden
 * files: changing the cohort never touches them.
 */
export const RWD_GOLDEN_LAYERS = ['src', 'cdm', 'anl'] as const;
export type RwdGoldenLayer = (typeof RWD_GOLDEN_LAYERS)[number];
export const rwdGoldenPath = (layer: RwdGoldenLayer) =>
  fileURLToPath(new URL(`../../spec/golden/rwd-${layer}.json`, import.meta.url));

export interface RwdGolden {
  description: string;
  seed: number;
  generatorVersion: number;
  specVersion: number;
  sha256: string;
  records: Record<string, number>;
}

const WHAT: Record<RwdGoldenLayer, string> = {
  src: 'the two hospital exports (SRC) of the OSKELAN-RW cohort, generateRwdSrc(seed)',
  cdm: 'the OMOP-style CDM of the OSKELAN-RW cohort, toCdm(SRC)',
  anl: 'the analysis datasets of the OSKELAN-RW cohort, toAnl(CDM)',
};

function counts(data: RwdData, layer: RwdGoldenLayer): Record<string, number> {
  const tables: Record<string, unknown[]> =
    layer === 'src'
      ? Object.fromEntries([
          ...Object.entries(data.src.A).map(([k, v]) => [`A.${k}`, v]),
          ...Object.entries(data.src.B).map(([k, v]) => [`B.${k}`, v]),
        ])
      : layer === 'cdm'
        ? data.cdm.tables
        : data.anl.datasets;
  return Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
}

export function rwdGoldenOf(data: RwdData, layer: RwdGoldenLayer): RwdGolden {
  return {
    description: `SHA-256 of the stable serialization (sorted keys) of ${WHAT[layer]} for the published cohort seed. Must be identical in every time zone and locale. Update with: node scripts/update-rwd-golden.ts`,
    seed: data.src.meta.seed,
    generatorVersion: data.src.meta.generatorVersion,
    specVersion: data.src.meta.specVersion,
    sha256: hashOf(data[layer]),
    records: counts(data, layer),
  };
}

export const readRwdGolden = (layer: RwdGoldenLayer): RwdGolden =>
  JSON.parse(readFileSync(rwdGoldenPath(layer), 'utf8')) as RwdGolden;
export const currentRwd = (): RwdData => runRwd(RWD_PUBLISHED_SEED);
