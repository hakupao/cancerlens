import { describe, expect, it } from 'vitest';
import {
  canonicalizeRequest,
  chiSquareTest,
  fisherExact,
  prepare,
  run,
  validateRequest,
  wilcoxonRankSum,
  type RequestError,
  type Table1CategoryRow,
  type Table1NumberRow,
  type Table1Result,
} from '../../src/engine/index.ts';
import type { Row } from '../../src/pipeline/adam/types.ts';

/**
 * The `table1` request (docs/request-protocol.md §4.7) on a small hand-written dataset: columns,
 * counts and denominators, the missing row, the number summary, which test is chosen (chi-square,
 * Fisher for a 2 x 2 table with an expected count below 5, Wilcoxon), missing values left out of
 * every test, validation codes and the canonical form. Test values are the core functions called
 * on tables and samples written out here by hand.
 */
const X = 'KVR-3318 + Chemotherapy + Biologic';
const C = 'Chemotherapy + Biologic';
const id = (n: number) => `S-${String(n).padStart(2, '0')}`;

// | id | arm | SEX | AGE | ECOGBL | DTHFL | RASSTAT |
// | 01 | X   | F   | 50  | 0      | Y     | MUTANT  |
// | 02 | X   | M   | 61  | 1      | -     | -       |
// | 03 | X   | F   | 70  | 0      | -     | MUTANT  |
// | 04 | X   | F   | -   | 1      | Y     | WILD    |
// | 05 | C   | M   | 55  | 0      | -     | WILD    |
// | 06 | C   | M   | 66  | 1      | Y     | WILD    |
// | 07 | C   | -   | 72  | 1      | -     | WILD    |
// | 08 | -   | M   | 40  | -      | -     | -       |  ITT, arm missing (a column of its own)
// | 09 | screen failure: not ITT                     |
type R = [
  number,
  string | null,
  string | null,
  number | null,
  number | null,
  'Y' | null,
  string | null,
];
const ROWS: R[] = [
  [1, X, 'F', 50, 0, 'Y', 'MUTANT'],
  [2, X, 'M', 61, 1, null, null],
  [3, X, 'F', 70, 0, null, 'MUTANT'],
  [4, X, 'F', null, 1, 'Y', 'WILD-TYPE'],
  [5, C, 'M', 55, 0, null, 'WILD-TYPE'],
  [6, C, 'M', 66, 1, 'Y', 'WILD-TYPE'],
  [7, C, null, 72, 1, null, 'WILD-TYPE'],
  [8, null, 'M', 40, null, null, null],
];
const ADSL: Row[] = [
  ...ROWS.map(([n, arm, sex, age, ecog, dth, ras]) => ({
    USUBJID: id(n),
    ITTFL: 'Y',
    TRT01P: arm,
    SEX: sex,
    AGE: age,
    ECOGBL: ecog,
    DTHFL: dth,
    RASSTAT: ras,
  })),
  { USUBJID: id(9), ITTFL: 'N', TRT01P: null, SEX: 'F', AGE: 30 },
];
const P = prepare({ datasets: { ADSL } });
const ITT = { v: 1, population: 'ITT', where: { and: [] } };
const T1 = {
  v: 1,
  type: 'table1',
  group: ITT,
  by: 'ADSL.TRT01P',
  rows: ['ADSL.SEX', 'ADSL.AGE', 'ADSL.ECOGBL', 'ADSL.DTHFL', 'ADSL.RASSTAT'],
};
const ok = (r: ReturnType<typeof run>): Table1Result => {
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r as Table1Result;
};
const codes = (errors: RequestError[]) => errors.map(({ code, path }) => ({ code, path }));
const cat = (r: Table1Result, f: string) => r.rows.find((x) => x.field === f) as Table1CategoryRow;
const numRow = (r: Table1Result, f: string) => r.rows.find((x) => x.field === f) as Table1NumberRow;

describe('table1: columns and counts', () => {
  const r = ok(run(P, T1));
  it('one column per level of by (the missing level when it has subjects) and the total', () => {
    expect(r.columns).toEqual([
      { key: X, missing: false, n: 4 },
      { key: C, missing: false, n: 3 },
      { key: null, missing: true, n: 1 },
    ]);
    expect(r.total).toBe(8);
    expect(r.group).toEqual({ population: 'ITT', base: 8, count: 8 });
  });
  it('a category: counts per column, non-missing n (the denominator), a missing row', () => {
    const sex = cat(r, 'ADSL.SEX');
    expect(sex.levels.map((l) => [l.key, l.counts, l.total])).toEqual([
      ['F', [3, 0, 0], 3],
      ['M', [1, 2, 1], 4],
    ]);
    expect(sex.n).toEqual([4, 2, 1]);
    expect(sex.nTotal).toBe(7);
    expect(sex.missing).toEqual({ counts: [0, 1, 0], total: 1 });
  });
  it('an ordinal lists every listed level, also without subjects', () => {
    const ecog = cat(r, 'ADSL.ECOGBL');
    expect(ecog.levels.map((l) => l.key)).toEqual([0, 1, 2, 3, 4]);
    expect(ecog.levels.map((l) => l.counts)).toEqual([
      [2, 1, 0],
      [2, 2, 0],
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ]);
    expect(ecog.missing).toEqual({ counts: [0, 0, 1], total: 1 });
  });
  it('a Y / null flag has no missing row: null is N', () => {
    const d = cat(r, 'ADSL.DTHFL');
    expect(d.levels.map((l) => [l.key, l.counts])).toEqual([
      ['Y', [2, 1, 0]],
      ['N', [2, 2, 1]],
    ]);
    expect(d.missing).toEqual({ counts: [0, 0, 0], total: 0 });
  });
  it('a number: the summary of §2.4 per column and in total', () => {
    const age = numRow(r, 'ADSL.AGE');
    expect(age.summaries[0]).toMatchObject({ n: 3, missing: 1, median: 61, min: 50, max: 70 });
    expect(age.summaries[1]).toMatchObject({ n: 3, missing: 0, mean: 193 / 3, q1: 55, q3: 72 });
    expect(age.summaries[2]).toMatchObject({ n: 1, sd: null, median: 40 });
    expect(age.total).toMatchObject({ n: 7, missing: 1, min: 40, max: 72 });
  });
});

describe('table1: tests use the compared levels only, never a missing value', () => {
  const r = ok(run(P, T1));
  it('SEX: a 2 x 2 table with an expected count below 5 is Fisher; missing sex left out', () => {
    // X: F 3, M 1; C: F 0, M 2 (subject 07 has no sex; subject 08 has no arm)
    const table = [
      [3, 0],
      [1, 2],
    ];
    const t = cat(r, 'ADSL.SEX').test;
    expect(t.name).toBe('fisher');
    expect(t.status).toBe('ok');
    expect(t.statistic).toBeNull();
    expect(t.p).toBe(fisherExact(table).p);
    expect(t.minExpected).toBe(chiSquareTest(table).minExpected);
  });
  it('ECOGBL: empty levels are left out of the chi-square, the rest is 2 x 2 -> Fisher', () => {
    const t = cat(r, 'ADSL.ECOGBL').test;
    expect(t.name).toBe('fisher');
    expect(t.p).toBe(
      fisherExact([
        [2, 1],
        [2, 2],
      ]).p,
    );
  });
  it('AGE: Wilcoxon of the first compared level against the second', () => {
    const t = numRow(r, 'ADSL.AGE').test;
    const w = wilcoxonRankSum([50, 61, 70], [55, 66, 72]);
    expect(t).toEqual({
      name: 'wilcoxon',
      status: 'ok',
      statistic: w.w,
      df: null,
      p: w.p,
      minExpected: null,
    });
  });
  it('the Fisher switch is at an expected count of 5: 4.x is Fisher, 5 and above chi-square', () => {
    // 20 subjects, 10 per arm; a value in 9 of them: expected counts 4.5 -> Fisher
    const mk = (k: number) =>
      prepare({
        datasets: {
          ADSL: Array.from({ length: 20 }, (_, i) => ({
            USUBJID: id(i),
            ITTFL: 'Y',
            TRT01P: i < 10 ? X : C,
            SEX: i < k ? 'F' : 'M',
          })),
        },
      });
    const sex = (k: number) => cat(ok(run(mk(k), { ...T1, rows: ['ADSL.SEX'] })), 'ADSL.SEX').test;
    expect(sex(9).minExpected).toBe(4.5);
    expect(sex(9).name).toBe('fisher');
    expect(sex(10).minExpected).toBe(5);
    expect(sex(10).name).toBe('chisq');
  });
  it('a larger table stays chi-square, with df and the smallest expected count', () => {
    const big = prepare({
      datasets: {
        ADSL: Array.from({ length: 60 }, (_, i) => ({
          USUBJID: id(i),
          ITTFL: 'Y',
          TRT01P: i % 2 ? X : C,
          RASSTAT: i % 3 === 0 ? 'MUTANT' : 'WILD-TYPE',
          SEX: i % 5 === 0 ? 'F' : 'M',
        })),
      },
    });
    const res = ok(run(big, { ...T1, rows: ['ADSL.RASSTAT', 'ADSL.SEX'] }));
    const ras = cat(res, 'ADSL.RASSTAT');
    const table = ras.levels.map((l) => l.counts.slice(0, 2));
    const chi = chiSquareTest(table);
    expect(ras.test).toEqual({
      name: 'chisq',
      status: 'ok',
      statistic: chi.statistic,
      df: 1,
      p: chi.p,
      minExpected: chi.minExpected,
    });
    expect(chi.minExpected!).toBeGreaterThanOrEqual(5);
  });
  it('one compared level: chi-square degenerate, Wilcoxon `levels`', () => {
    const res = ok(
      run(P, {
        ...T1,
        group: {
          v: 1,
          population: 'ITT',
          where: { field: 'ADSL.TRT01P', op: 'in', value: [X] },
        },
      }),
    );
    expect(cat(res, 'ADSL.SEX').test).toMatchObject({
      name: 'chisq',
      status: 'degenerate',
      p: null,
    });
    expect(numRow(res, 'ADSL.AGE').test).toMatchObject({
      name: 'wilcoxon',
      status: 'levels',
      p: null,
    });
    expect(res.columns.map((c) => c.n)).toEqual([4, 0]);
  });
});

describe('table1: validation and canonical form', () => {
  it('codes and paths', () => {
    const e = (req: unknown) => codes(validateRequest(req));
    expect(e({ ...T1, by: undefined })).toEqual([{ code: 'VALUE_TYPE', path: 'by' }]);
    const { by: _b, ...noBy } = T1;
    void _b;
    expect(e(noBy)).toEqual([{ code: 'MISSING_KEY', path: 'by' }]);
    const { rows: _r, ...noRows } = T1;
    void _r;
    expect(e(noRows)).toEqual([{ code: 'MISSING_KEY', path: 'rows' }]);
    expect(e({ ...T1, rows: [] })).toEqual([{ code: 'DIM_COUNT', path: 'rows' }]);
    expect(e({ ...T1, rows: 'ADSL.SEX' })).toEqual([{ code: 'DIM_COUNT', path: 'rows' }]);
    expect(e({ ...T1, rows: Array.from({ length: 51 }, () => 'ADSL.SEX') })).toEqual([
      { code: 'DIM_COUNT', path: 'rows' },
    ]);
    expect(e({ ...T1, rows: ['ADSL.SEX', 'ADSL.AGE', 'ADSL.SEX'] })).toEqual([
      { code: 'DIM_COUNT', path: 'rows[2]' },
    ]);
    expect(e({ ...T1, by: 'ADSL.AGE' })).toEqual([{ code: 'DIM_KIND', path: 'by' }]);
    expect(e({ ...T1, rows: ['ADSL.RANDDT'] })).toEqual([{ code: 'DIM_KIND', path: 'rows[0]' }]);
    expect(e({ ...T1, rows: ['ADAE.AEDECOD'] })).toEqual([
      { code: 'RECORD_FIELD', path: 'rows[0]' },
    ]);
    expect(e({ ...T1, by: 'ADAE.AEDECOD' })).toEqual([{ code: 'RECORD_FIELD', path: 'by' }]);
    expect(e({ ...T1, rows: ['NOPE'] })).toEqual([{ code: 'UNKNOWN_FIELD', path: 'rows[0]' }]);
    expect(e({ ...T1, extra: 1 })).toEqual([{ code: 'UNKNOWN_KEY', path: 'extra' }]);
  });
  it('the canonical form keeps the order of rows', () => {
    const a = canonicalizeRequest({ rows: T1.rows, by: T1.by, group: ITT, type: 'table1', v: 1 });
    const b = canonicalizeRequest(T1);
    expect(a).toEqual(b);
    const c = canonicalizeRequest({ ...T1, rows: [...T1.rows].reverse() });
    expect(a.ok && c.ok && a.key !== c.key).toBe(true);
  });
});
