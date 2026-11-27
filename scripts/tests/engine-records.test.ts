import { describe, expect, it } from 'vitest';
import { evaluate, matchRecords, prepare, type QueryError } from '../../src/engine/index.ts';
import { runPipeline } from '../../src/pipeline/index.ts';
import { engineFixture } from '../lib/engine-fixture.ts';

/**
 * matchRecords: the records of one dataset that satisfy a record-level condition, by the same
 * compiler and evaluator as exists. Fixture rows are listed in engine-fixture.ts (ADAE row 12 is
 * the record of T99, a subject not in ADSL).
 */
const P = prepare(engineFixture());
const codes = (errors: QueryError[]) => errors.map(({ code, path }) => ({ code, path }));
const rec = (dataset: unknown, where: unknown) => {
  const r = matchRecords(P, dataset, where);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.records;
};
const DIARRHOEA = { field: 'ADAE.AEDECOD', op: 'in', value: ['Diarrhoea'] };

describe('matchRecords on the fixture', () => {
  it('row indexes in dataset order; the record of a subject not in ADSL is left out', () => {
    expect(rec('ADAE', DIARRHOEA)).toEqual([0, 2, 3, 5, 8, 9]);
  });
  it('an empty and matches every record of a known subject, an empty or none', () => {
    expect(rec('ADAE', { and: [] })).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(rec('ADAE', { or: [] })).toEqual([]);
  });
  it('not is the complement among records; a missing grade fails a comparison', () => {
    expect(rec('ADAE', { field: 'ADAE.ATOXGRN', op: 'between', value: { min: 3 } })).toEqual([
      1, 2, 3, 6, 7, 9,
    ]);
    expect(
      rec('ADAE', { not: { field: 'ADAE.ATOXGRN', op: 'between', value: { min: 3 } } }),
    ).toEqual([0, 4, 5, 8, 10, 11]);
  });
  it('Y / null flag: is N matches null', () => {
    expect(rec('ADAE', { field: 'ADAE.TRTEMFL', op: 'is', value: 'N' })).toEqual([6]);
  });
  it('errors: a dataset with one record per subject, an unknown one, a field of another dataset', () => {
    const bad = (d: unknown, w: unknown) => {
      const r = matchRecords(P, d, w);
      return r.ok ? [] : codes(r.errors);
    };
    expect(bad('ADSL', DIARRHOEA)).toEqual([{ code: 'EXISTS_DATASET', path: 'dataset' }]);
    expect(bad('toString', DIARRHOEA)).toEqual([{ code: 'EXISTS_DATASET', path: 'dataset' }]);
    expect(bad(5, DIARRHOEA)).toEqual([{ code: 'EXISTS_DATASET', path: 'dataset' }]);
    expect(bad('ADRS', DIARRHOEA)).toEqual([{ code: 'FIELD_DATASET', path: 'where.field' }]);
    expect(bad('ADAE', { field: 'ADSL.AGE', op: 'gt', value: 1 })).toEqual([
      { code: 'FIELD_DATASET', path: 'where.field' },
    ]);
    expect(bad('ADAE', undefined)).toEqual([{ code: 'NODE_SHAPE', path: 'where' }]);
  });
});

describe('matchRecords on seed 1 agrees with the records count of exists', () => {
  const { adam } = runPipeline(1);
  const FULL = prepare(adam);
  const CASES: [string, unknown][] = [
    ['ADAE', { and: [DIARRHOEA, { field: 'ADAE.ATOXGRN', op: 'between', value: { min: 3 } }] }],
    ['ADAE', { field: 'ADAE.AESER', op: 'is', value: 'Y' }],
    [
      'ADRS',
      {
        and: [
          { field: 'ADRS.PARAMCD', op: 'in', value: ['OVR'] },
          { field: 'ADRS.AVALC', op: 'in', value: ['PR', 'CR'] },
        ],
      },
    ],
    ['ADTR', { field: 'ADTR.PCHG', op: 'between', value: { max: -30 } }],
    ['ADTTE', { not: { field: 'ADTTE.CNSR', op: 'in', value: [1] } }],
    ['ADAE', { and: [] }],
  ];
  for (const [d, where] of CASES)
    it(`${d}: ${JSON.stringify(where).slice(0, 80)}`, () => {
      const r = matchRecords(FULL, d, where);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const e = evaluate(FULL, { v: 1, population: 'SCREENED', where: { exists: d, where } });
      expect(e.ok && e.nodes[0]!.records).toBe(r.records.length);
      // A plain count of the rows: matchRecords is ascending and within the dataset.
      const rows = adam.datasets[d]!;
      expect(
        r.records.every((i, k) => i >= 0 && i < rows.length && (k === 0 || i > r.records[k - 1]!)),
      ).toBe(true);
    });
});
