import { describe, expect, it } from 'vitest';
import { validate } from '../../engine/query/index.ts';
import { brushCondition, recordDataset, type BrushField } from './brush.ts';
import type { DistBucket } from './distribution.ts';

const b = (key: DistBucket['key'], extra: Partial<DistBucket> = {}): DistBucket => ({
  key,
  count: 1,
  subjects: 1,
  ...extra,
});
const ECOG: BrushField = { id: 'ADSL.ECOGBL', kind: 'ordinal', dataset: null };
const ecog = [0, 1, 2, 3, 4].map((k) => b(k)).concat(b(null));
const AGE: BrushField = { id: 'ADSL.AGE', kind: 'number', dataset: null };
const age = [6, 7, 8]
  .map((k) => b(k, { min: k * 10, max: k * 10 + 10 }))
  .concat(b(null, { min: undefined, max: undefined }));
const RAND: BrushField = { id: 'ADSL.RANDDT', kind: 'date', dataset: null };
const rand = [
  b('2023-01-01', { from: '2023-01-01', to: '2023-03-31' }),
  b('2023-04-01', { from: '2023-04-01', to: '2023-06-30' }),
  b('2023-07-01', { from: '2023-07-01', to: '2023-09-30' }),
  b(null),
];
const group = (where: unknown) => ({ v: 1, population: 'ITT', where });
const ok = (r: ReturnType<typeof brushCondition>) => {
  if (!r.ok) throw new Error(r.reason);
  expect(validate(group(r.condition))).toEqual([]);
  return r.condition;
};

describe('a selection becomes a condition', () => {
  it('category / ordinal: in [values], in bucket order', () => {
    expect(ok(brushCondition(ECOG, ecog, [1, 0]))).toEqual({
      and: [{ field: 'ADSL.ECOGBL', op: 'in', value: [0, 1] }],
    });
    expect(ok(brushCondition(ECOG, ecog, [3]))).toEqual({
      and: [{ field: 'ADSL.ECOGBL', op: 'in', value: [3] }],
    });
  });
  it('the missing bucket alone: isMissing; with values: or [values, isMissing]', () => {
    expect(ok(brushCondition(ECOG, ecog, [null]))).toEqual({
      and: [{ field: 'ADSL.ECOGBL', op: 'isMissing' }],
    });
    expect(ok(brushCondition(ECOG, ecog, [null, 2]))).toEqual({
      or: [
        { and: [{ field: 'ADSL.ECOGBL', op: 'in', value: [2] }] },
        { field: 'ADSL.ECOGBL', op: 'isMissing' },
      ],
    });
  });
  it('number: adjacent bins, from the first lower edge to the last upper edge (engine bounds)', () => {
    expect(ok(brushCondition(AGE, age, [7]))).toEqual({
      and: [
        { field: 'ADSL.AGE', op: 'between', value: { min: 70 } },
        { field: 'ADSL.AGE', op: 'lt', value: 80 },
      ],
    });
    expect(ok(brushCondition(AGE, age, [8, 6, 7]))).toEqual({
      and: [
        { field: 'ADSL.AGE', op: 'between', value: { min: 60 } },
        { field: 'ADSL.AGE', op: 'lt', value: 90 },
      ],
    });
    // the bounds are the buckets', not recomputed from the key
    const odd = [b(3, { min: 0.30000000000000004, max: 0.4 }), b(null)];
    expect(brushCondition(AGE, odd, [3])).toEqual({
      ok: true,
      condition: {
        and: [
          { field: 'ADSL.AGE', op: 'between', value: { min: 0.30000000000000004 } },
          { field: 'ADSL.AGE', op: 'lt', value: 0.4 },
        ],
      },
    });
    expect(brushCondition(AGE, age, [6, 8])).toEqual({ ok: false, reason: 'gap' });
  });
  it('date: adjacent periods, between the first from and the last to', () => {
    expect(ok(brushCondition(RAND, rand, ['2023-04-01', '2023-07-01']))).toEqual({
      and: [
        { field: 'ADSL.RANDDT', op: 'between', value: { min: '2023-04-01', max: '2023-09-30' } },
      ],
    });
    expect(brushCondition(RAND, rand, ['2023-01-01', '2023-07-01'])).toEqual({
      ok: false,
      reason: 'gap',
    });
    expect(ok(brushCondition(RAND, rand, ['2023-01-01', null]))).toEqual({
      or: [
        {
          and: [
            {
              field: 'ADSL.RANDDT',
              op: 'between',
              value: { min: '2023-01-01', max: '2023-03-31' },
            },
          ],
        },
        { field: 'ADSL.RANDDT', op: 'isMissing' },
      ],
    });
  });
  it('flags: is "Y" / is "N"; both of a Y / N flag: notMissing; both of a Y / null flag: none', () => {
    const ITT: BrushField = { id: 'ADSL.ITTFL', kind: 'flag', dataset: null };
    const yn = [b('Y'), b('N'), b(null)];
    expect(ok(brushCondition(ITT, yn, ['Y']))).toEqual({
      and: [{ field: 'ADSL.ITTFL', op: 'is', value: 'Y' }],
    });
    expect(ok(brushCondition(ITT, yn, ['N']))).toEqual({
      and: [{ field: 'ADSL.ITTFL', op: 'is', value: 'N' }],
    });
    expect(ok(brushCondition(ITT, yn, ['Y', 'N']))).toEqual({
      and: [{ field: 'ADSL.ITTFL', op: 'notMissing' }],
    });
    expect(brushCondition(ITT, yn, ['Y', 'N', null])).toEqual({ ok: false, reason: 'all' });
    const DTH: BrushField = { id: 'ADSL.DTHFL', kind: 'flag', dataset: null };
    expect(brushCondition(DTH, [b('Y'), b('N')], ['N', 'Y'])).toEqual({
      ok: false,
      reason: 'all',
    });
    expect(ok(brushCondition(DTH, [b('Y'), b('N')], ['N']))).toEqual({
      and: [{ field: 'ADSL.DTHFL', op: 'is', value: 'N' }],
    });
  });
  it('a record-level field: the whole condition in one exists on its dataset', () => {
    const GR: BrushField = { id: 'ADAE.ATOXGRN', kind: 'ordinal', dataset: 'ADAE' };
    const gr = [1, 2, 3, 4, 5].map((k) => b(k)).concat(b(null));
    expect(ok(brushCondition(GR, gr, [3, 4, 5]))).toEqual({
      and: [
        {
          exists: 'ADAE',
          where: { and: [{ field: 'ADAE.ATOXGRN', op: 'in', value: [3, 4, 5] }] },
        },
      ],
    });
    expect(ok(brushCondition(GR, gr, [5, null]))).toEqual({
      and: [
        {
          exists: 'ADAE',
          where: {
            or: [
              { and: [{ field: 'ADAE.ATOXGRN', op: 'in', value: [5] }] },
              { field: 'ADAE.ATOXGRN', op: 'isMissing' },
            ],
          },
        },
      ],
    });
  });
  it('nothing, everything or an unknown key: no condition', () => {
    expect(brushCondition(ECOG, ecog, [])).toEqual({ ok: false, reason: 'none' });
    expect(brushCondition(ECOG, ecog, [0, 1, 2, 3, 4, null])).toEqual({
      ok: false,
      reason: 'all',
    });
    expect(brushCondition(ECOG, ecog, [9])).toEqual({ ok: false, reason: 'bucket' });
    // every value but not the missing bucket is a condition
    expect(ok(brushCondition(ECOG, ecog, [0, 1, 2, 3, 4]))).toEqual({
      and: [{ field: 'ADSL.ECOGBL', op: 'in', value: [0, 1, 2, 3, 4] }],
    });
  });
});

describe('an ADSL field is subject-level wherever its column is shown', () => {
  it('the dataset comes from the registry, not from the table', () => {
    expect(recordDataset('ADSL.SEX')).toBeNull();
    expect(recordDataset('ADSL.PRIMSITE')).toBeNull();
    expect(recordDataset('ADAE.ATOXGRN')).toBe('ADAE');
    expect(recordDataset('ADTTE.AVAL')).toBe('ADTTE');
  });
  it('a joined ADSL column on ADAE: a plain leaf on ADSL, no exists', () => {
    const sex = [
      { key: 'F', count: 900, subjects: 200 },
      { key: 'M', count: 1100, subjects: 250 },
    ];
    const r = brushCondition(
      { id: 'ADSL.SEX', kind: 'category', dataset: recordDataset('ADSL.SEX') },
      sex,
      ['F'],
    );
    expect(r).toEqual({
      ok: true,
      condition: { and: [{ field: 'ADSL.SEX', op: 'in', value: ['F'] }] },
    });
    expect(JSON.stringify(r)).not.toContain('exists');
  });
});
