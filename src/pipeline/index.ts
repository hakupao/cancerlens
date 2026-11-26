// Bottom layer: generate -> sdtm -> adam -> conformance (Steps 3-6). See ./README.md.
// Every stage needs an assertDeterministicModule() test (scripts/tests/).
export { generate, type CdashData, type GenerateOptions } from './generate/index.ts';
