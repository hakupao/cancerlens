// OSKELAN-RW cohort: generate (SRC) -> toCdm -> toAnl -> conformance. See ./README.md and
// docs/rwd-data-spec.md. Kept apart from the trial pipeline (src/pipeline/index.ts): its own
// seed, streams, golden files and conformance catalog.
import { hashOf } from '../hash.ts';
import { toAnl } from './analysis.ts';
import { toCdm } from './cdm.ts';
import { generateRwdSrc, type RwdGenerateOptions } from './generate.ts';
import type { RwdData } from './types.ts';

export type { RwdData };

/** The whole chain in one call: SRC -> CDM -> ANL. */
export function runRwd(seed: number, options?: RwdGenerateOptions): RwdData {
  const src = generateRwdSrc(seed, options);
  const cdm = toCdm(src);
  return { src, cdm, anl: toAnl(cdm) };
}

/** The three layer fingerprints, with the same hash as spec/golden/rwd-*.json. */
export function rwdFingerprints(data: RwdData): { src: string; cdm: string; anl: string } {
  return { src: hashOf(data.src), cdm: hashOf(data.cdm), anl: hashOf(data.anl) };
}

export { RWD_DCUTDT, RWD_GENERATOR_VERSION, RWD_N, RWD_SPEC, RWD_STUDYID } from './design.ts';
export { deriveLines, type Administration, type DerivedLine } from './lines.ts';
export { simulate, writeSrc, generateRwdSrc, type LatentPatient, type RwdSrc } from './generate.ts';
export { toCdm, type RwdCdm } from './cdm.ts';
export { toAnl, type RwdAnl } from './analysis.ts';
export {
  runRwdConformance,
  RWD_RULES,
  type RwdConformanceResult,
  type RwdIssue,
  type RwdRule,
} from './conformance.ts';
export { RWD_PUBLISHED_SEED } from './published.ts';
export { visitIndex, visitsOf, VISIT_KINDS, type RwdVisits } from './visits.ts';
