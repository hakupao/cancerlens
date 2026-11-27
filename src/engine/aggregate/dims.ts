/**
 * Dimensions: how the values of one field are split into buckets, the bucket of each value, and
 * the condition (§1 grammar) that selects exactly one bucket.
 */
import { daysToIso, isoToDays } from '../../pipeline/sdtm/dates.ts';
import type { Value } from '../fields.ts';
import type { FieldInfo } from '../query/catalog.ts';
import { INTERVALS, nextStart, periodCount, periodStart } from './calendar.ts';
import { compareValues, finite, has, isObj, join, show, zero, type Ctx } from './ctx.ts';
import { REQUEST_LIMITS, type Interval, type Key, type RequestErrorCode } from './types.ts';

type Cell = Value | undefined;

interface Common {
  f: FieldInfo;
  level: 'subject' | 'record';
  empty: boolean;
  missing: boolean;
}

export type DimSpec = Common &
  (
    | { t: 'value' } // category, ordinal, flag
    | { t: 'width'; width: number; origin: number; scale: number }
    | { t: 'breaks'; breaks: number[] }
    | { t: 'date'; interval: Interval }
  );

const VALUE_KEYS = new Set(['field', 'empty', 'missing']);
const NUMBER_KEYS = new Set(['field', 'bins', 'empty', 'missing']);
const DATE_KEYS = new Set(['field', 'interval', 'empty', 'missing']);

const missingValue = (v: Cell) => v === null || v === undefined;

function compileBins(ctx: Ctx, raw: unknown, path: string) {
  if (!isObj(raw)) return ctx.err('BINS', path, 'bins is { width, origin? } or { breaks }');
  const w = has(raw, 'width');
  const b = has(raw, 'breaks');
  if (w === b) return ctx.err('BINS', path, 'bins has exactly one of width, breaks');
  if (w) {
    ctx.unknownKeys(raw, new Set(['width', 'origin']), path);
    const width = raw['width'];
    const origin = has(raw, 'origin') ? raw['origin'] : 0;
    if (!finite(width) || width <= 0)
      return ctx.err('BINS', join(path, 'width'), 'width is a finite number above 0');
    if (!finite(origin)) return ctx.err('BINS', join(path, 'origin'), 'origin is a finite number');
    return { t: 'width' as const, width, origin: zero(origin), scale: scaleOf(width) };
  }
  ctx.unknownKeys(raw, new Set(['breaks']), path);
  const list = raw['breaks'];
  const p = join(path, 'breaks');
  if (!Array.isArray(list)) return ctx.err('BINS', p, 'breaks is a list of numbers');
  const len = list.length; // read once: a Proxy must not make this loop
  if (len < 2 || len > REQUEST_LIMITS.breaks)
    return ctx.err('BINS', p, `breaks has 2 to ${REQUEST_LIMITS.breaks} numbers`);
  const breaks: number[] = [];
  for (let i = 0; i < len; i++) {
    const v: unknown = list[i];
    if (!finite(v))
      return ctx.err('BINS', `${p}[${i}]`, `breaks are finite numbers, got ${show(v)}`);
    if (i > 0 && v <= breaks[i - 1]!)
      return ctx.err('BINS', `${p}[${i}]`, 'breaks increase strictly');
    breaks.push(zero(v));
  }
  return { t: 'breaks' as const, breaks };
}

/** A dimension `{ field, bins?, interval?, empty?, missing? }` read from units of `source`
 * (null: the subject dataset). */
export function compileDim(
  ctx: Ctx,
  raw: unknown,
  path: string,
  source: string | null,
): DimSpec | null {
  if (!isObj(raw)) return ctx.err('NODE_SHAPE', path, 'a dimension is { field, ... }');
  if (!has(raw, 'field'))
    return ctx.err('MISSING_KEY', join(path, 'field'), 'a dimension needs field');
  const f = ctx.field(raw['field'], join(path, 'field'));
  if (!f || !ctx.level(f, source, join(path, 'field'))) return null;
  const common: Common = {
    f,
    level: f.table === null ? 'subject' : 'record',
    empty: ctx.flag(raw, 'empty', path),
    missing: ctx.flag(raw, 'missing', path),
  };
  let spec: DimSpec | null;
  if (f.kind === 'number') {
    if (!has(raw, 'bins'))
      spec = ctx.err('MISSING_KEY', join(path, 'bins'), `${f.id} is a number: give bins`);
    else {
      const b = compileBins(ctx, raw['bins'], join(path, 'bins'));
      spec = b && { ...common, ...b };
    }
  } else if (f.kind === 'date') {
    const iv = raw['interval'];
    if (!has(raw, 'interval'))
      spec = ctx.err('MISSING_KEY', join(path, 'interval'), `${f.id} is a date: give interval`);
    else if (typeof iv !== 'string' || !INTERVALS.includes(iv as Interval))
      spec = ctx.err(
        'INTERVAL',
        join(path, 'interval'),
        `interval is one of ${INTERVALS.join(', ')}`,
      );
    else spec = { ...common, t: 'date', interval: iv as Interval };
  } else spec = { ...common, t: 'value' };
  ctx.unknownKeys(
    raw,
    f.kind === 'number' ? NUMBER_KEYS : f.kind === 'date' ? DATE_KEYS : VALUE_KEYS,
    path,
  );
  return spec;
}

/** The canonical form of a dimension: every option written out, keys in alphabetical order. */
export function dimForm(d: DimSpec): unknown {
  const bins =
    d.t === 'width'
      ? { bins: { origin: d.origin, width: d.width } }
      : d.t === 'breaks'
        ? { bins: { breaks: d.breaks } }
        : {};
  return {
    ...bins,
    empty: d.empty,
    field: d.f.id,
    ...(d.t === 'date' ? { interval: d.interval } : {}),
    missing: d.missing,
  };
}

/** One bucket of an axis, before counting. `role` decides when it is returned. */
export interface AxisBucket {
  key: Key;
  role: 'regular' | 'extra' | 'overflow' | 'missing';
  min?: number | null;
  max?: number | null;
  minIncluded?: boolean;
  maxIncluded?: boolean;
  from?: string;
  to?: string;
}

export interface Axis {
  buckets: AxisBucket[];
  /** Index into `buckets` of a value. Every value has one. */
  index(v: Cell): number;
}

export type AxisResult = { axis: Axis } | { code: RequestErrorCode; message: string };

const tooMany = (n: number): AxisResult => ({
  code: 'TOO_MANY_BUCKETS',
  message: `${n} buckets; at most ${REQUEST_LIMITS.buckets}`,
});

/** Largest j with edges[j] <= v (edges ascending, edges[0] <= v). */
function floorIndex(edges: readonly number[], v: number): number {
  let lo = 0;
  let hi = edges.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (edges[mid]! <= v) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The value of bin k's lower edge: the one formula used for bounds, buckets and conditions. */
export function edge(d: { width: number; origin: number; scale: number }, k: number): number {
  const x = d.origin + k * d.width;
  return d.scale ? zero(Math.round(x * d.scale) / d.scale) : x;
}

/**
 * Edges are rounded to the nearest multiple of 1 / scale, the largest power of ten at most
 * width / 1e9, so that decimal widths give decimal edges (3 * 0.1 is 0.30000000000000004; its
 * edge is 0.3). 0 (no rounding) for a width of 1e9 or more. Powers of ten by repeated exact
 * multiplication, not Math.log10, whose last bit may differ between engines.
 */
function scaleOf(width: number): number {
  if (width >= 1e9) return 0;
  let s = 1;
  while (width * s < 1e9) s *= 10;
  return s;
}

function valueAxis(d: DimSpec, values: readonly Cell[]): AxisResult {
  const f = d.f;
  const buckets: AxisBucket[] = [];
  const at = new Map<Value, number>();
  const listed: readonly Value[] = f.kind === 'flag' ? ['Y', 'N'] : (f.values ?? []);
  for (const v of listed) {
    at.set(v, buckets.length);
    buckets.push({ key: v, role: 'regular' });
  }
  // Y / null flag: null is the "no". Its literal "N", if any, is the "no" as well, as for the
  // condition `is "N"` (§1.3), so the N bucket and its condition select the same subjects.
  const asNo = f.kind === 'flag' && f.no === null;
  const seen = new Set<Value>();
  for (const v of values) if (!missingValue(v) && !at.has(v!)) seen.add(v!);
  const extra = [...seen].sort(compareValues);
  for (const v of extra) {
    at.set(v, buckets.length);
    buckets.push({ key: v, role: f.values === null && f.kind !== 'flag' ? 'regular' : 'extra' });
  }
  const miss = asNo ? at.get('N')! : buckets.length;
  if (!asNo) buckets.push({ key: null, role: 'missing' });
  if (buckets.length > REQUEST_LIMITS.buckets) return tooMany(buckets.length);
  return { axis: { buckets, index: (v) => (missingValue(v) ? miss : at.get(v!)!) } };
}

function widthAxis(d: DimSpec & { t: 'width' }, values: readonly Cell[]): AxisResult {
  let vmin = Infinity;
  let vmax = -Infinity;
  for (const v of values)
    if (typeof v === 'number') {
      if (v < vmin) vmin = v;
      if (v > vmax) vmax = v;
    }
  const buckets: AxisBucket[] = [];
  let edges: number[] = [];
  let first = 0;
  if (vmin <= vmax) {
    // One spare bin on each side absorbs rounding in the division; the edges decide.
    const lo = Math.floor((vmin - d.origin) / d.width) - 1;
    const hi = Math.floor((vmax - d.origin) / d.width) + 1;
    const span = hi - lo + 1;
    if (!Number.isFinite(span) || span > REQUEST_LIMITS.buckets + 2) return tooMany(span);
    // Bin numbers are keys: they must be exact integers.
    if (!Number.isSafeInteger(lo) || !Number.isSafeInteger(hi + 1))
      return { code: 'BINS', message: 'the values are too far from origin for this width' };
    for (let j = 0; j <= span; j++) edges.push(edge(d, lo + j));
    for (let j = 1; j < edges.length; j++)
      if (!(edges[j]! > edges[j - 1]!))
        return { code: 'BINS', message: 'width is too small for the values: bins do not separate' };
    if (!(edges[0]! <= vmin) || !(vmax < edges[edges.length - 1]!))
      return { code: 'BINS', message: 'width is too small for the values' };
    const a = floorIndex(edges, vmin);
    const b = floorIndex(edges, vmax);
    if (b - a + 2 > REQUEST_LIMITS.buckets) return tooMany(b - a + 2);
    for (let j = a; j <= b; j++)
      buckets.push({
        key: lo + j,
        role: 'regular',
        min: edges[j]!,
        max: edges[j + 1]!,
        minIncluded: true,
        maxIncluded: false,
      });
    first = a;
    edges = edges.slice(0, b + 2);
  }
  const miss = buckets.length;
  buckets.push({ key: null, role: 'missing' });
  return {
    axis: {
      buckets,
      index: (v) => (typeof v === 'number' ? floorIndex(edges, v) - first : miss),
    },
  };
}

function breaksAxis(d: DimSpec & { t: 'breaks' }): AxisResult {
  const b = d.breaks;
  const last = b.length - 1;
  const buckets: AxisBucket[] = [
    {
      key: 'below',
      role: 'overflow',
      min: null,
      max: b[0]!,
      minIncluded: false,
      maxIncluded: false,
    },
  ];
  for (let i = 0; i < last; i++)
    buckets.push({
      key: i,
      role: 'regular',
      min: b[i]!,
      max: b[i + 1]!,
      minIncluded: true,
      maxIncluded: i === last - 1,
    });
  buckets.push({
    key: 'above',
    role: 'overflow',
    min: b[last]!,
    max: null,
    minIncluded: false,
    maxIncluded: false,
  });
  buckets.push({ key: null, role: 'missing' });
  if (buckets.length > REQUEST_LIMITS.buckets) return tooMany(buckets.length);
  const index = (v: Cell) => {
    if (typeof v !== 'number') return last + 2;
    if (v < b[0]!) return 0;
    if (v > b[last]!) return last + 1;
    return Math.min(floorIndex(b, v), last - 1) + 1;
  };
  return { axis: { buckets, index } };
}

function dateAxis(d: DimSpec & { t: 'date' }, values: readonly Cell[]): AxisResult {
  let dmin = Infinity;
  let dmax = -Infinity;
  for (const v of values)
    if (typeof v === 'number') {
      if (v < dmin) dmin = v;
      if (v > dmax) dmax = v;
    }
  const buckets: AxisBucket[] = [];
  const starts: number[] = [];
  if (dmin <= dmax) {
    const a = periodStart(d.interval, Math.floor(dmin));
    const b = periodStart(d.interval, Math.floor(dmax));
    const n = periodCount(d.interval, a, b);
    if (n + 1 > REQUEST_LIMITS.buckets) return tooMany(n + 1);
    for (let s = a; s <= b; s = nextStart(d.interval, s)) {
      starts.push(s);
      const iso = daysToIso(s);
      buckets.push({
        key: iso,
        role: 'regular',
        from: iso,
        to: daysToIso(nextStart(d.interval, s) - 1),
      });
    }
  }
  const miss = buckets.length;
  buckets.push({ key: null, role: 'missing' });
  return {
    axis: {
      buckets,
      index: (v) => (typeof v === 'number' ? floorIndex(starts, Math.floor(v)) : miss),
    },
  };
}

/** The axis of a dimension over the values that define it. */
export function buildAxis(d: DimSpec, values: readonly Cell[]): AxisResult {
  switch (d.t) {
    case 'value':
      return valueAxis(d, values);
    case 'width':
      return widthAxis(d, values);
    case 'breaks':
      return breaksAxis(d);
    case 'date':
      return dateAxis(d, values);
  }
}

/**
 * The leaves (to be joined by `and`) that select bucket `key` of a dimension, or an error
 * message when no bucket of this dimension has that key.
 */
export function keyCondition(d: DimSpec, key: unknown): { leaves: unknown[] } | { error: string } {
  const f = d.f.id;
  const bad = { error: `no bucket of ${f} has the key ${JSON.stringify(key) ?? typeof key}` };
  if (key === null) {
    if (d.f.kind === 'flag' && d.f.no === null) return bad; // null is the "no": bucket "N"
    return { leaves: [{ field: f, op: 'isMissing' }] };
  }
  switch (d.t) {
    case 'value': {
      if (d.f.kind === 'flag')
        return key === 'Y' || key === 'N' ? { leaves: [{ field: f, op: 'is', value: key }] } : bad;
      const type = d.f.type;
      const okType = type === 'number' ? finite(key) : typeof key === 'string';
      if (!okType || (d.f.rank && !d.f.rank.has(key as Value))) return bad;
      return { leaves: [{ field: f, op: 'in', value: [key] }] };
    }
    case 'width': {
      if (typeof key !== 'number' || !Number.isSafeInteger(key)) return bad;
      const a = edge(d, key);
      const b = edge(d, key + 1);
      if (!Number.isFinite(a) || !Number.isFinite(b) || !(b > a)) return bad;
      return {
        leaves: [
          { field: f, op: 'between', value: { min: a } },
          { field: f, op: 'lt', value: b },
        ],
      };
    }
    case 'breaks': {
      const br = d.breaks;
      const last = br.length - 1;
      if (key === 'below') return { leaves: [{ field: f, op: 'lt', value: br[0] }] };
      if (key === 'above') return { leaves: [{ field: f, op: 'gt', value: br[last] }] };
      if (typeof key !== 'number' || !Number.isInteger(key) || key < 0 || key >= last) return bad;
      if (key === last - 1)
        return { leaves: [{ field: f, op: 'between', value: { min: br[key], max: br[last] } }] };
      return {
        leaves: [
          { field: f, op: 'between', value: { min: br[key] } },
          { field: f, op: 'lt', value: br[key + 1] },
        ],
      };
    }
    case 'date': {
      const day = isoToDays(key);
      if (day === null || periodStart(d.interval, day) !== day) return bad;
      const to = daysToIso(nextStart(d.interval, day) - 1);
      return { leaves: [{ field: f, op: 'between', value: { min: key, max: to } }] };
    }
  }
}
