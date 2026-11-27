import { describe, expect, it } from 'vitest';
import {
  canonicalize,
  evaluate,
  LIMITS,
  prepare,
  validate,
  type EvaluateResult,
  type Population,
  type QueryError,
  type Registry,
} from '../../src/engine/index.ts';
import type { Row } from '../../src/pipeline/adam/types.ts';
import { engineFixture, id } from '../lib/engine-fixture.ts';

/**
 * The query engine on the hand-written fixture of engine-fixture.ts (10 subjects). Every
 * expected subject list below is worked out by hand from the table in that file, never by
 * another implementation. Test names are the cells of the coverage table
 * (kind x operator x hit / miss / missing / boundary).
 */
const P = prepare(engineFixture());
type Where = unknown;
const group = (where: Where, population: Population = 'SCREENED') => ({ v: 1, population, where });
const ok = (r: EvaluateResult) => {
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r;
};
const run = (where: Where, population: Population = 'SCREENED') =>
  ok(evaluate(P, group(where, population)));
const T = (...ns: number[]) => ns.map(id);
const L = (field: string, op: string, value?: unknown) =>
  value === undefined ? { field, op } : { field, op, value };

const RAS = 'ADSL.RASSTAT';
const WT = L(RAS, 'in', ['WILD-TYPE']);
const DIARRHOEA = L('ADAE.AEDECOD', 'in', ['Diarrhoea']);
const GRADE3 = L('ADAE.ATOXGRN', 'between', { min: 3 });

/** [cell name, condition, population, expected subjects]. */
const CASES: [string, Where, Population, string[]][] = [
  // category (RASSTAT: WILD-TYPE T01 T03 T06 T07 T10; MUTANT T02 T05 T09; missing T04 T08)
  ['category x in x hit and miss', WT, 'SCREENED', T(1, 3, 6, 7, 10)],
  [
    'category x in x missing never matches',
    L(RAS, 'in', ['WILD-TYPE', 'MUTANT']),
    'SCREENED',
    T(1, 2, 3, 5, 6, 7, 9, 10),
  ],
  [
    'category x in x boundary: a repeated value',
    L(RAS, 'in', ['MUTANT', 'MUTANT']),
    'SCREENED',
    T(2, 5, 9),
  ],
  ['category x notIn x hit and miss', L(RAS, 'notIn', ['WILD-TYPE']), 'SCREENED', T(2, 5, 9)],
  [
    'category x notIn x missing: not a match (a comparison)',
    L(RAS, 'notIn', ['MUTANT']),
    'SCREENED',
    T(1, 3, 6, 7, 10),
  ],
  [
    'category x not(in) x missing: a match (the complement)',
    { not: L(RAS, 'in', ['MUTANT']) },
    'SCREENED',
    T(1, 3, 4, 6, 7, 8, 10),
  ],
  [
    'category x notIn x boundary: every value',
    L(RAS, 'notIn', ['WILD-TYPE', 'MUTANT']),
    'SCREENED',
    [],
  ],
  ['category x isMissing', L(RAS, 'isMissing'), 'SCREENED', T(4, 8)],
  ['category x notMissing', L(RAS, 'notMissing'), 'SCREENED', T(1, 2, 3, 5, 6, 7, 9, 10)],
  [
    'category (open) x in: any id, unknown ids match nobody',
    L('ADSL.USUBJID', 'in', ['T03', 'T99', 'x']),
    'SCREENED',
    T(3),
  ],
  [
    'category (open) x notIn',
    L('ADSL.USUBJID', 'notIn', ['T01', 'T10']),
    'SCREENED',
    T(2, 3, 4, 5, 6, 7, 8, 9),
  ],
  ['category x in: SITEID (open)', L('ADSL.SITEID', 'in', ['101']), 'SCREENED', T(1, 2, 3, 4, 5)],
  // ordinal (ECOGBL numbers 0 / 1, missing T07 T08; STAGEDX I..IV, missing T06 T07 T08)
  [
    'ordinal x in x hit and miss (numeric codes)',
    L('ADSL.ECOGBL', 'in', [1]),
    'SCREENED',
    T(2, 3, 5, 10),
  ],
  [
    'ordinal x in x missing',
    L('ADSL.ECOGBL', 'in', [0, 1]),
    'SCREENED',
    T(1, 2, 3, 4, 5, 6, 9, 10),
  ],
  [
    'ordinal x in x boundary: first and last value',
    L('ADSL.STAGEDX', 'in', ['IV', 'I']),
    'SCREENED',
    T(1, 4, 5, 9),
  ],
  [
    'ordinal x between x hit and miss',
    L('ADSL.STAGEDX', 'between', { min: 'II', max: 'III' }),
    'SCREENED',
    T(2, 3, 10),
  ],
  [
    'ordinal x between x boundary: min = max',
    L('ADSL.STAGEDX', 'between', { min: 'III', max: 'III' }),
    'SCREENED',
    T(2, 10),
  ],
  [
    'ordinal x between x boundary: min only (>=)',
    L('ADSL.STAGEDX', 'between', { min: 'IV' }),
    'SCREENED',
    T(1, 5, 9),
  ],
  [
    'ordinal x between x boundary: max only (<=)',
    L('ADSL.STAGEDX', 'between', { max: 'I' }),
    'SCREENED',
    T(4),
  ],
  [
    'ordinal x between x missing: the whole scale still excludes it',
    L('ADSL.STAGEDX', 'between', { min: 'I', max: 'IV' }),
    'SCREENED',
    T(1, 2, 3, 4, 5, 9, 10),
  ],
  [
    'ordinal x between x numeric codes by list order',
    L('ADSL.ECOGBL', 'between', { max: 0 }),
    'SCREENED',
    T(1, 4, 6, 9),
  ],
  ['ordinal x isMissing', L('ADSL.STAGEDX', 'isMissing'), 'SCREENED', T(6, 7, 8)],
  ['ordinal x notMissing', L('ADSL.STAGEDX', 'notMissing'), 'SCREENED', T(1, 2, 3, 4, 5, 9, 10)],
  // flag, "no" = N (LIVMETFL: Y T01 T03 T06 T09; N T02 T04 T05 T10; missing T07 T08)
  ['flag (no = N) x is Y', L('ADSL.LIVMETFL', 'is', 'Y'), 'SCREENED', T(1, 3, 6, 9)],
  [
    'flag (no = N) x is N x missing is not N',
    L('ADSL.LIVMETFL', 'is', 'N'),
    'SCREENED',
    T(2, 4, 5, 10),
  ],
  ['flag (no = N) x isMissing', L('ADSL.LIVMETFL', 'isMissing'), 'SCREENED', T(7, 8)],
  [
    'flag (no = N) x notMissing',
    L('ADSL.LIVMETFL', 'notMissing'),
    'SCREENED',
    T(1, 2, 3, 4, 5, 6, 9, 10),
  ],
  [
    'flag (no = N) x is N: RSEVALFL = N of an ITT subject',
    L('ADSL.RSEVALFL', 'is', 'N'),
    'SCREENED',
    T(3),
  ],
  // flag, "no" = null (DTHFL: Y T02 T04 T10)
  ['flag (no = null) x is Y', L('ADSL.DTHFL', 'is', 'Y'), 'SCREENED', T(2, 4, 10)],
  [
    'flag (no = null) x is N: null is the "no"',
    L('ADSL.DTHFL', 'is', 'N'),
    'SCREENED',
    T(1, 3, 5, 6, 7, 8, 9),
  ],
  // number (AGE 45 65 70 64 80 18 55 66 50 40; BSLD 50 80.5 - 30 120 10 - - 65 50)
  [
    'number x between x hit and miss',
    L('ADSL.AGE', 'between', { min: 60, max: 70 }),
    'SCREENED',
    T(2, 3, 4, 8),
  ],
  [
    'number x between x boundary: both ends closed',
    L('ADSL.AGE', 'between', { min: 64, max: 65 }),
    'SCREENED',
    T(2, 4),
  ],
  [
    'number x between x boundary: min only (>=)',
    L('ADSL.AGE', 'between', { min: 65 }),
    'SCREENED',
    T(2, 3, 5, 8),
  ],
  [
    'number x between x boundary: max only (<=)',
    L('ADSL.AGE', 'between', { max: 18 }),
    'SCREENED',
    T(6),
  ],
  [
    'number x between x boundary: a decimal, min = max',
    L('ADSL.BSLD', 'between', { min: 80.5, max: 80.5 }),
    'SCREENED',
    T(2),
  ],
  [
    'number x between x missing is not 0',
    L('ADSL.BSLD', 'between', { max: 1000 }),
    'SCREENED',
    T(1, 2, 4, 5, 6, 9, 10),
  ],
  [
    'number x lt x hit, miss and boundary (64 is not < 64)',
    L('ADSL.AGE', 'lt', 64),
    'SCREENED',
    T(1, 6, 7, 9, 10),
  ],
  [
    'number x gt x hit, miss and boundary (65 is not > 65)',
    L('ADSL.AGE', 'gt', 65),
    'SCREENED',
    T(3, 5, 8),
  ],
  [
    'number x lt x missing is not less than anything',
    L('ADSL.BSLD', 'lt', 50.5),
    'SCREENED',
    T(1, 4, 6, 10),
  ],
  ['number x gt x missing', L('ADSL.BSLD', 'gt', -1), 'SCREENED', T(1, 2, 4, 5, 6, 9, 10)],
  ['number x isMissing', L('ADSL.BSLD', 'isMissing'), 'SCREENED', T(3, 7, 8)],
  ['number x notMissing', L('ADSL.BSLD', 'notMissing'), 'SCREENED', T(1, 2, 4, 5, 6, 9, 10)],
  // date (RANDDT; T07 T08 missing)
  [
    'date x between x hit and miss',
    L('ADSL.RANDDT', 'between', { min: '2023-01-01', max: '2023-03-01' }),
    'SCREENED',
    T(1, 2, 6, 10),
  ],
  [
    'date x between x boundary: one day',
    L('ADSL.RANDDT', 'between', { min: '2023-01-01', max: '2023-01-01' }),
    'SCREENED',
    T(6),
  ],
  [
    'date x between x boundary: max only, the day before',
    L('ADSL.RANDDT', 'between', { max: '2022-12-31' }),
    'SCREENED',
    T(4),
  ],
  [
    'date x between x boundary: min only, a leap day',
    L('ADSL.RANDDT', 'between', { min: '2024-02-29' }),
    'SCREENED',
    T(5),
  ],
  [
    'date x between x boundary: a gap between two dates',
    L('ADSL.RANDDT', 'between', { min: '2023-01-02', max: '2023-01-09' }),
    'SCREENED',
    [],
  ],
  [
    'date x between x missing',
    L('ADSL.RANDDT', 'between', { min: '1900-01-01' }),
    'SCREENED',
    T(1, 2, 3, 4, 5, 6, 9, 10),
  ],
  ['date x isMissing', L('ADSL.RANDDT', 'isMissing'), 'SCREENED', T(7, 8)],
  ['date x notMissing', L('ADSL.RANDDT', 'notMissing'), 'SCREENED', T(1, 2, 3, 4, 5, 6, 9, 10)],
  // derived subject-level fields
  ['derived BOR x in', L('DERIVED.BOR', 'in', ['CR', 'PR']), 'SCREENED', T(1, 5, 9)],
  [
    'derived BOR x between x max only',
    L('DERIVED.BOR', 'between', { max: 'PR' }),
    'SCREENED',
    T(1, 5, 9),
  ],
  ['derived BOR x isMissing: no BOR record', L('DERIVED.BOR', 'isMissing'), 'SCREENED', T(3, 7, 8)],
  [
    'derived CBOR x in: differs from BOR for T01',
    L('DERIVED.CBOR', 'in', ['CR', 'PR']),
    'SCREENED',
    T(5, 9),
  ],
  [
    'derived AEWORST x between x min 3',
    L('DERIVED.AEWORST', 'between', { min: 3 }),
    'SCREENED',
    T(1, 2, 5, 9),
  ],
  [
    'derived AEWORST x in: a non-TEAE grade 5 does not count',
    L('DERIVED.AEWORST', 'in', [1]),
    'SCREENED',
    T(3),
  ],
  [
    'derived AEWORST x in: an AE without grade is skipped',
    L('DERIVED.AEWORST', 'in', [2]),
    'SCREENED',
    T(10),
  ],
  [
    'derived AEWORST x isMissing: no TEAE is missing, not 0',
    L('DERIVED.AEWORST', 'isMissing'),
    'SCREENED',
    T(4, 6, 7, 8),
  ],
  ['derived PFSEVFL x is Y', L('DERIVED.PFSEVFL', 'is', 'Y'), 'SCREENED', T(2, 3, 4, 9, 10)],
  ['derived PFSEVFL x is N', L('DERIVED.PFSEVFL', 'is', 'N'), 'SCREENED', T(1, 5, 6)],
  ['derived PFSEVFL x isMissing', L('DERIVED.PFSEVFL', 'isMissing'), 'SCREENED', T(7, 8)],
  ['derived OSEVFL x is Y', L('DERIVED.OSEVFL', 'is', 'Y'), 'SCREENED', T(2, 4, 10)],
  // exists: the same record satisfies the whole where
  [
    'exists: grade >= 3 diarrhoea (one record)',
    { exists: 'ADAE', where: { and: [DIARRHOEA, GRADE3] } },
    'SCREENED',
    T(2, 9),
  ],
  [
    'exists: a grade >= 3 AE, and a diarrhoea (two records may differ)',
    {
      and: [
        { exists: 'ADAE', where: GRADE3 },
        { exists: 'ADAE', where: DIARRHOEA },
      ],
    },
    'SCREENED',
    T(1, 2, 3, 5, 9),
  ],
  ['exists x atLeast 2', { exists: 'ADAE', where: DIARRHOEA, atLeast: 2 }, 'SCREENED', T(2)],
  [
    'exists x atLeast 3: nobody has three',
    { exists: 'ADAE', where: DIARRHOEA, atLeast: 3 },
    'SCREENED',
    [],
  ],
  [
    'exists x atLeast 1 written out',
    { exists: 'ADAE', where: DIARRHOEA, atLeast: 1 },
    'SCREENED',
    T(1, 2, 3, 5, 9),
  ],
  [
    'exists x or inside',
    { exists: 'ADAE', where: { or: [DIARRHOEA, L('ADAE.AEDECOD', 'in', ['Anaemia'])] } },
    'SCREENED',
    T(1, 2, 3, 5, 9, 10),
  ],
  [
    'exists x not inside: some record that is not a diarrhoea',
    { exists: 'ADAE', where: { not: DIARRHOEA } },
    'SCREENED',
    T(1, 2, 3, 5, 10),
  ],
  [
    'not(exists): no diarrhoea at all',
    { not: { exists: 'ADAE', where: DIARRHOEA } },
    'SCREENED',
    T(4, 6, 7, 8, 10),
  ],
  [
    'not(exists(not)): every AE is a diarrhoea (or no AE)',
    { not: { exists: 'ADAE', where: { not: DIARRHOEA } } },
    'SCREENED',
    T(4, 6, 7, 8, 9),
  ],
  [
    'exists x isMissing inside',
    { exists: 'ADAE', where: L('ADAE.ATOXGRN', 'isMissing') },
    'SCREENED',
    T(10),
  ],
  [
    'exists x flag (no = null) is N inside',
    { exists: 'ADAE', where: L('ADAE.TRTEMFL', 'is', 'N') },
    'SCREENED',
    T(3),
  ],
  [
    'exists: a record of a subject not in ADSL counts for nobody',
    { exists: 'ADAE', where: L('ADAE.ATOXGRN', 'in', [5]) },
    'SCREENED',
    T(3),
  ],
  [
    'exists ADRS: an OVR of CR or PR',
    {
      exists: 'ADRS',
      where: { and: [L('ADRS.PARAMCD', 'in', ['OVR']), L('ADRS.AVALC', 'between', { max: 'PR' })] },
    },
    'SCREENED',
    T(1),
  ],
  [
    'exists ADTR: PCHG <= -30 (boundary included)',
    { exists: 'ADTR', where: L('ADTR.PCHG', 'between', { max: -30 }) },
    'SCREENED',
    T(1, 5),
  ],
  [
    'exists ADTTE: OS longer than 205 days',
    {
      exists: 'ADTTE',
      where: { and: [L('ADTTE.PARAMCD', 'in', ['OS']), L('ADTTE.AVAL', 'gt', 205)] },
    },
    'SCREENED',
    T(6, 9, 10),
  ],
  // nesting and logic
  [
    'three levels: and(or(and))',
    {
      and: [
        L('ADSL.LIVMETFL', 'is', 'N'),
        {
          or: [
            { and: [L('ADSL.SEX', 'in', ['F']), L('ADSL.AGE', 'lt', 50)] },
            L('ADSL.DTHFL', 'is', 'Y'),
          ],
        },
      ],
    },
    'SCREENED',
    T(2, 4, 10),
  ],
  ['empty and = the whole population', { and: [] }, 'SCREENED', T(1, 2, 3, 4, 5, 6, 7, 8, 9, 10)],
  ['empty or = nobody', { or: [] }, 'SCREENED', []],
  ['not(empty or) = the population', { not: { or: [] } }, 'ITT', T(1, 2, 3, 4, 5, 6, 9, 10)],
  ['not(empty and) = nobody', { not: { and: [] } }, 'ITT', []],
  // populations: the result is population ∩ condition
  ['population SCREENED', WT, 'SCREENED', T(1, 3, 6, 7, 10)],
  ['population ITT', WT, 'ITT', T(1, 3, 6, 10)],
  ['population SAF: the never-dosed T04 is out', L('ADSL.ECOGBL', 'in', [0]), 'SAF', T(1, 6, 9)],
  ['population RSEVAL: T03 (RSEVALFL = N) is out', WT, 'RSEVAL', T(1, 6, 10)],
  ['population ITT: not() stays inside the population', { not: WT }, 'ITT', T(2, 4, 5, 9)],
  [
    'population ITT: not(exists) stays inside the population',
    { not: { exists: 'ADAE', where: DIARRHOEA } },
    'ITT',
    T(4, 6, 10),
  ],
];

describe('query engine on the hand-written fixture: kind x operator x hit / miss / missing / boundary', () => {
  for (const [name, where, pop, expected] of CASES)
    it(name, () => {
      const r = run(where, pop);
      expect(r.subjects).toEqual(expected);
      expect(r.count).toBe(expected.length);
    });

  it('flag (no = null) x isMissing / notMissing is a validation error (null is the "no")', () => {
    for (const op of ['isMissing', 'notMissing'])
      expect(validate(group(L('ADSL.DTHFL', op)))).toEqual([
        expect.objectContaining({ code: 'OP_KIND', path: 'where.op' }),
      ]);
  });

  it('same record vs any record: the two diarrhoea conditions differ', () => {
    const same = run({ exists: 'ADAE', where: { and: [DIARRHOEA, GRADE3] } }, 'SAF');
    const apart = run(
      {
        and: [
          { exists: 'ADAE', where: GRADE3 },
          { exists: 'ADAE', where: DIARRHOEA },
        ],
      },
      'SAF',
    );
    expect([same.count, apart.count]).toEqual([2, 5]);
  });

  it('SCREENED minus ITT of a not() condition = the screen failures who satisfy it', () => {
    const cond = { not: WT };
    const all = run(cond, 'SCREENED').subjects;
    const itt = new Set(run(cond, 'ITT').subjects);
    expect(all.filter((s) => !itt.has(s))).toEqual(T(8)); // T07 is wild-type, T08 missing
  });

  it('base is the population size; subjects come in ADSL row order', () => {
    expect(
      ['SCREENED', 'ITT', 'SAF', 'RSEVAL'].map((p) => run({ and: [] }, p as Population).base),
    ).toEqual([10, 8, 7, 7]);
    const r = run(L('ADSL.USUBJID', 'in', ['T09', 'T01', 'T05']));
    expect(r.subjects).toEqual(T(1, 5, 9));
  });
});

describe('per-node counts: each node alone ∩ population, in document order', () => {
  const tree = {
    and: [
      L('ADSL.LIVMETFL', 'is', 'N'),
      {
        or: [
          { and: [L('ADSL.SEX', 'in', ['F']), L('ADSL.AGE', 'lt', 50)] },
          L('ADSL.DTHFL', 'is', 'Y'),
        ],
      },
    ],
  };
  it('three levels, SCREENED', () => {
    expect(run(tree).nodes).toEqual([
      { path: 'where', subjects: 3 },
      { path: 'where.and[0]', subjects: 4 },
      { path: 'where.and[1]', subjects: 4 },
      { path: 'where.and[1].or[0]', subjects: 2 },
      { path: 'where.and[1].or[0].and[0]', subjects: 5 },
      { path: 'where.and[1].or[0].and[1]', subjects: 3 },
      { path: 'where.and[1].or[1]', subjects: 3 },
    ]);
  });
  it('the same tree in ITT: not cumulative, each node ∩ ITT', () => {
    expect(run(tree, 'ITT').nodes.map((n) => n.subjects)).toEqual([3, 4, 4, 2, 4, 3, 3]);
  });
  it('exists: subjects and records; inner nodes count records of population subjects', () => {
    const where = { exists: 'ADAE', where: { and: [DIARRHOEA, GRADE3] } };
    expect(run(where).nodes).toEqual([
      { path: 'where', subjects: 2, records: 3 },
      { path: 'where.where', subjects: 2, records: 3 },
      { path: 'where.where.and[0]', subjects: 5, records: 6 },
      { path: 'where.where.and[1]', subjects: 5, records: 6 },
    ]);
    expect(run(where, 'RSEVAL').nodes).toEqual([
      { path: 'where', subjects: 2, records: 3 },
      { path: 'where.where', subjects: 2, records: 3 },
      { path: 'where.where.and[0]', subjects: 4, records: 5 },
      { path: 'where.where.and[1]', subjects: 4, records: 5 },
    ]);
  });
  it('exists alone under RSEVAL: the subjects and records outside the population drop out', () => {
    expect(run({ exists: 'ADAE', where: DIARRHOEA }).nodes[0]).toEqual({
      path: 'where',
      subjects: 5,
      records: 6,
    });
    expect(run({ exists: 'ADAE', where: DIARRHOEA }, 'RSEVAL').nodes).toEqual([
      { path: 'where', subjects: 4, records: 5 },
      { path: 'where.where', subjects: 4, records: 5 },
    ]);
  });
  it('exists x atLeast: records are those of the subjects that pass', () => {
    expect(run({ exists: 'ADAE', where: DIARRHOEA, atLeast: 2 }).nodes).toEqual([
      { path: 'where', subjects: 1, records: 2 },
      { path: 'where.where', subjects: 5, records: 6 },
    ]);
  });
  it('not inside exists counts records too', () => {
    expect(run({ exists: 'ADAE', where: { not: DIARRHOEA } }).nodes).toEqual([
      { path: 'where', subjects: 5, records: 6 },
      { path: 'where.where', subjects: 5, records: 6 },
      { path: 'where.where.not', subjects: 5, records: 6 },
    ]);
  });
});

/** [error code, group, expected { code, path } list]. */
const bad = (where: Where) => group(where);
const ERRORS: [string, unknown, { code: string; path: string }[]][] = [
  [
    'VERSION: v 2',
    { v: 2, population: 'ITT', where: { and: [] } },
    [{ code: 'VERSION', path: 'v' }],
  ],
  ['VERSION: no v', { population: 'ITT', where: { and: [] } }, [{ code: 'VERSION', path: 'v' }]],
  [
    'VERSION: "1" is not 1',
    { v: '1', population: 'ITT', where: { and: [] } },
    [{ code: 'VERSION', path: 'v' }],
  ],
  [
    'POPULATION: unknown',
    { v: 1, population: 'ALL', where: { and: [] } },
    [{ code: 'POPULATION', path: 'population' }],
  ],
  [
    'POPULATION: a prototype name',
    { v: 1, population: 'toString', where: { and: [] } },
    [{ code: 'POPULATION', path: 'population' }],
  ],
  [
    'MISSING_KEY: no population',
    { v: 1, where: { and: [] } },
    [{ code: 'MISSING_KEY', path: 'population' }],
  ],
  ['MISSING_KEY: no where', { v: 1, population: 'ITT' }, [{ code: 'MISSING_KEY', path: 'where' }]],
  ['MISSING_KEY: no op', bad({ field: 'ADSL.SEX' }), [{ code: 'MISSING_KEY', path: 'where.op' }]],
  [
    'MISSING_KEY: no value',
    bad({ field: 'ADSL.SEX', op: 'in' }),
    [{ code: 'MISSING_KEY', path: 'where.value' }],
  ],
  [
    'MISSING_KEY: exists without where',
    bad({ exists: 'ADAE' }),
    [{ code: 'MISSING_KEY', path: 'where.where' }],
  ],
  [
    'UNKNOWN_KEY: on the group',
    { v: 1, population: 'ITT', where: { and: [] }, name: 'x' },
    [{ code: 'UNKNOWN_KEY', path: 'name' }],
  ],
  [
    'UNKNOWN_KEY: on a leaf',
    bad({ field: 'ADSL.SEX', op: 'in', value: ['F'], values: ['M'] }),
    [{ code: 'UNKNOWN_KEY', path: 'where.values' }],
  ],
  ['UNKNOWN_KEY: on and', bad({ and: [], x: 1 }), [{ code: 'UNKNOWN_KEY', path: 'where.x' }]],
  [
    'UNKNOWN_KEY: on not',
    bad({ not: WT, label: 'x' }),
    [{ code: 'UNKNOWN_KEY', path: 'where.label' }],
  ],
  [
    'UNKNOWN_KEY: on exists',
    bad({ exists: 'ADAE', where: DIARRHOEA, atleast: 2 }),
    [{ code: 'UNKNOWN_KEY', path: 'where.atleast' }],
  ],
  [
    'UNKNOWN_KEY: in between',
    bad(L('ADSL.AGE', 'between', { min: 1, mx: 2 })),
    [{ code: 'UNKNOWN_KEY', path: 'where.value.mx' }],
  ],
  [
    'UNKNOWN_KEY: a value for isMissing',
    bad({ field: 'ADSL.SEX', op: 'isMissing', value: null }),
    [{ code: 'UNKNOWN_KEY', path: 'where.value' }],
  ],
  ['NODE_SHAPE: group is not an object', null, [{ code: 'NODE_SHAPE', path: '' }]],
  ['NODE_SHAPE: group is an array', [], [{ code: 'NODE_SHAPE', path: '' }]],
  ['NODE_SHAPE: where is a number', bad(5), [{ code: 'NODE_SHAPE', path: 'where' }]],
  ['NODE_SHAPE: an empty object', bad({}), [{ code: 'NODE_SHAPE', path: 'where' }]],
  ['NODE_SHAPE: two node keys', bad({ and: [], or: [] }), [{ code: 'NODE_SHAPE', path: 'where' }]],
  [
    'NODE_SHAPE: and is not a list',
    bad({ and: { x: 1 } }),
    [{ code: 'NODE_SHAPE', path: 'where.and' }],
  ],
  [
    'NODE_SHAPE: a null child',
    bad({ or: [WT, null] }),
    [{ code: 'NODE_SHAPE', path: 'where.or[1]' }],
  ],
  ['NODE_SHAPE: a list as a node', bad({ not: [WT] }), [{ code: 'NODE_SHAPE', path: 'where.not' }]],
  [
    'UNKNOWN_FIELD',
    bad(L('ADSL.NOPE', 'in', ['x'])),
    [{ code: 'UNKNOWN_FIELD', path: 'where.field' }],
  ],
  [
    'UNKNOWN_FIELD: constructor',
    bad(L(['constr', 'uctor'].join(''), 'in', ['x'])),
    [{ code: 'UNKNOWN_FIELD', path: 'where.field' }],
  ],
  [
    'UNKNOWN_FIELD: __proto__',
    bad(L('__proto__', 'in', ['x'])),
    [{ code: 'UNKNOWN_FIELD', path: 'where.field' }],
  ],
  [
    'UNKNOWN_FIELD: a not registered variable',
    bad(L('ADSL.STUDYID', 'in', ['x'])),
    [{ code: 'UNKNOWN_FIELD', path: 'where.field' }],
  ],
  [
    'VALUE_TYPE: field is not a string',
    bad({ field: 5, op: 'in', value: [1] }),
    [{ code: 'VALUE_TYPE', path: 'where.field' }],
  ],
  ['UNKNOWN_OP: eq', bad(L('ADSL.AGE', 'eq', 5)), [{ code: 'UNKNOWN_OP', path: 'where.op' }]],
  [
    'UNKNOWN_OP: ge (a one-ended between instead)',
    bad(L('ADSL.AGE', 'ge', 5)),
    [{ code: 'UNKNOWN_OP', path: 'where.op' }],
  ],
  [
    'UNKNOWN_OP: not a string',
    bad(L('ADSL.AGE', 7 as unknown as string, 5)),
    [{ code: 'UNKNOWN_OP', path: 'where.op' }],
  ],
  [
    'OP_KIND: between on a category',
    bad(L('ADSL.SEX', 'between', { min: 'F' })),
    [{ code: 'OP_KIND', path: 'where.op' }],
  ],
  [
    'OP_KIND: notIn on an ordinal',
    bad(L('ADSL.STAGEDX', 'notIn', ['I'])),
    [{ code: 'OP_KIND', path: 'where.op' }],
  ],
  [
    'OP_KIND: is on a number',
    bad(L('ADSL.AGE', 'is', 'Y')),
    [{ code: 'OP_KIND', path: 'where.op' }],
  ],
  [
    'OP_KIND: lt on a date',
    bad(L('ADSL.RANDDT', 'lt', 19000)),
    [{ code: 'OP_KIND', path: 'where.op' }],
  ],
  [
    'OP_KIND: in on a flag',
    bad(L('ADSL.ITTFL', 'in', ['Y'])),
    [{ code: 'OP_KIND', path: 'where.op' }],
  ],
  [
    'OP_KIND: isMissing on a flag whose no is null',
    bad(L('ADSL.DTHFL', 'isMissing')),
    [{ code: 'OP_KIND', path: 'where.op' }],
  ],
  [
    'VALUE_TYPE: in takes a list',
    bad(L('ADSL.SEX', 'in', 'F')),
    [{ code: 'VALUE_TYPE', path: 'where.value' }],
  ],
  [
    'VALUE_TYPE: a number for a character field',
    bad(L('ADSL.SEX', 'in', [1])),
    [{ code: 'VALUE_TYPE', path: 'where.value[0]' }],
  ],
  [
    'VALUE_TYPE: "1" for a numeric ordinal',
    bad(L('ADSL.ECOGBL', 'in', ['1'])),
    [{ code: 'VALUE_TYPE', path: 'where.value[0]' }],
  ],
  [
    'VALUE_TYPE: 1 for a character ordinal',
    bad(L('ADSL.STRAT3R', 'in', [1])),
    [{ code: 'VALUE_TYPE', path: 'where.value[0]' }],
  ],
  [
    'VALUE_TYPE: null in a list (use isMissing)',
    bad(L('ADSL.SEX', 'in', ['F', null])),
    [{ code: 'VALUE_TYPE', path: 'where.value[1]' }],
  ],
  [
    'VALUE_TYPE: a string bound for a number',
    bad(L('ADSL.AGE', 'between', { min: '60' })),
    [{ code: 'VALUE_TYPE', path: 'where.value.min' }],
  ],
  ['VALUE_TYPE: NaN', bad(L('ADSL.AGE', 'lt', NaN)), [{ code: 'VALUE_TYPE', path: 'where.value' }]],
  [
    'VALUE_TYPE: Infinity',
    bad(L('ADSL.AGE', 'between', { max: Infinity })),
    [{ code: 'VALUE_TYPE', path: 'where.value.max' }],
  ],
  [
    'VALUE_TYPE: a day number for a date',
    bad(L('ADSL.RANDDT', 'between', { min: 19000 })),
    [{ code: 'VALUE_TYPE', path: 'where.value.min' }],
  ],
  [
    'VALUE_TYPE: between takes an object',
    bad(L('ADSL.AGE', 'between', [1, 2])),
    [{ code: 'VALUE_TYPE', path: 'where.value' }],
  ],
  [
    'VALUE_TYPE: is takes a string',
    bad(L('ADSL.ITTFL', 'is', true)),
    [{ code: 'VALUE_TYPE', path: 'where.value' }],
  ],
  [
    'VALUE_NOT_ALLOWED: not in the list',
    bad(L('ADSL.SEX', 'in', ['F', 'X'])),
    [{ code: 'VALUE_NOT_ALLOWED', path: 'where.value[1]' }],
  ],
  [
    'VALUE_NOT_ALLOWED: an ordinal bound',
    bad(L('ADSL.STAGEDX', 'between', { min: 'V' })),
    [{ code: 'VALUE_NOT_ALLOWED', path: 'where.value.min' }],
  ],
  [
    'VALUE_NOT_ALLOWED: is y',
    bad(L('ADSL.ITTFL', 'is', 'y')),
    [{ code: 'VALUE_NOT_ALLOWED', path: 'where.value' }],
  ],
  ['EMPTY: in []', bad(L('ADSL.SEX', 'in', [])), [{ code: 'EMPTY', path: 'where.value' }]],
  [
    'EMPTY: between {}',
    bad(L('ADSL.AGE', 'between', {})),
    [{ code: 'EMPTY', path: 'where.value' }],
  ],
  [
    'DATE_INVALID: not in the calendar',
    bad(L('ADSL.RANDDT', 'between', { min: '2023-02-29' })),
    [{ code: 'DATE_INVALID', path: 'where.value.min' }],
  ],
  [
    'DATE_INVALID: not zero-padded',
    bad(L('ADSL.RANDDT', 'between', { max: '2023-1-1' })),
    [{ code: 'DATE_INVALID', path: 'where.value.max' }],
  ],
  [
    'DATE_INVALID: a date-time',
    bad(L('ADSL.RANDDT', 'between', { min: '2023-01-01T00:00Z' })),
    [{ code: 'DATE_INVALID', path: 'where.value.min' }],
  ],
  [
    'RANGE_REVERSED: number',
    bad(L('ADSL.AGE', 'between', { min: 70, max: 60 })),
    [{ code: 'RANGE_REVERSED', path: 'where.value' }],
  ],
  [
    'RANGE_REVERSED: ordinal',
    bad(L('ADSL.STAGEDX', 'between', { min: 'IV', max: 'I' })),
    [{ code: 'RANGE_REVERSED', path: 'where.value' }],
  ],
  [
    'RANGE_REVERSED: date',
    bad(L('ADSL.RANDDT', 'between', { min: '2023-01-02', max: '2023-01-01' })),
    [{ code: 'RANGE_REVERSED', path: 'where.value' }],
  ],
  [
    'EXISTS_DATASET: the subject dataset',
    bad({ exists: 'ADSL', where: WT }),
    [{ code: 'EXISTS_DATASET', path: 'where.exists' }],
  ],
  [
    'EXISTS_DATASET: unknown',
    bad({ exists: 'ADXX', where: DIARRHOEA }),
    [{ code: 'EXISTS_DATASET', path: 'where.exists' }],
  ],
  [
    'EXISTS_DATASET: not a string',
    bad({ exists: 5, where: DIARRHOEA }),
    [{ code: 'EXISTS_DATASET', path: 'where.exists' }],
  ],
  [
    'EXISTS_NESTED',
    bad({ exists: 'ADAE', where: { exists: 'ADAE', where: DIARRHOEA } }),
    [{ code: 'EXISTS_NESTED', path: 'where.where' }],
  ],
  [
    'FIELD_DATASET: an ADSL field inside exists',
    bad({ exists: 'ADAE', where: { and: [DIARRHOEA, WT] } }),
    [{ code: 'FIELD_DATASET', path: 'where.where.and[1].field' }],
  ],
  [
    'FIELD_DATASET: another dataset inside exists',
    bad({ exists: 'ADAE', where: L('ADRS.AVALC', 'in', ['CR']) }),
    [{ code: 'FIELD_DATASET', path: 'where.where.field' }],
  ],
  [
    'FIELD_DATASET: a derived field inside exists',
    bad({ exists: 'ADRS', where: L('DERIVED.BOR', 'in', ['CR']) }),
    [{ code: 'FIELD_DATASET', path: 'where.where.field' }],
  ],
  [
    'RECORD_FIELD: a record-level field outside exists',
    bad({ not: DIARRHOEA }),
    [{ code: 'RECORD_FIELD', path: 'where.not.field' }],
  ],
  [
    'AT_LEAST: 0',
    bad({ exists: 'ADAE', where: DIARRHOEA, atLeast: 0 }),
    [{ code: 'AT_LEAST', path: 'where.atLeast' }],
  ],
  [
    'AT_LEAST: 1.5',
    bad({ exists: 'ADAE', where: DIARRHOEA, atLeast: 1.5 }),
    [{ code: 'AT_LEAST', path: 'where.atLeast' }],
  ],
  [
    'AT_LEAST: "2"',
    bad({ exists: 'ADAE', where: DIARRHOEA, atLeast: '2' }),
    [{ code: 'AT_LEAST', path: 'where.atLeast' }],
  ],
  [
    'AT_LEAST: above the limit',
    bad({ exists: 'ADAE', where: DIARRHOEA, atLeast: LIMITS.atLeast + 1 }),
    [{ code: 'AT_LEAST', path: 'where.atLeast' }],
  ],
  [
    'several errors at once, each at its node',
    bad({
      and: [
        L('ADSL.AGE', 'between', { min: 70, max: 60 }),
        L('ADSL.ECOGBL', 'in', ['1']),
        DIARRHOEA,
      ],
    }),
    [
      { code: 'RANGE_REVERSED', path: 'where.and[0].value' },
      { code: 'VALUE_TYPE', path: 'where.and[1].value[0]' },
      { code: 'RECORD_FIELD', path: 'where.and[2].field' },
    ],
  ],
];

const nest = (n: number): unknown => (n === 0 ? WT : { not: nest(n - 1) });

describe('validate: every error code, with the path of the node', () => {
  const codes = (errors: QueryError[]) => errors.map(({ code, path }) => ({ code, path }));
  for (const [name, input, expected] of ERRORS)
    it(name, () => {
      expect(codes(validate(input))).toEqual(expected);
      const r = evaluate(P, input);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(codes(r.errors)).toEqual(expected);
      for (const e of validate(input)) expect(e.message).toMatch(/^[\x20-\x7e]+$/); // English, ASCII
    });

  it('TOO_DEEP: nesting stops at the limit; the limit itself is fine', () => {
    expect(validate(group(nest(LIMITS.depth - 1)))).toEqual([]);
    expect(codes(validate(group(nest(LIMITS.depth))))).toEqual([
      { code: 'TOO_DEEP', path: `where${'.not'.repeat(LIMITS.depth)}` },
    ]);
  });

  it('TOO_DEEP: a cyclic object ends at the depth limit, not in a loop', () => {
    const a: { and: unknown[] } = { and: [] };
    a.and.push(a);
    expect(validate(group(a)).map((e) => e.code)).toEqual(['TOO_DEEP']);
  });

  it('TOO_LARGE: too many conditions, a long list, a huge sparse array', () => {
    const many = { or: Array.from({ length: LIMITS.nodes }, () => WT) };
    expect(codes(validate(group(many)))).toEqual([
      { code: 'TOO_LARGE', path: `where.or[${LIMITS.nodes - 1}]` },
    ]);
    expect(validate(group({ or: Array.from({ length: LIMITS.nodes - 1 }, () => WT) }))).toEqual([]);
    const long = L(
      'ADSL.USUBJID',
      'in',
      Array.from({ length: LIMITS.list + 1 }, (_, i) => `x${i}`),
    );
    expect(codes(validate(group(long)))).toEqual([{ code: 'TOO_LARGE', path: 'where.value' }]);
    const sparse = new Array(1e9);
    expect(codes(validate(group(L('ADSL.SEX', 'in', sparse))))).toEqual([
      { code: 'TOO_LARGE', path: 'where.value' },
    ]);
    expect(codes(validate(group({ and: sparse })))).toEqual([
      { code: 'TOO_LARGE', path: 'where.and' },
    ]);
  });

  it('UNREADABLE: a property that throws on access, a Proxy that throws', () => {
    const getter = Object.defineProperty({ v: 1, population: 'ITT' }, 'where', {
      enumerable: true,
      get() {
        throw new Error('boom');
      },
    });
    expect(codes(validate(getter))).toEqual([{ code: 'UNREADABLE', path: '' }]);
    const proxy = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error('boom');
        },
        getOwnPropertyDescriptor() {
          throw new Error('boom');
        },
      },
    );
    expect(codes(validate(group(proxy)))).toEqual([{ code: 'UNREADABLE', path: '' }]);
    expect(evaluate(P, getter).ok).toBe(false);
  });

  it(`errors stop at ${LIMITS.errors}`, () => {
    const g = group({ or: Array.from({ length: 200 }, () => L('ADSL.SEX', 'in', ['X'])) });
    expect(validate(g)).toHaveLength(LIMITS.errors);
  });

  it('the limits themselves are accepted: a list of exactly 1000, atLeast of exactly 10000', () => {
    const list = L(
      'ADSL.USUBJID',
      'in',
      Array.from({ length: LIMITS.list }, (_, i) => `x${i}`),
    );
    expect(validate(group(list))).toEqual([]);
    expect(validate(group({ exists: 'ADAE', where: DIARRHOEA, atLeast: LIMITS.atLeast }))).toEqual(
      [],
    );
    expect(run({ exists: 'ADAE', where: DIARRHOEA, atLeast: LIMITS.atLeast }).count).toBe(0);
  });

  it('a valid group has no errors', () => {
    expect(
      validate(group({ exists: 'ADAE', where: { and: [DIARRHOEA, GRADE3] }, atLeast: 2 })),
    ).toEqual([]);
  });
});

describe('canonicalize', () => {
  const key = (g: unknown) => {
    const c = canonicalize(g);
    if (!c.ok) throw new Error(JSON.stringify(c.errors));
    return c.key;
  };
  it('key order, list order and duplicates do not matter', () => {
    const a = key({
      where: { op: 'in', value: ['MUTANT', 'WILD-TYPE', 'MUTANT'], field: RAS },
      population: 'ITT',
      v: 1,
    });
    const b = key(group(L(RAS, 'in', ['WILD-TYPE', 'MUTANT']), 'ITT'));
    expect(a).toBe(b);
    expect(a).toBe(
      '{"population":"ITT","v":1,"where":{"field":"ADSL.RASSTAT","op":"in","value":["WILD-TYPE","MUTANT"]}}',
    );
  });
  it('lists sort by the registry order; open lists by code unit', () => {
    expect(key(group(L('ADSL.STAGEDX', 'in', ['IV', 'I', 'III'])))).toContain('["I","III","IV"]');
    expect(key(group(L('ADSL.USUBJID', 'in', ['b', 'a', 'B'])))).toContain('["B","a","b"]');
  });
  it('atLeast 1 and no atLeast are the same; atLeast 2 is not', () => {
    const base = { exists: 'ADAE', where: DIARRHOEA };
    expect(key(group({ ...base, atLeast: 1 }))).toBe(key(group(base)));
    expect(key(group({ ...base, atLeast: 2 }))).not.toBe(key(group(base)));
  });
  it('-0 is 0; between keys in any order', () => {
    expect(key(group(L('ADSL.AGE', 'between', { max: -0, min: -5 })))).toBe(
      key(group(L('ADSL.AGE', 'between', { min: -5, max: 0 }))),
    );
  });
  it('nothing logical is rewritten: child order, double not, single-child and stay', () => {
    const x = L('ADSL.SEX', 'in', ['F']);
    const keys = [
      group({ and: [WT, x] }),
      group({ and: [x, WT] }),
      group({ not: { not: WT } }),
      group(WT),
      group({ and: [WT] }),
      group({ or: [WT] }),
    ].map(key);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('population and operator are part of the key', () => {
    expect(key(group(WT, 'ITT'))).not.toBe(key(group(WT, 'SAF')));
    expect(key(group(L(RAS, 'notIn', ['MUTANT'])))).not.toBe(
      key(group({ not: L(RAS, 'in', ['MUTANT']) })),
    );
  });
  it('an invalid group gives its errors, not a key', () => {
    const c = canonicalize(group(L('ADSL.SEX', 'in', [])));
    expect(c).toEqual({ ok: false, errors: [expect.objectContaining({ code: 'EMPTY' })] });
  });
});

describe('prepare: incomplete data', () => {
  it('a missing dataset is empty: exists finds nobody, derived fields are missing', () => {
    const { datasets } = engineFixture();
    const only = prepare({ datasets: { ADSL: datasets['ADSL']! } });
    const r = ok(evaluate(only, group({ exists: 'ADAE', where: DIARRHOEA })));
    expect(r.count).toBe(0);
    const m = ok(evaluate(only, group(L('DERIVED.AEWORST', 'isMissing'))));
    expect(m.count).toBe(10);
  });
  it('a record without a usable subject key counts for nobody', () => {
    const data = engineFixture();
    data.datasets['ADAE']!.push({ USUBJID: null, AEDECOD: 'Fever', ATOXGRN: 2, TRTEMFL: 'Y' });
    data.datasets['ADAE']!.push({ USUBJID: 7, AEDECOD: 'Fever', ATOXGRN: 2, TRTEMFL: 'Y' });
    const p = prepare(data);
    const r = ok(evaluate(p, group({ exists: 'ADAE', where: L('ADAE.AEDECOD', 'in', ['Fever']) })));
    expect(r.subjects).toEqual(T(3));
  });
  it('an empty subject dataset: every population is empty', () => {
    const r = ok(evaluate(prepare({ datasets: {} }), group({ and: [] }, 'ITT')));
    expect([r.base, r.count, r.subjects]).toEqual([0, 0, []]);
  });
});

describe('derived fields: the reduce rules', () => {
  it('first: the first matching record in dataset order; a record without a value is skipped', () => {
    const data = engineFixture();
    const adrs = data.datasets['ADRS']!;
    // T01 already has BOR = PR; a later BOR record must not replace it
    adrs.push({ USUBJID: id(1), PARAMCD: 'BOR', AVALC: 'CR' });
    // T03 has none: a first record without AVALC, then SD
    adrs.push(
      { USUBJID: id(3), PARAMCD: 'BOR', AVALC: null },
      { USUBJID: id(3), PARAMCD: 'BOR', AVALC: 'SD' },
    );
    const p = prepare(data);
    expect(ok(evaluate(p, group(L('DERIVED.BOR', 'in', ['PR'])))).subjects).toEqual(T(1, 9));
    expect(ok(evaluate(p, group(L('DERIVED.BOR', 'in', ['SD'])))).subjects).toEqual(T(3, 4, 10));
  });
});

describe('canonicalize: the exact form', () => {
  it('exists without atLeast when it is 1, with it otherwise; between keys sorted', () => {
    const one = canonicalize(group({ atLeast: 1, where: GRADE3, exists: 'ADAE' }));
    expect(one.ok && one.key).toBe(
      '{"population":"SCREENED","v":1,"where":{"exists":"ADAE","where":{"field":"ADAE.ATOXGRN","op":"between","value":{"min":3}}}}',
    );
    const two = canonicalize(
      group({ where: L('ADSL.AGE', 'between', { min: 1, max: 2 }), exists: undefined }),
    );
    expect(two.ok).toBe(false); // an explicit undefined key is still a key
    const three = canonicalize(
      group({
        exists: 'ADAE',
        atLeast: 3,
        where: L('ADAE.ATOXGRN', 'between', { min: 1, max: 2 }),
      }),
    );
    expect(three.ok && three.key).toBe(
      '{"population":"SCREENED","v":1,"where":{"atLeast":3,"exists":"ADAE","where":{"field":"ADAE.ATOXGRN","op":"between","value":{"max":2,"min":1}}}}',
    );
  });
});

describe('a registry that is not ADaM: the evaluator knows no dataset or variable by name', () => {
  const REG: Registry = {
    subjects: { dataset: 'PEOPLE', key: 'PID' },
    populations: {
      SCREENED: { and: [] },
      ITT: { field: 'PEOPLE.ADULT', op: 'is', value: 'Y' },
      SAF: { field: 'PEOPLE.HEIGHT', op: 'notMissing' },
      RSEVAL: { or: [] },
    },
    datasets: ['PEOPLE', 'VISITS'],
    fields: [
      { id: 'PEOPLE.ADULT', dataset: 'PEOPLE', variable: 'ADULT', kind: 'flag', no: 'N' },
      { id: 'PEOPLE.HEIGHT', dataset: 'PEOPLE', variable: 'HEIGHT', kind: 'number', unit: 'cm' },
      {
        id: 'VISITS.KIND',
        dataset: 'VISITS',
        variable: 'KIND',
        kind: 'category',
        values: ['A', 'B'],
        source: { study: 'test' },
      },
      { id: 'VISITS.SCORE', dataset: 'VISITS', variable: 'SCORE', kind: 'number', unit: 'points' },
    ],
    derived: (['min', 'max'] as const).map((reduce) => ({
      id: `DERIVED.${reduce.toUpperCase()}A`,
      label: `${reduce} A score`,
      description: `the ${reduce} SCORE of the A visits`,
      kind: 'number' as const,
      unit: 'points',
      from: {
        dataset: 'VISITS',
        where: { field: 'VISITS.KIND', op: 'in', value: ['A'] },
        variable: 'SCORE',
        reduce,
      },
    })),
    notRegistered: [],
  };
  const person = (PID: string, ADULT: string, HEIGHT: number | null): Row => ({
    PID,
    ADULT,
    HEIGHT,
  });
  const visit = (PID: string, KIND: string, SCORE: number): Row => ({ PID, KIND, SCORE });
  const p = prepare(
    {
      datasets: {
        PEOPLE: [
          person('p1', 'Y', 170),
          person('p2', 'Y', 160),
          person('p3', 'N', 150),
          person('p4', 'Y', null),
        ],
        VISITS: [
          visit('p1', 'A', 5),
          visit('p1', 'A', 3),
          visit('p1', 'B', 1),
          visit('p2', 'A', 7),
          visit('p2', 'B', 2),
          visit('p3', 'A', 1),
          visit('pX', 'A', 0),
          visit('p4', 'B', 9),
        ],
      },
    },
    REG,
  );
  const ev = (where: Where, population: Population) =>
    ok(evaluate(p, { v: 1, population, where })).subjects;
  it('populations come from the registry', () => {
    expect(ev({ and: [] }, 'ITT')).toEqual(['p1', 'p2', 'p4']);
    expect(ev({ and: [] }, 'SAF')).toEqual(['p1', 'p2', 'p3']);
    expect(ev({ and: [] }, 'RSEVAL')).toEqual([]);
  });
  it('derived numbers with min and max (the orphan pX is ignored)', () => {
    expect(ev(L('DERIVED.MINA', 'lt', 4), 'SCREENED')).toEqual(['p1', 'p3']);
    expect(ev(L('DERIVED.MINA', 'lt', 4), 'ITT')).toEqual(['p1']);
    expect(ev(L('DERIVED.MAXA', 'between', { min: 5 }), 'SCREENED')).toEqual(['p1', 'p2']);
    expect(ev(L('DERIVED.MAXA', 'isMissing'), 'SCREENED')).toEqual(['p4']);
  });
  it('exists on its record table, same record', () => {
    const w = {
      exists: 'VISITS',
      where: { and: [L('VISITS.KIND', 'in', ['B']), L('VISITS.SCORE', 'gt', 1)] },
    };
    expect(ev(w, 'SCREENED')).toEqual(['p2', 'p4']);
  });
  it('validate and canonicalize use the given registry', () => {
    expect(validate(group(L('ADSL.SEX', 'in', ['F'])), REG).map((e) => e.code)).toEqual([
      'UNKNOWN_FIELD',
    ]);
    expect(validate(group({ exists: 'ADAE', where: DIARRHOEA }), REG).map((e) => e.code)).toEqual([
      'EXISTS_DATASET',
    ]);
    const c = canonicalize(group(L('PEOPLE.ADULT', 'is', 'Y')), REG);
    expect(c.ok && c.key).toBe(
      '{"population":"SCREENED","v":1,"where":{"field":"PEOPLE.ADULT","op":"is","value":"Y"}}',
    );
  });
});

describe('robustness and boundaries: proxies, empty or in exists, version, depth, case', () => {
  const codes = (errors: QueryError[]) => errors.map(({ code, path }) => ({ code, path }));
  /** An array whose length grows on every read; it throws past `limit` reads, so a loop that
   * re-reads the length fails the test instead of hanging it. */
  const growing = (items: unknown[], limit = 50) => {
    const state = { reads: 0 };
    const proxy = new Proxy(items, {
      get(t, k, r) {
        if (k !== 'length') return Reflect.get(t, k, r) as unknown;
        if (++state.reads > limit) throw new Error('length read in a loop');
        return Math.max(t.length, state.reads);
      },
    });
    return { proxy, state };
  };

  it('a child list whose length grows on every read: the length is read once', () => {
    const g = growing([WT]);
    expect(validate(group({ and: g.proxy }))).toEqual([]);
    expect(g.state.reads).toBe(1);
    const h = growing([WT]);
    expect(run({ or: h.proxy }).subjects).toEqual(T(1, 3, 6, 7, 10));
  });

  it('an in list whose length grows on every read: the length is read once', () => {
    const g = growing(['F']);
    expect(validate(group(L('ADSL.SEX', 'in', g.proxy)))).toEqual([]);
    expect(g.state.reads).toBe(1);
  });

  it('an empty or inside exists matches no record; its not matches every subject', () => {
    const none = run({ exists: 'ADAE', where: { or: [] } });
    expect(none.count).toBe(0);
    expect(none.nodes).toEqual([
      { path: 'where', subjects: 0, records: 0 },
      { path: 'where.where', subjects: 0, records: 0 },
    ]);
    expect(run({ not: { exists: 'ADAE', where: { or: [] } } }).count).toBe(10);
    // An empty and inside exists matches every record: the subjects with any AE.
    expect(run({ exists: 'ADAE', where: { and: [] } }).subjects).toEqual(T(1, 2, 3, 5, 9, 10));
  });

  it('VERSION: nothing else is checked', () => {
    expect(codes(validate({ v: 2, population: 'X', where: 5, extra: 1 }))).toEqual([
      { code: 'VERSION', path: 'v' },
    ]);
  });

  it('exists counts as one level: its inner leaf at depth 12 passes, at 13 is TOO_DEEP', () => {
    const wrap = (n: number, inner: unknown): unknown =>
      n === 0 ? inner : { not: wrap(n - 1, inner) };
    const ex = { exists: 'ADAE', where: DIARRHOEA };
    expect(validate(group(wrap(LIMITS.depth - 2, ex)))).toEqual([]);
    expect(codes(validate(group(wrap(LIMITS.depth - 1, ex))))).toEqual([
      { code: 'TOO_DEEP', path: `where${'.not'.repeat(LIMITS.depth - 1)}.where` },
    ]);
  });

  it('category (open) x in is case-sensitive', () => {
    expect(run(L('ADSL.USUBJID', 'in', ['t01'])).count).toBe(0);
    expect(run(L('ADSL.USUBJID', 'in', ['T01'])).subjects).toEqual(T(1));
  });
});
