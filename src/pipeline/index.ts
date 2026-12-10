// Bottom layer: generate -> sdtm -> adam -> conformance. See ./README.md.
// Every stage needs an assertDeterministicModule() test (scripts/tests/).
export { generate, type CdashData, type GenerateOptions } from './generate/index.ts';
export { SDTM_SPEC, toSdtm, type SdtmData } from './sdtm/index.ts';
export { ADAM_SPEC, toAdam, type AdamData } from './adam/index.ts';
export { runPipeline, type PipelineResult } from './run.ts';
export { hashOf, sha256, sha256Text, stableSerialize, utf8 } from './hash.ts';
export { PUBLISHED_SEED } from './published.ts';
export {
  coverage,
  DEFECT_KINDS,
  DEFECTS,
  detection,
  injectDefects,
  RULES,
  runConformance,
  type ConformanceInput,
  type ConformanceResult,
  type DefectKind,
  type InjectedDefect,
  type Issue,
  type RuleDef,
} from './conformance/index.ts';
export { cutCdash, REPLAY_CUTOFFS, replayFrame, type ReplayFrame } from './replay.ts';
