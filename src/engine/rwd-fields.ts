/** The OSKELAN-RW cohort's field registry (spec/rwd-fields.json, shape checked by
 * spec/rwd-fields.schema.json): the fields a cohort group may name, in the grammar of the
 * trial's registry (`fields.ts`), with one population, ALL. A module of its own, so the trial's
 * pages never load it. */
import RWD_FIELDS_JSON from '../../spec/rwd-fields.json' with { type: 'json' };
import type { Registry } from './fields.ts';

/** The population of every cohort group: every patient of the cohort. */
export const RWD_POPULATION = 'ALL' as const;

/** The committed cohort registry (spec/rwd-fields.json). */
export const RWD_FIELDS = RWD_FIELDS_JSON as unknown as Registry;
