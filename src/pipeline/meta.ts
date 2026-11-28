/**
 * The variable metadata of the three layers, as data: CDASH forms and fields
 * (spec/cdash-meta.json), the SDTMIG order, label, type and Core of the SDTM variables
 * (spec/sdtmig-meta.json) and the same for the ADaM variables (spec/adam-meta.json). Read by the
 * data table; the generation path does not use it.
 */
import CDASH_JSON from '../../spec/cdash-meta.json' with { type: 'json' };
import SDTMIG_JSON from '../../spec/sdtmig-meta.json' with { type: 'json' };
import ADAM_JSON from '../../spec/adam-meta.json' with { type: 'json' };

export interface CdashMeta {
  forms: {
    form: string;
    name: string;
    byVisit: boolean;
    fields: { name: string; label: string; type: 'Char' | 'Num' | 'Date' }[];
  }[];
}
export interface SdtmigMeta {
  domainOrder: string[];
  variables: { domain: string; variable: string; label: string; type: string; core: string }[];
}
export interface AdamMeta {
  datasetOrder: string[];
  variables: {
    dataset: string;
    variable: string;
    label: string;
    type: string;
    core: string;
    studyCore?: string;
  }[];
}

export const CDASH_META = CDASH_JSON as unknown as CdashMeta;
export const SDTMIG_META = SDTMIG_JSON as unknown as SdtmigMeta;
export const ADAM_META = ADAM_JSON as unknown as AdamMeta;
