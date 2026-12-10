import type { RwdAnl } from './analysis.ts';
import type { RwdCdm } from './cdm.ts';
import type { RwdSrc } from './generate.ts';

/** The three layers of the cohort. */
export interface RwdData {
  src: RwdSrc;
  cdm: RwdCdm;
  anl: RwdAnl;
}
