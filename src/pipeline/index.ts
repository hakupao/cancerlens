// Bottom layer: generate -> sdtm -> adam -> conformance. See ./README.md.
// Every stage needs an assertDeterministicModule() test (scripts/tests/).
export { generate, type CdashData, type GenerateOptions } from './generate/index.ts';
export { SDTM_SPEC, toSdtm, type SdtmData } from './sdtm/index.ts';
