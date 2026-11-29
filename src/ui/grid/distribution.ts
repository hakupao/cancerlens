/**
 * The column-header distributions of the data table: which aggregate request each column asks
 * the engine for (docs/request-protocol.md §2), and how the result is read back. Pure: no DOM,
 * no React. The interface computes no bucket, count or edge; it only chooses the request.
 *
 * - Only columns of the field registry (ADaM) have a distribution; USUBJID has none.
 * - category / ordinal / flag: one bucket per value, in the engine's order.
 * - number: equal-width bins with origin 0. The width depends only on the whole table's smallest
 *   and largest value, never on the rows shown, so bars keep their place between groups.
 * - date: periods of the finest interval (month, quarter, year) that gives the whole table at
 *   most 24 periods.
 * - "The whole table" of a column joined from ADSL is the whole of ADSL (model.ts `binExtent`),
 *   so its bins and periods are those of the same variable on the ADSL tab.
 * - The group sent with the request is the rows shown (`headerGroup`): the current group, every
 *   screened subject ("all records"), or the selected subject. ADSL counts subjects; the
 *   record-level datasets count records.
 */
import type {
  AggregateRequest,
  Bucket,
  Interval,
  Key,
  RunResult,
} from '../../engine/aggregate/index.ts';
import type { Group } from '../../engine/query/index.ts';
import { daysToIso } from '../../pipeline/sdtm/dates.ts';
import type { ColumnMeta } from './columns.ts';
import type { Extent } from './model.ts';

/** At most this many bins in a number column's histogram, over the whole table. */
export const MAX_BINS = 20;
/** At most this many periods in a date column's histogram, over the whole table. */
export const MAX_PERIODS = 24;
/** A closed category with more values than this gets no bars, only its number of values. */
export const MAX_BARS = 12;

/** Equal-width bins of origin 0 from `min` to `max`: floor(max / w) - floor(min / w) + 1. */
export const binCount = (min: number, max: number, width: number) =>
  Math.floor(max / width) - Math.floor(min / width) + 1;

/** The smallest power of ten tried for a column with decimals. */
const FINEST = -12;

/**
 * The bin width of a number column: the smallest of 1, 2, 5 × 10^k that gives the whole table at
 * most MAX_BINS bins. When every value of the whole table is a whole number, k ≥ 0 (a width is at
 * least 1, so small counts such as 1-4 get one bin per value); otherwise k has no lower bound
 * (in practice 10^-12). A table with one value has width 1.
 */
export function binWidth(min: number, max: number, integers = true): number {
  if (min === max) return 1;
  for (let k = integers ? 0 : FINEST; ; k++) {
    const p = k < 0 ? 1 / 10 ** -k : 10 ** k;
    for (const m of [1, 2, 5]) {
      const w = m * p;
      if (binCount(min, max, w) <= MAX_BINS || !Number.isFinite(w)) return w;
    }
  }
}

const INTERVALS: Interval[] = ['month', 'quarter', 'year'];
const months = (iv: Interval) => (iv === 'month' ? 1 : iv === 'quarter' ? 3 : 12);

/** Calendar month index (year × 12 + month - 1) of a day number (days since 1970-01-01). */
function monthIndex(day: number): number {
  const iso = daysToIso(Math.floor(day));
  return Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;
}

/** Periods of an interval from the period of `min` to that of `max` (days since 1970-01-01). */
export function periodCount(min: number, max: number, interval: Interval): number {
  const m = months(interval);
  return Math.floor(monthIndex(max) / m) - Math.floor(monthIndex(min) / m) + 1;
}

/** The finest of month, quarter, year that gives at most MAX_PERIODS periods; year otherwise. */
export function dateInterval(min: number, max: number): Interval {
  return INTERVALS.find((iv) => periodCount(min, max, iv) <= MAX_PERIODS) ?? 'year';
}

/** Which rows the page shows: the current group, every record, or one subject. */
export type HeaderScope =
  { kind: 'group'; group: Group } | { kind: 'all' } | { kind: 'subject'; usubjid: string };

/** Every screened subject: the rows of "all records". */
export const ALL_SCREENED: Group = { v: 1, population: 'SCREENED', where: { and: [] } };

/** The group whose units are the rows shown. */
export function headerGroup(s: HeaderScope): Group {
  if (s.kind === 'group') return s.group;
  if (s.kind === 'all') return ALL_SCREENED;
  return {
    v: 1,
    population: 'SCREENED',
    where: { field: 'ADSL.USUBJID', op: 'in', value: [s.usubjid] },
  };
}

/** Can this column have a distribution (and so a filter)? Registered, and not USUBJID. */
export const hasDistribution = (col: ColumnMeta): boolean =>
  col.registered !== null && col.name !== 'USUBJID';

/** The aggregate request of a column's header, or null when the column has none. `ext` is the
 * whole table's extent of the column, for numbers and dates (model.ts `binExtent`: for a joined
 * column, its variable's extent over the whole of ADSL). */
export function columnRequest(
  col: ColumnMeta,
  group: Group,
  ext: Extent | null,
): AggregateRequest | null {
  if (!hasDistribution(col)) return null;
  const field = col.registered!;
  const dim =
    col.kind === 'number'
      ? { field, bins: { width: ext ? binWidth(ext.min, ext.max, ext.integers) : 1 } }
      : col.kind === 'date'
        ? { field, interval: ext ? dateInterval(ext.min, ext.max) : 'year' }
        : { field };
  const subjects = col.table === 'ADSL';
  return {
    v: 1,
    type: 'aggregate',
    group,
    source: col.table,
    by: [dim],
    metric: { count: subjects ? 'subjects' : 'records' },
  } as AggregateRequest;
}

/** One bucket of a header: the engine's key and bounds, and its units (subjects or records). */
export interface DistBucket {
  key: Key;
  /** Units in the bucket: subjects (ADSL) or records. */
  count: number;
  /** Distinct subjects of those units. */
  subjects: number;
  min?: number | null;
  max?: number | null;
  from?: string;
  to?: string;
}

/** A column's distribution over the rows shown. */
export interface ColumnDist {
  field: string;
  kind: string;
  /** subject: ADSL; record: a record-level dataset. */
  level: 'subject' | 'record';
  /** Every bucket in the engine's order, the missing bucket (key null) last when there is one
   * (a flag that writes "no" as null has none). */
  buckets: DistBucket[];
  /** Units whose value is missing (the missing bucket; 0 when there is none). */
  missing: number;
  /** Every unit: the rows shown. */
  units: number;
  /** How the header draws it: bars, only the number of values, or nothing. */
  chart: 'bars' | 'values';
  /** Values with at least one unit (the missing bucket left out). */
  values: number;
}

/** Read a header's distribution out of the engine's result. */
export function readDist(col: ColumnMeta, result: RunResult): ColumnDist | null {
  if (!result.ok || result.type !== 'aggregate') return null;
  const dim = result.dims[0]!;
  const buckets = dim.buckets.map((b: Bucket): DistBucket => {
    const out: DistBucket = { key: b.key, count: b.value as number, subjects: b.subjects };
    if ('min' in b) out.min = b.min ?? null;
    if ('max' in b) out.max = b.max ?? null;
    if (b.from !== undefined) out.from = b.from;
    if (b.to !== undefined) out.to = b.to;
    return out;
  });
  const miss = buckets.find((b) => b.key === null);
  const open = col.kind === 'category' && col.values === null;
  const many = (col.values?.length ?? 0) > MAX_BARS;
  return {
    field: dim.field,
    kind: dim.kind,
    level: dim.level,
    buckets,
    missing: miss?.count ?? 0,
    units: result.total.value as number,
    chart: open || many ? 'values' : 'bars',
    values: buckets.filter((b) => b.key !== null && b.count > 0).length,
  };
}
