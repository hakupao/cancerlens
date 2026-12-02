/**
 * The default requests of the Charts and Analysis pages, without `group` (the site's current
 * group is added when they run). docs/request-protocol.md §2–§4.
 */
import type { Body } from '../views/registry';
import { ARM_CTL } from '../charts/tokens.ts';

/** The subgroup variables of the forest plot (study-design §3). */
export const SUBGROUPS = [
  'ADSL.AGEGR1',
  'ADSL.SEX',
  'ADSL.REGION1',
  'ADSL.ECOGBL',
  'ADSL.RASSTAT',
  'ADSL.BRAFSTAT',
  'ADSL.PRIMSIDE',
  'ADSL.LIVMETFL',
  'ADSL.METORGGR',
  'ADSL.CHEMOBB',
  'ADSL.BIOLCAT',
  'ADSL.PRADJFL',
];

export const ARM = 'ADSL.TRT01P';

export const ARM_BY_BOR: Body = {
  v: 1,
  type: 'aggregate',
  source: 'ADSL',
  by: [{ field: ARM, missing: false }, { field: 'DERIVED.BOR' }],
  metric: { count: 'subjects' },
};
export const AGE_BINS: Body = {
  v: 1,
  type: 'aggregate',
  source: 'ADSL',
  by: [{ field: 'ADSL.AGE', bins: { width: 5 } }],
  metric: { count: 'subjects' },
};
export const ENROLMENT: Body = {
  v: 1,
  type: 'aggregate',
  source: 'ADSL',
  by: [{ field: 'ADSL.RANDDT', interval: 'month' }],
  metric: { count: 'subjects' },
};

export type Endpoint = 'PFS' | 'OS';
export const kmRequest = (param: Endpoint): Body => ({ v: 1, type: 'km', param, by: ARM });
export const tteRequest = (param: Endpoint): Body => ({
  v: 1,
  type: 'tte',
  param,
  by: ARM,
  reference: ARM_CTL,
  stratified: true,
});
export const FOREST: Body = {
  v: 1,
  type: 'forest',
  param: 'PFS',
  by: ARM,
  reference: ARM_CTL,
  subgroups: SUBGROUPS,
};
/** The baseline variables of the analysis page's Table 1 (data-spec §2.1 V2). */
export const TABLE1_ROWS = [
  'ADSL.AGE',
  'ADSL.AGEGR1',
  'ADSL.SEX',
  'ADSL.RACE',
  'ADSL.ETHNIC',
  'ADSL.REGION1',
  'ADSL.ECOGBL',
  'ADSL.RASSTAT',
  'ADSL.BRAFSTAT',
  'ADSL.PRIMSITE',
  'ADSL.PRIMSIDE',
  'ADSL.STAGEDX',
  'ADSL.SYNMETFL',
  'ADSL.LIVMETFL',
  'ADSL.METORGGR',
  'ADSL.PRADJFL',
  'ADSL.CHEMOBB',
  'ADSL.BIOLOGIC',
  'ADSL.BSLD',
];
export const TABLE1: Body = { v: 1, type: 'table1', by: ARM, rows: TABLE1_ROWS };
export const RESPONSE: Body = {
  v: 1,
  type: 'response',
  param: 'BOR',
  by: ARM,
  reference: ARM_CTL,
};
/** The response section's request: best overall response, unconfirmed (BOR, the primary
 * analysis) or confirmed (CBOR, the sensitivity analysis), by arm with the control arm as the
 * reference. */
export const responseBody = (param: 'BOR' | 'CBOR'): Body => ({ ...RESPONSE, param });
export const SUBSEQUENT: Body = {
  v: 1,
  type: 'flow',
  steps: [ARM, 'ADSL.SUBL2C', 'ADSL.SUBL3C'],
};

/** The analysis page's time-to-event requests (endpoint PFS, OS or DOR). The comparison is
 * stratified for the whole group and unstratified within a subgroup (as the forest plot). */
export type TteEndpoint = 'PFS' | 'OS' | 'DOR';
export const kmBody = (ep: TteEndpoint, by: string = ARM): Body => ({
  v: 1,
  type: 'km',
  param: ep,
  by,
});
export const tteBody = (ep: TteEndpoint, stratified = true): Body => ({
  v: 1,
  type: 'tte',
  param: ep,
  by: ARM,
  reference: ARM_CTL,
  stratified,
});
export const forestBody = (ep: TteEndpoint): Body => ({ ...FOREST, param: ep });
