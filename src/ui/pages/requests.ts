/**
 * The default requests of the Charts and Analysis pages, without `group` (the site's current
 * group is added when they run). docs/request-protocol.md §2–§4.
 */
import type { Body } from '../views/registry';
import { ARM_CTL } from '../charts/tokens';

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
export const RESPONSE: Body = {
  v: 1,
  type: 'response',
  param: 'BOR',
  by: ARM,
  reference: ARM_CTL,
};
export const SUBSEQUENT: Body = {
  v: 1,
  type: 'flow',
  steps: [ARM, 'ADSL.SUBL2C', 'ADSL.SUBL3C'],
};
