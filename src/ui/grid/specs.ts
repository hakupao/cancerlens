/**
 * The specifications the data table reads, in one module: the page imports it on demand, so the
 * JSON is not part of the other pages' scripts.
 */
import { FIELDS } from '../../engine/fields.ts';
import { ADAM_SPEC } from '../../pipeline/adam/index.ts';
import { ADAM_META, CDASH_META, SDTMIG_META } from '../../pipeline/meta.ts';
import { SDTM_SPEC } from '../../pipeline/sdtm/index.ts';
import type { LineageSpecs } from '../inspector/lineage.ts';
import type { ColumnSpecs } from './columns.ts';

export const COLUMN_SPECS: ColumnSpecs = {
  cdash: CDASH_META,
  sdtmig: SDTMIG_META,
  adamMeta: ADAM_META,
  sdtm: SDTM_SPEC as unknown as ColumnSpecs['sdtm'],
  adam: ADAM_SPEC as unknown as ColumnSpecs['adam'],
  registry: FIELDS as unknown as ColumnSpecs['registry'],
};

export const LINEAGE_SPECS: LineageSpecs = {
  adam: ADAM_SPEC as unknown as LineageSpecs['adam'],
  sdtm: SDTM_SPEC as unknown as LineageSpecs['sdtm'],
  registry: FIELDS as unknown as LineageSpecs['registry'],
  cdash: CDASH_META,
};
