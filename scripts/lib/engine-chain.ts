import {
  canonicalize,
  canonicalizeRequest,
  evaluate,
  prepare,
  run as runRequest,
  type EvaluateResult,
  type RunResult,
} from '../../src/engine/index.ts';
import { runPipeline } from '../../src/pipeline/index.ts';

/**
 * Representative groups for the engine's determinism test and the full-data checks: subject-level
 * kinds, a derived field, every population, `exists` with atLeast and with not inside.
 */
export const CHAIN_GROUPS: unknown[] = [
  {
    v: 1,
    population: 'ITT',
    where: {
      and: [
        { field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] },
        { field: 'ADSL.PRIMSIDE', op: 'in', value: ['LEFT'] },
      ],
    },
  },
  {
    v: 1,
    population: 'SAF',
    where: {
      exists: 'ADAE',
      where: {
        and: [
          { field: 'ADAE.AEDECOD', op: 'in', value: ['Diarrhoea'] },
          { field: 'ADAE.ATOXGRN', op: 'between', value: { min: 3 } },
        ],
      },
    },
  },
  {
    v: 1,
    population: 'SCREENED',
    where: {
      or: [
        { not: { field: 'ADSL.RASSTAT', op: 'in', value: ['MUTANT'] } },
        { field: 'ADSL.AGE', op: 'between', value: { min: 70 } },
      ],
    },
  },
  {
    v: 1,
    population: 'RSEVAL',
    where: {
      and: [
        { field: 'DERIVED.BOR', op: 'in', value: ['CR', 'PR'] },
        { field: 'ADSL.RANDDT', op: 'between', value: { min: '2023-01-01' } },
        {
          exists: 'ADTR',
          where: { field: 'ADTR.PCHG', op: 'between', value: { max: -30 } },
          atLeast: 2,
        },
      ],
    },
  },
  {
    v: 1,
    population: 'ITT',
    where: {
      and: [
        { field: 'DERIVED.AEWORST', op: 'between', value: { min: 3 } },
        { not: { exists: 'ADAE', where: { not: { field: 'ADAE.AESER', op: 'is', value: 'N' } } } },
      ],
    },
  },
];

/** A tree of 20 leaves with 3 exists nodes (the live-count case of the explore page). */
export const BIG_TREE = {
  v: 1,
  population: 'ITT',
  where: {
    and: [
      { field: 'ADSL.AGE', op: 'between', value: { min: 30, max: 85 } },
      { field: 'ADSL.SEX', op: 'in', value: ['F', 'M'] },
      { field: 'ADSL.ECOGBL', op: 'in', value: [0, 1] },
      { field: 'ADSL.STAGEDX', op: 'between', value: { min: 'II' } },
      { not: { field: 'ADSL.BRAFSTAT', op: 'in', value: ['MUTANT'] } },
      { field: 'ADSL.RANDDT', op: 'between', value: { min: '2022-09-01', max: '2024-12-05' } },
      {
        or: [
          { field: 'ADSL.LIVMETFL', op: 'is', value: 'Y' },
          { field: 'ADSL.METORGN', op: 'gt', value: 1 },
        ],
      },
      { field: 'ADSL.BSLD', op: 'notMissing' },
      { field: 'ADSL.TRTDURD', op: 'gt', value: 0 },
      { field: 'DERIVED.PFSEVFL', op: 'notMissing' },
      {
        exists: 'ADAE',
        where: {
          and: [
            { field: 'ADAE.ATOXGRN', op: 'between', value: { min: 1 } },
            { field: 'ADAE.AEBODSYS', op: 'notIn', value: ['Liver tests'] },
            { field: 'ADAE.ASTDY', op: 'lt', value: 2000 },
          ],
        },
      },
      {
        exists: 'ADRS',
        where: {
          and: [
            { field: 'ADRS.PARAMCD', op: 'in', value: ['OVR'] },
            { field: 'ADRS.AVALC', op: 'between', value: { max: 'SD' } },
            { field: 'ADRS.ADT', op: 'between', value: { min: '2022-01-01' } },
          ],
        },
      },
      {
        exists: 'ADTR',
        where: {
          and: [
            { field: 'ADTR.AVAL', op: 'notMissing' },
            { field: 'ADTR.ANL01FL', op: 'is', value: 'Y' },
            { not: { field: 'ADTR.DTYPE', op: 'in', value: ['MINIMUM'] } },
          ],
        },
      },
    ],
  },
};

const ITT = CHAIN_GROUPS[0];
const ALL_ITT = { v: 1, population: 'ITT', where: { and: [] } };
/** Requests on groups: every dimension kind and binning, a record-level source with an ADSL
 * dimension, a summary, and a flow. */
export const CHAIN_REQUESTS: unknown[] = [
  {
    v: 1,
    type: 'aggregate',
    group: ITT,
    source: 'ADSL',
    by: [{ field: 'ADSL.TRT01P' }, { field: 'DERIVED.BOR' }],
    metric: { count: 'subjects' },
  },
  {
    v: 1,
    type: 'aggregate',
    group: CHAIN_GROUPS[2],
    source: 'ADSL',
    by: [
      { field: 'ADSL.AGE', bins: { width: 7, origin: 0.5 } },
      { field: 'ADSL.RANDDT', interval: 'week' },
    ],
    metric: { summary: 'ADSL.BSLD' },
  },
  {
    v: 1,
    type: 'aggregate',
    group: { v: 1, population: 'SAF', where: { and: [] } },
    source: 'ADAE',
    where: { field: 'ADAE.TRTEMFL', op: 'is', value: 'Y' },
    by: [{ field: 'ADAE.AEDECOD' }, { field: 'ADSL.TRT01A' }],
    metric: { count: 'subjects' },
  },
  {
    v: 1,
    type: 'aggregate',
    group: CHAIN_GROUPS[3],
    source: 'ADTR',
    by: [{ field: 'ADTR.PCHG', bins: { breaks: [-100, -30, 0, 20, 500] } }],
    metric: { count: 'records' },
  },
  {
    v: 1,
    type: 'flow',
    group: ITT,
    steps: ['ADSL.TRT01P', 'ADSL.SUBL2C', 'ADSL.SUBL3C'],
    missing: 'drop',
  },
  // The analysis requests: Kaplan-Meier, a stratified comparison, a forest plot, response rates.
  { v: 1, type: 'km', group: ALL_ITT, param: 'OS', by: 'ADSL.TRT01P', riskTimes: [0, 180, 360] },
  {
    v: 1,
    type: 'tte',
    group: ALL_ITT,
    param: 'PFS',
    by: 'ADSL.TRT01P',
    reference: 'Chemotherapy + Biologic',
    stratified: true,
  },
  {
    v: 1,
    type: 'forest',
    group: ALL_ITT,
    param: 'PFS',
    by: 'ADSL.TRT01P',
    reference: 'Chemotherapy + Biologic',
    subgroups: ['ADSL.SEX', 'ADSL.ECOGBL', 'ADSL.RASSTAT'],
  },
  {
    v: 1,
    type: 'response',
    group: { v: 1, population: 'RSEVAL', where: { and: [] } },
    param: 'BOR',
    by: 'ADSL.TRT01P',
    reference: 'Chemotherapy + Biologic',
  },
  // the baseline table: categories, a flag and numbers, with their tests
  {
    v: 1,
    type: 'table1',
    group: ALL_ITT,
    by: 'ADSL.TRT01P',
    rows: ['ADSL.SEX', 'ADSL.ECOGBL', 'ADSL.LIVMETFL', 'ADSL.AGE', 'ADSL.BSLD'],
  },
];

/** pipeline -> prepare -> evaluate (and canonicalize) every group, run every request: plain
 * JSON. */
export function run(
  seed: number,
  plannedN?: number,
): { results: EvaluateResult[]; keys: unknown[]; requests: RunResult[]; requestKeys: unknown[] } {
  const { adam } = runPipeline(seed, plannedN === undefined ? undefined : { plannedN });
  const p = prepare(adam);
  return {
    results: CHAIN_GROUPS.map((g) => evaluate(p, g)),
    keys: CHAIN_GROUPS.map((g) => canonicalize(g)),
    requests: CHAIN_REQUESTS.map((r) => runRequest(p, r)),
    requestKeys: CHAIN_REQUESTS.map((r) => canonicalizeRequest(r)),
  };
}
