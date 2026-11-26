import SPEC from '../../../spec/adam.json' with { type: 'json' };
import { deriveAdam } from './engine.ts';
import type { AdamData, AdamSpec, SdtmData } from './types.ts';

export { deriveAdam } from './engine.ts';
export { BUILDERS, DERIVES } from './derive.ts';
export { bestResponse, percent, plannedDay, progressionFree, slotOf } from './tte.ts';
export type { AdamData, AdamSpec, Rule } from './types.ts';

/** The committed derivation specification (spec/adam.json). */
export const ADAM_SPEC = SPEC as unknown as AdamSpec;

/** SDTM -> ADaM with the committed specification (data-spec §5.0, §5.2-§5.4). */
export const toAdam = (sdtm: SdtmData): AdamData => deriveAdam(sdtm, ADAM_SPEC);
