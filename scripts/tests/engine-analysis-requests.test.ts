import { describe, expect, it } from 'vitest';
import {
  ANALYSIS_LIMITS,
  canonicalizeRequest,
  coxph,
  DAYS_PER_MONTH,
  kaplanMeier,
  kmMedian,
  logRank,
  prepare,
  REQUEST_TYPES,
  run,
  validateRequest,
  type ForestResult,
  type KmResult,
  type RequestError,
  type ResponseResult,
  type TteResult,
} from '../../src/engine/index.ts';
import type { Row } from '../../src/pipeline/adam/types.ts';

/**
 * The analysis requests km, tte, forest and response on a small hand-written dataset: shapes,
 * which subjects are analysed, the HR direction, statuses, validation and error codes, the
 * canonical form. Numbers are checked against the core functions called on the same arrays.
 * The fifth, table1, has its own tests (engine-table1.test.ts).
 */
const X = 'KVR-3318 + Chemotherapy + Biologic';
const C = 'Chemotherapy + Biologic';
const id = (n: number) => `S-${String(n).padStart(2, '0')}`;

// | id | arm | sex | strata    | PFS (AVAL, CNSR) | OS        | BOR | CBOR |
// | 01 | X   | F   | WT L 0    | 100, 0           | 300, 1    | PR  | PR   |
// | 02 | X   | M   | WT L 1    | 200, 1           | 250, 0    | CR  | CR   |
// | 03 | X   | F   | MU R 0    | 150, 0           | 400, 1    | SD  | SD   |
// | 04 | X   | M   | MU R 1    | 300, 0           | 500, 1    | PR  | SD   |
// | 05 | C   | F   | WT L 0    |  50, 0           | 120, 0    | PD  | PD   |
// | 06 | C   | M   | WT L 1    |  80, 0           | 200, 1    | SD  | SD   |
// | 07 | C   | F   | MU R 0    | 120, 1           | 260, 0    | -   | -    |
// | 08 | C   | M   | MU R 1    |  90, 0           | 310, 1    | NE  | NE   |
// | 09 | -   | M   | (screen failure, not ITT)                              |
// | 10 | X   | -   | WT L 0    | AVAL null        | 90, 0     | PR  | PR   |  invalid PFS record
// | 11 | C   | F   | WT L 0    | no PFS record    | 60, 1     | -   | -    |
type AdslRow = [number, string | null, string | null, string | null, string | null, string | null];
const ADSL_ROWS: AdslRow[] = [
  [1, X, 'F', 'RAS WILD-TYPE', 'LEFT', '0'],
  [2, X, 'M', 'RAS WILD-TYPE', 'LEFT', '1'],
  [3, X, 'F', 'RAS MUTANT', 'RIGHT', '0'],
  [4, X, 'M', 'RAS MUTANT', 'RIGHT', '1'],
  [5, C, 'F', 'RAS WILD-TYPE', 'LEFT', '0'],
  [6, C, 'M', 'RAS WILD-TYPE', 'LEFT', '1'],
  [7, C, 'F', 'RAS MUTANT', 'RIGHT', '0'],
  [8, C, 'M', 'RAS MUTANT', 'RIGHT', '1'],
  [9, null, 'M', null, null, null],
  [10, X, null, 'RAS WILD-TYPE', 'LEFT', '0'],
  [11, C, 'F', 'RAS WILD-TYPE', 'LEFT', '0'],
];
const ADSL: Row[] = ADSL_ROWS.map(([n, arm, sex, s1, s2, s3]) => ({
  USUBJID: id(n),
  ITTFL: arm ? 'Y' : 'N',
  RSEVALFL: arm ? 'Y' : null,
  TRT01P: arm,
  SEX: sex,
  STRAT1R: s1,
  STRAT2R: s2,
  STRAT3R: s3,
}));
const PFS: [number, number | null, number][] = [
  [1, 100, 0],
  [2, 200, 1],
  [3, 150, 0],
  [4, 300, 0],
  [5, 50, 0],
  [6, 80, 0],
  [7, 120, 1],
  [8, 90, 0],
  [10, null, 0],
  [1, 999, 1], // a second PFS record of subject 01: the first one counts
];
const OS: [number, number, number][] = [
  [1, 300, 1],
  [2, 250, 0],
  [3, 400, 1],
  [4, 500, 1],
  [5, 120, 0],
  [6, 200, 1],
  [7, 260, 0],
  [8, 310, 1],
  [10, 90, 0],
  [11, 60, 1],
];
const BOR: [number, string, string][] = [
  [1, 'PR', 'PR'],
  [2, 'CR', 'CR'],
  [3, 'SD', 'SD'],
  [4, 'PR', 'SD'],
  [5, 'PD', 'PD'],
  [6, 'SD', 'SD'],
  [8, 'NE', 'NE'],
  [10, 'PR', 'PR'],
];
const DATA = {
  datasets: {
    ADSL,
    ADTTE: [
      ...PFS.map(([n, aval, cnsr]) => ({ USUBJID: id(n), PARAMCD: 'PFS', AVAL: aval, CNSR: cnsr })),
      ...OS.map(([n, aval, cnsr]) => ({ USUBJID: id(n), PARAMCD: 'OS', AVAL: aval, CNSR: cnsr })),
    ],
    ADRS: BOR.flatMap(([n, b, cb]) => [
      { USUBJID: id(n), PARAMCD: 'BOR', AVALC: b },
      { USUBJID: id(n), PARAMCD: 'CBOR', AVALC: cb },
    ]),
  },
};
const P = prepare(DATA);
const ITT = { v: 1, population: 'ITT', where: { and: [] } };
const ok = <T>(r: ReturnType<typeof run>): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r as T;
};
const codes = (errors: RequestError[]) => errors.map(({ code, path }) => ({ code, path }));
const errs = (req: unknown) => codes(validateRequest(req));
/** A copy of a request without one key. */
const without = (req: object, key: string) =>
  Object.fromEntries(Object.entries(req).filter(([k]) => k !== key));

// The analysed PFS records of the ITT subjects with a valid record, in ADSL order: 01..08.
const T = [100, 200, 150, 300, 50, 80, 120, 90];
const EV = [1, 0, 1, 1, 1, 1, 0, 1];
const ARM = [1, 1, 1, 1, 0, 0, 0, 0]; // 1 = X

describe('request registry', () => {
  it('the five analysis types are registered after aggregate and flow', () => {
    expect(REQUEST_TYPES).toEqual([
      'aggregate',
      'flow',
      'km',
      'tte',
      'forest',
      'response',
      'table1',
    ]);
    expect(DAYS_PER_MONTH).toBe(30.4375);
  });
});

describe('km', () => {
  const km = (more: object) => ({ v: 1, type: 'km', group: ITT, param: 'PFS', ...more });
  it('km x no by: one curve over the subjects with a valid record; exclusions counted', () => {
    const r = ok<KmResult>(run(P, km({})));
    expect(r.excluded).toEqual({ noRecord: 1, invalid: 1 }); // 11 has none, 10 a null AVAL
    expect(r.curves).toHaveLength(1);
    const c = r.curves[0]!;
    const k = kaplanMeier(T, EV);
    expect(c).toMatchObject({
      key: null,
      missing: false,
      n: 8,
      events: 6,
      rows: k.rows,
      median: kmMedian(k),
    });
    // Default risk times: every 3 months from 0 to the last time (300 days): 0, 91.3125, ...
    expect(r.riskTimes).toEqual([0, 91.3125, 182.625, 273.9375]);
    expect(c.atRisk).toEqual([
      { t: 0, n: 8 },
      { t: 91.3125, n: 5 },
      { t: 182.625, n: 2 },
      { t: 273.9375, n: 1 },
    ]);
  });
  it('km x by: one curve per listed level, a missing level flagged', () => {
    const r = ok<KmResult>(run(P, km({ by: 'ADSL.SEX', param: 'OS', riskTimes: [0, 100] })));
    // OS: 01..08, 10 (sex missing), 11.
    expect(r.curves.map((c) => [c.key, c.missing, c.n])).toEqual([
      ['F', false, 5],
      ['M', false, 4],
      [null, true, 1],
    ]);
    expect(r.riskTimes).toEqual([0, 100]);
    expect(r.excluded).toEqual({ noRecord: 0, invalid: 0 });
  });
  it('km x reverse: censoring is the event (median follow-up); twice gives back the events', () => {
    const r = ok<KmResult>(run(P, km({ reverse: true })));
    const k = kaplanMeier(
      T,
      EV.map((e) => 1 - e),
    );
    expect(r.curves[0]!.rows).toEqual(k.rows);
    expect(r.curves[0]!.events).toBe(8 - 6);
    expect(r.reverse).toBe(true);
  });
  it('km x a level with nobody: listed levels are returned with n = 0', () => {
    const g = { ...ITT, where: { field: 'ADSL.SEX', op: 'in', value: ['F'] } };
    const r = ok<KmResult>(run(P, km({ group: g, by: 'ADSL.SEX' })));
    expect(r.curves.map((c) => [c.key, c.n, c.median.t])).toEqual([
      ['F', 4, kmMedian(kaplanMeier([100, 150, 50, 120], [1, 1, 1, 0])).t],
      ['M', 0, null],
    ]);
  });
  it('km x validation: param, by kind and level, reverse, riskTimes', () => {
    expect(errs(km({ param: 'TTP' }))).toEqual([{ code: 'PARAM', path: 'param' }]);
    expect(errs({ ...km({}), param: undefined })).toEqual([{ code: 'PARAM', path: 'param' }]);
    const noParam = without(km({}), 'param');
    expect(errs(noParam)).toEqual([{ code: 'MISSING_KEY', path: 'param' }]);
    expect(errs(km({ by: 'ADSL.AGE' }))).toEqual([{ code: 'DIM_KIND', path: 'by' }]);
    expect(errs(km({ by: 'ADAE.AEDECOD' }))).toEqual([{ code: 'RECORD_FIELD', path: 'by' }]);
    expect(errs(km({ by: 'ADSL.NOPE' }))).toEqual([{ code: 'UNKNOWN_FIELD', path: 'by' }]);
    expect(errs(km({ reverse: 'yes' }))).toEqual([{ code: 'OPTION', path: 'reverse' }]);
    expect(errs(km({ riskTimes: [] }))).toEqual([{ code: 'OPTION', path: 'riskTimes' }]);
    expect(errs(km({ riskTimes: [0, 10, 10] }))).toEqual([
      { code: 'OPTION', path: 'riskTimes[2]' },
    ]);
    expect(errs(km({ riskTimes: [-1] }))).toEqual([{ code: 'OPTION', path: 'riskTimes[0]' }]);
    expect(errs(km({ riskTimes: [NaN] }))).toEqual([{ code: 'OPTION', path: 'riskTimes[0]' }]);
    const many = Array.from({ length: ANALYSIS_LIMITS.riskTimes + 1 }, (_, i) => i);
    expect(errs(km({ riskTimes: many }))).toEqual([{ code: 'OPTION', path: 'riskTimes' }]);
    expect(errs(km({ extra: 1 }))).toEqual([{ code: 'UNKNOWN_KEY', path: 'extra' }]);
  });
  it('km x too many curves: an open category as by is a run-time TOO_MANY_BUCKETS', () => {
    const rows = Array.from({ length: 60 }, (_, i) => ({
      USUBJID: `U${i}`,
      ITTFL: 'Y',
      SITEID: `S${i}`,
    }));
    const big = prepare({
      datasets: {
        ADSL: rows,
        ADTTE: rows.map((r, i) => ({ USUBJID: r.USUBJID, PARAMCD: 'OS', AVAL: i + 1, CNSR: 0 })),
      },
    });
    const r = run(big, km({ param: 'OS', by: 'ADSL.SITEID' }));
    expect(r.ok ? [] : codes(r.errors)).toEqual([{ code: 'TOO_MANY_BUCKETS', path: 'by' }]);
  });
});

describe('tte', () => {
  const tte = (more: object) => ({
    v: 1,
    type: 'tte',
    group: ITT,
    param: 'PFS',
    by: 'ADSL.TRT01P',
    reference: C,
    stratified: false,
    ...more,
  });
  it('tte x regular: HR = other / reference, arms in registry order, log-rank', () => {
    const r = ok<TteResult>(run(P, tte({})));
    expect(r.status).toBe('ok');
    expect(r.arms.map((a) => [a.key, a.n, a.events])).toEqual([
      [X, 4, 3],
      [C, 4, 3],
    ]);
    const cox = coxph(T, EV, ARM);
    expect(r.cox).toEqual(cox);
    expect(r.hr).toEqual({ estimate: cox.hr, lower: cox.lower, upper: cox.upper });
    const lr = logRank(T, EV, ARM);
    expect(r.logRank).toEqual({ status: 'ok', statistic: lr.statistic, df: 1, p: lr.p });
    expect(r.strata).toBe(1);
    // The other direction: exactly the reciprocal.
    const back = ok<TteResult>(run(P, tte({ reference: X })));
    expect(back.hr!.estimate).toBeCloseTo(1 / r.hr!.estimate!, 12);
    expect(back.logRank!.p).toBeCloseTo(r.logRank!.p!, 14);
    expect(back.arms.map((a) => a.key)).toEqual([X, C]);
  });
  it('tte x strata: STRAT1R x STRAT2R x STRAT3R', () => {
    const r = ok<TteResult>(run(P, tte({ stratified: true })));
    // 01/05 WT L 0, 02/06 WT L 1, 03/07 MU R 0, 04/08 MU R 1.
    const S = ['a', 'b', 'c', 'd', 'a', 'b', 'c', 'd'];
    expect(r.cox).toEqual(coxph(T, EV, ARM, { strata: S }));
    expect(r.logRank!.statistic).toBe(logRank(T, EV, ARM, S).statistic);
    expect(r.strata).toBe(4);
  });
  it('tte x levels / reference: not exactly two arms, or the reference not among them', () => {
    const onlyX = { ...ITT, where: { field: 'ADSL.TRT01P', op: 'in', value: [X] } };
    const r = ok<TteResult>(run(P, tte({ group: onlyX })));
    expect(r).toMatchObject({ status: 'levels', hr: null, cox: null, logRank: null });
    expect(r.arms.map((a) => a.key)).toEqual([X]);
    const sex = ok<TteResult>(run(P, tte({ by: 'ADSL.SEX', reference: 'F' })));
    expect(sex.excluded).toEqual({ noRecord: 1, invalid: 1, missingBy: 0 });
    expect(sex.status).toBe('ok');
  });
  it('tte x not estimable: an arm without events gives a Cox status, not a number', () => {
    // Female subjects of X: 01 (event), 03 (event); of C: 05 (event), 07 (censored). Remove C's
    // event by restricting to 07: C has no events.
    const g = { ...ITT, where: { field: 'ADSL.USUBJID', op: 'in', value: [id(1), id(3), id(7)] } };
    const r = ok<TteResult>(run(P, tte({ group: g })));
    expect(r.status).toBe('ok');
    expect(r.cox!.status).toBe('monotone-likelihood');
    expect(r.hr).toEqual({ estimate: null, lower: null, upper: null });
    expect(r.logRank!.status).toBe('ok');
  });
  it('tte x validation: by, reference and stratified are required; reference is a level', () => {
    const noRef = without(tte({}), 'reference');
    expect(errs(noRef)).toEqual([{ code: 'MISSING_KEY', path: 'reference' }]);
    const noStrat = without(tte({}), 'stratified');
    expect(errs(noStrat)).toEqual([{ code: 'MISSING_KEY', path: 'stratified' }]);
    const noBy = without(tte({}), 'by');
    expect(errs(noBy)).toEqual([{ code: 'MISSING_KEY', path: 'by' }]);
    expect(errs(tte({ reference: 'Placebo' }))).toEqual([{ code: 'REFERENCE', path: 'reference' }]);
    expect(errs(tte({ reference: null }))).toEqual([{ code: 'REFERENCE', path: 'reference' }]);
    expect(errs(tte({ by: 'ADSL.ECOGBL', reference: '0' }))).toEqual([
      { code: 'REFERENCE', path: 'reference' },
    ]);
    expect(errs(tte({ by: 'ADSL.ECOGBL', reference: 0 }))).toEqual([]);
    expect(errs(tte({ by: 'ADSL.DTHFL', reference: 'N' }))).toEqual([]);
    expect(errs(tte({ stratified: 1 }))).toEqual([{ code: 'OPTION', path: 'stratified' }]);
    expect(errs(tte({ param: 'BOR' }))).toEqual([{ code: 'PARAM', path: 'param' }]);
  });
});

describe('forest', () => {
  const forest = (more: object) => ({
    v: 1,
    type: 'forest',
    group: ITT,
    param: 'PFS',
    by: 'ADSL.TRT01P',
    reference: C,
    subgroups: ['ADSL.SEX', 'ADSL.STRAT1R'],
    ...more,
  });
  it('forest x regular / not estimable: unstratified Cox per level, statuses kept', () => {
    const r = ok<ForestResult>(run(P, forest({})));
    expect(r.overall).toMatchObject({ field: null, n: 8, hr: coxph(T, EV, ARM).hr });
    expect(
      r.rows.map((x) => [x.field, x.key, x.missing, x.n, x.arms.map((a) => [a.n, a.events])]),
    ).toEqual([
      [
        'ADSL.SEX',
        'F',
        false,
        4,
        [
          [2, 2],
          [2, 1],
        ],
      ],
      [
        'ADSL.SEX',
        'M',
        false,
        4,
        [
          [2, 1],
          [2, 2],
        ],
      ],
      [
        'ADSL.STRAT1R',
        'RAS WILD-TYPE',
        false,
        4,
        [
          [2, 1],
          [2, 2],
        ],
      ],
      [
        'ADSL.STRAT1R',
        'RAS MUTANT',
        false,
        4,
        [
          [2, 2],
          [2, 1],
        ],
      ],
    ]);
    // F: 01 (100 e), 03 (150 e) in X; 05 (50 e), 07 (120 c) in C.
    const f = coxph([100, 150, 50, 120], [1, 1, 1, 0], [1, 1, 0, 0]);
    expect(r.rows[0]).toMatchObject({ status: f.status, hr: f.hr, lower: f.lower, upper: f.upper });
  });
  it('forest x empty level and missing level: an empty listed level has status empty', () => {
    const g = { ...ITT, where: { field: 'ADSL.SEX', op: 'in', value: ['M'] } };
    const r = ok<ForestResult>(run(P, forest({ group: g, subgroups: ['ADSL.SEX'] })));
    expect(r.rows.map((x) => [x.key, x.n, x.status])).toEqual([
      ['F', 0, 'empty'],
      ['M', 4, coxph([200, 300, 80, 90], [0, 1, 1, 1], [1, 1, 0, 0]).status],
    ]);
    // OS has subject 10 (sex missing) in X: a missing row appears.
    const os = ok<ForestResult>(run(P, forest({ param: 'OS', subgroups: ['ADSL.SEX'] })));
    expect(os.rows.map((x) => [x.key, x.missing, x.n])).toEqual([
      ['F', false, 5],
      ['M', false, 4],
      [null, true, 1],
    ]);
    expect(os.rows[2]!.status).toBe('constant-covariate');
  });
  it('forest x validation: subgroups is a list of 1 to 20 level fields', () => {
    expect(errs(forest({ subgroups: [] }))).toEqual([{ code: 'DIM_COUNT', path: 'subgroups' }]);
    expect(errs(forest({ subgroups: 'ADSL.SEX' }))).toEqual([
      { code: 'DIM_COUNT', path: 'subgroups' },
    ]);
    expect(errs(forest({ subgroups: Array(21).fill('ADSL.SEX') }))).toEqual([
      { code: 'DIM_COUNT', path: 'subgroups' },
    ]);
    expect(errs(forest({ subgroups: ['ADSL.SEX', 'ADSL.STRAT1R', 'ADSL.SEX'] }))).toEqual([
      { code: 'DIM_COUNT', path: 'subgroups[2]' },
    ]);
    expect(errs(forest({ subgroups: ['ADSL.SEX', 'ADSL.AGE'] }))).toEqual([
      { code: 'DIM_KIND', path: 'subgroups[1]' },
    ]);
    const none = without(forest({}), 'subgroups');
    expect(errs(none)).toEqual([{ code: 'MISSING_KEY', path: 'subgroups' }]);
    expect(errs(forest({ stratified: true }))).toEqual([
      { code: 'UNKNOWN_KEY', path: 'stratified' },
    ]);
  });
});

describe('response', () => {
  const RS = { v: 1, population: 'RSEVAL', where: { and: [] } };
  const resp = (more: object) => ({ v: 1, type: 'response', group: RS, param: 'BOR', ...more });
  it('response x by: counts, ORR and Clopper-Pearson, the difference other - reference', () => {
    const r = ok<ResponseResult>(run(P, resp({ by: 'ADSL.TRT01P', reference: C })));
    // X: 01 PR, 02 CR, 03 SD, 04 PR, 10 PR -> ORR 4 / 5. C: 05 PD, 06 SD, 07 -, 08 NE, 11 -.
    expect(r.rows.map((x) => [x.key, x.n, x.counts])).toEqual([
      [X, 5, { CR: 1, PR: 3, SD: 1, PD: 0, NE: 0, missing: 0 }],
      [C, 5, { CR: 0, PR: 0, SD: 1, PD: 1, NE: 1, missing: 2 }],
    ]);
    expect(r.rows[0]!.orr).toMatchObject({ x: 4, n: 5, estimate: 0.8 });
    expect(r.rows[1]!.orr).toMatchObject({ x: 0, n: 5, estimate: 0, lower: 0 });
    expect(r.difference).toMatchObject({ status: 'ok', other: X, estimate: 0.8 });
    const cbor = ok<ResponseResult>(
      run(P, resp({ param: 'CBOR', by: 'ADSL.TRT01P', reference: X })),
    );
    expect(cbor.rows[0]!.counts).toMatchObject({ CR: 1, PR: 2, SD: 2 });
    expect(cbor.difference).toMatchObject({ other: C, estimate: 0 - 3 / 5 });
  });
  it('response x no by, no reference: one row, no difference', () => {
    const r = ok<ResponseResult>(run(P, resp({})));
    expect(r.rows.map((x) => [x.key, x.missing, x.n])).toEqual([[null, false, 10]]);
    expect(r.difference).toBeNull();
    const three = ok<ResponseResult>(run(P, resp({ by: 'ADSL.SEX', reference: 'F' })));
    expect(three.rows.map((x) => [x.key, x.missing, x.n])).toEqual([
      ['F', false, 5],
      ['M', false, 4],
      [null, true, 1],
    ]);
    expect(three.difference!.status).toBe('ok'); // the missing level is not an arm
  });
  it('response x validation', () => {
    expect(errs(resp({ param: 'PFS' }))).toEqual([{ code: 'PARAM', path: 'param' }]);
    expect(errs(resp({ reference: C }))).toEqual([{ code: 'REFERENCE', path: 'reference' }]);
    expect(errs(resp({ by: 'ADSL.TRT01P', reference: 'x' }))).toEqual([
      { code: 'REFERENCE', path: 'reference' },
    ]);
    expect(errs(resp({ by: 'DERIVED.BOR' }))).toEqual([]);
  });
});

describe('every analysis type: the envelope, never throws, canonical form', () => {
  const REQS = [
    { v: 1, type: 'km', group: ITT, param: 'OS', by: 'ADSL.SEX', reverse: false },
    {
      v: 1,
      type: 'tte',
      group: ITT,
      param: 'OS',
      by: 'ADSL.TRT01P',
      reference: C,
      stratified: true,
    },
    {
      v: 1,
      type: 'forest',
      group: ITT,
      param: 'OS',
      by: 'ADSL.TRT01P',
      reference: X,
      subgroups: ['ADSL.SEX'],
    },
    { v: 1, type: 'response', group: ITT, param: 'BOR', by: 'ADSL.TRT01P' },
  ];
  it('group errors are under group.; an unknown key is UNKNOWN_KEY', () => {
    for (const r of REQS) {
      expect(errs({ ...r, group: { v: 1, population: 'X', where: { and: [] } } })).toEqual([
        { code: 'POPULATION', path: 'group.population' },
      ]);
      expect(errs({ ...r, bogus: 1 })).toEqual([{ code: 'UNKNOWN_KEY', path: 'bogus' }]);
    }
  });
  it('an empty group: results with zero counts, no throw', () => {
    const none = { v: 1, population: 'ITT', where: { or: [] } };
    for (const r of REQS) expect(run(P, { ...r, group: none }).ok).toBe(true);
    const t = ok<TteResult>(run(P, { ...REQS[1]!, group: none }));
    expect(t).toMatchObject({ status: 'levels', arms: [] });
  });
  it('key order and defaults written out give the same canonical string', () => {
    const a = canonicalizeRequest(REQS[0]);
    const b = canonicalizeRequest({
      reverse: false,
      by: 'ADSL.SEX',
      param: 'OS',
      group: ITT,
      type: 'km',
      v: 1,
    });
    expect(a).toEqual(b);
    expect(canonicalizeRequest({ ...REQS[0]!, reverse: undefined })).not.toEqual(a);
    const noReverse = without(REQS[0]!, 'reverse');
    expect(canonicalizeRequest(noReverse)).toEqual(a);
    expect(canonicalizeRequest({ ...REQS[1]!, reference: X })).not.toEqual(
      canonicalizeRequest(REQS[1]),
    );
  });
  it('hand-made JavaScript input that throws when read is UNREADABLE', () => {
    const bad = Object.defineProperty({ ...REQS[0]! }, 'param', {
      enumerable: true,
      get() {
        throw new Error('boom');
      },
    });
    expect(errs(bad)).toEqual([{ code: 'UNREADABLE', path: '' }]);
  });
});
