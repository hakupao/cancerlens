import { toAdam } from './adam/index.ts';
import type { AdamData } from './adam/types.ts';
import { generate, type CdashData, type GenerateOptions } from './generate/index.ts';
import { toSdtm } from './sdtm/index.ts';
import type { SdtmData } from './sdtm/types.ts';

export interface PipelineResult {
  cdash: CdashData;
  sdtm: SdtmData;
  adam: AdamData;
}

/** The whole chain in one call, as the browser runs it: generate -> toSdtm -> toAdam. */
export function runPipeline(seed: number, options?: GenerateOptions): PipelineResult {
  const cdash = generate(seed, options);
  const sdtm = toSdtm(cdash);
  return { cdash, sdtm, adam: toAdam(sdtm) };
}
