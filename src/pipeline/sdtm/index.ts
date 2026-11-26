import SPEC from '../../../spec/sdtm.json' with { type: 'json' };
import { mapToSdtm } from './engine.ts';
import type { CdashInput, SdtmData, SdtmSpec } from './types.ts';

export { mapToSdtm } from './engine.ts';
export { DERIVES } from './derive.ts';
export type { CdashInput, Row, Rule, SdtmData, SdtmSpec, Value } from './types.ts';

/** The committed mapping specification (spec/sdtm.json). */
export const SDTM_SPEC = SPEC as unknown as SdtmSpec;

/** CDASH -> SDTM with the committed specification (data-spec §4, §5.1). */
export const toSdtm = (cdash: CdashInput): SdtmData => mapToSdtm(cdash, SDTM_SPEC);
