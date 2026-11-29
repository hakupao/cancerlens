import { describe, expect, it } from 'vitest';
import { isoToDays } from '../../pipeline/sdtm/dates.ts';
import type { Group } from '../../engine/query/index.ts';
import type { ColumnMeta } from './columns.ts';
import {
  ALL_SCREENED,
  binCount,
  binWidth,
  columnRequest,
  dateInterval,
  headerGroup,
  MAX_BINS,
  periodCount,
  readDist,
} from './distribution.ts';

const day = (iso: string) => isoToDays(iso)!;
const col = (over: Partial<ColumnMeta>): ColumnMeta =>
  ({
    id: 'ADSL.X',
    layer: 'adam',
    table: 'ADSL',
    name: 'X',
    registered: 'ADSL.X',
    kind: 'category',
    values: ['A', 'B'],
    nullIsNo: false,
    ...over,
  }) as ColumnMeta;

describe('bin width of a number column', () => {
  it('the smallest of 1, 2, 5 x 10^k with at most 20 bins of origin 0', () => {
    expect(binWidth(34, 86)).toBe(5); // 6..17: 12 bins; 2 would give 27
    expect(binWidth(1, 769)).toBe(50); // 0..15: 16 bins; 20 would give 39
    expect(binWidth(19, 275)).toBe(20);
    expect(binWidth(-100, 36.6)).toBe(10);
    expect(binWidth(-100, 100)).toBe(20); // -5..5: 11 bins; 10 gives 21
    expect(binWidth(-23, 760)).toBe(50);
    expect(binWidth(0, 19)).toBe(1); // exactly 20 bins
    expect(binWidth(0, 20)).toBe(2); // 21 bins at width 1
  });
  it('whole numbers only: never below 1 (METORGN 1-4: four bins of 1)', () => {
    expect(binWidth(1, 4, true)).toBe(1);
    expect(binCount(1, 4, 1)).toBe(4);
    expect(binWidth(0, 3, true)).toBe(1);
  });
  it('with decimals: no lower bound (0.05-0.93: bins of 0.05; 0.001-0.004: bins of 0.0002)', () => {
    expect(binWidth(0.05, 0.93, false)).toBe(0.05);
    expect(binCount(0.05, 0.93, 0.05)).toBe(18);
    expect(binWidth(0.001, 0.004, false)).toBe(0.0002);
    expect(binCount(0.001, 0.004, 0.0001)).toBeGreaterThan(20);
    expect(binWidth(-100, 36.6, false)).toBe(10);
  });
  it('one value: width 1, one bin', () => {
    expect(binWidth(7, 7, true)).toBe(1);
    expect(binWidth(0.25, 0.25, false)).toBe(1);
  });
  it('the count is the engine rule: floor(max / w) - floor(min / w) + 1, at most MAX_BINS', () => {
    for (const [a, b] of [
      [3, 999],
      [-7, 7],
      [0, 1e6],
      [-1234.5, 99],
    ] as const) {
      const w = binWidth(a, b);
      expect(binCount(a, b, w)).toBeLessThanOrEqual(MAX_BINS);
      const smaller = [1, 2, 5].flatMap((m) => [m, m * 10, m * 100, m * 1000, m * 10000]);
      for (const s of smaller.filter((x) => x < w)) expect(binCount(a, b, s)).toBeGreaterThan(20);
    }
  });
});

describe('interval of a date column', () => {
  it('the finest of month, quarter, year with at most 24 periods', () => {
    expect(dateInterval(day('2022-09-12'), day('2024-03-01'))).toBe('month'); // 19 months
    expect(periodCount(day('2022-09-12'), day('2024-08-31'), 'month')).toBe(24);
    expect(dateInterval(day('2022-09-12'), day('2024-08-31'))).toBe('month');
    expect(dateInterval(day('2022-09-12'), day('2024-09-01'))).toBe('quarter'); // 25 months
    expect(periodCount(day('2017-01-15'), day('2024-02-01'), 'quarter')).toBe(29);
    expect(dateInterval(day('2017-01-15'), day('2024-02-01'))).toBe('year');
    expect(dateInterval(day('1990-01-01'), day('2024-02-01'))).toBe('year');
  });
});

describe('the group of the rows shown', () => {
  const g: Group = { v: 1, population: 'ITT', where: { and: [] } };
  it('current group, all records, one subject', () => {
    expect(headerGroup({ kind: 'group', group: g })).toBe(g);
    expect(headerGroup({ kind: 'all' })).toEqual({
      v: 1,
      population: 'SCREENED',
      where: { and: [] },
    });
    expect(headerGroup({ kind: 'subject', usubjid: 'S-1' })).toEqual({
      v: 1,
      population: 'SCREENED',
      where: { field: 'ADSL.USUBJID', op: 'in', value: ['S-1'] },
    });
    expect(ALL_SCREENED.population).toBe('SCREENED');
  });
});

describe('the request of a column', () => {
  const g: Group = { v: 1, population: 'ITT', where: { and: [] } };
  it('ADSL counts subjects, a record-level dataset records', () => {
    expect(columnRequest(col({}), g, null)).toEqual({
      v: 1,
      type: 'aggregate',
      group: g,
      source: 'ADSL',
      by: [{ field: 'ADSL.X' }],
      metric: { count: 'subjects' },
    });
    const r = columnRequest(
      col({ table: 'ADAE', registered: 'ADAE.ATOXGRN', kind: 'ordinal' }),
      g,
      null,
    );
    expect(r?.source).toBe('ADAE');
    expect(r?.metric).toEqual({ count: 'records' });
  });
  it('numbers: bins from the extent; dates: the interval', () => {
    expect(
      columnRequest(col({ kind: 'number' }), g, { min: 34, max: 86, integers: true })?.by,
    ).toEqual([{ field: 'ADSL.X', bins: { width: 5 } }]);
    expect(
      columnRequest(col({ kind: 'date' }), g, {
        min: day('2023-01-01'),
        max: day('2023-05-01'),
        integers: true,
      })?.by,
    ).toEqual([{ field: 'ADSL.X', interval: 'month' }]);
  });
  it('no request for an unregistered column or USUBJID', () => {
    expect(columnRequest(col({ registered: null }), g, null)).toBeNull();
    expect(columnRequest(col({ name: 'USUBJID', registered: 'ADSL.USUBJID' }), g, null)).toBeNull();
  });
});

describe('reading a result', () => {
  const g2: Group = { v: 1, population: 'ITT', where: { and: [] } };
  const result = (buckets: unknown[], total: number) =>
    ({
      ok: true,
      type: 'aggregate',
      dims: [{ field: 'ADSL.X', kind: 'category', level: 'subject', buckets }],
      total: { subjects: total, value: total },
    }) as never;
  it('missing from the missing bucket; values with units; bars or only their number', () => {
    const d = readDist(
      col({}),
      result(
        [
          { key: 'A', subjects: 3, value: 3 },
          { key: 'B', subjects: 0, value: 0 },
          { key: null, subjects: 2, value: 2 },
        ],
        5,
      ),
    )!;
    expect(d.missing).toBe(2);
    expect(d.units).toBe(5);
    expect(d.values).toBe(1);
    expect(d.chart).toBe('bars');
    const open = readDist(col({ values: null }), result([{ key: 'A', subjects: 1, value: 1 }], 1));
    expect(open?.chart).toBe('values');
    expect(open?.missing).toBe(0);
    const many = readDist(
      col({ values: Array.from({ length: 13 }, (_, i) => `v${i}`) }),
      result([], 0),
    );
    expect(many?.chart).toBe('values');
    const twelve = readDist(
      col({ values: Array.from({ length: 12 }, (_, i) => `v${i}`) }),
      result([], 0),
    );
    expect(twelve?.chart).toBe('bars');
  });
  it('a number column with every value missing: no extent, width 1, only the missing bucket', () => {
    expect(columnRequest(col({ kind: 'number' }), g2, null)?.by).toEqual([
      { field: 'ADSL.X', bins: { width: 1 } },
    ]);
    const d = readDist(col({ kind: 'number' }), result([{ key: null, subjects: 4, value: 4 }], 4))!;
    expect(d.buckets.filter((b) => b.key !== null)).toHaveLength(0);
    expect(d.missing).toBe(4);
  });
  it('an engine error is no distribution', () => {
    expect(readDist(col({}), { ok: false, errors: [] })).toBeNull();
  });
});
