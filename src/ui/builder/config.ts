/**
 * The chart builder's configuration (pure, for the Charts and Dashboard pages only): the
 * aggregate request a reader can make with the builder's controls, the chart forms that can draw
 * it, and its address (`?src=…&d1=…`). docs/request-protocol.md §2.
 *
 * - A configuration is a source, up to two dimensions, a metric, a form and a direction. Its
 *   request (`toBody`) is an aggregate request without `group` (the site's current group is put
 *   in when it runs). `fromBody` reads back exactly the requests the controls can make, and
 *   nothing else (no record `where`, no `breaks`, `origin` or `empty`): the dashboard keeps only
 *   such requests, so "Open in Charts" always rebuilds the chart.
 * - `formsFor(body)` says, from the request alone (and the field registry), which forms can draw
 *   it and why the others cannot; it follows `charts/build/aggregate.ts` and `range.ts`.
 * - The address: no parameter is the default chart (`ARM_BY_BOR`, grouped, vertical); any value
 *   that cannot be read falls back to its default or is ignored. Nothing here throws.
 */
import { canonicalizeRequest, type Interval } from '../../engine/aggregate/index.ts';
import { FIELDS, type Kind } from '../../engine/fields.ts';
import type { Prepared } from '../../engine/query/index.ts';
import { binCount } from '../grid/distribution.ts';
import type { AggForm, Orientation } from '../charts/build/aggregate.ts';
import { ARM_BY_BOR } from '../pages/requests.ts';
import { compose, type Body } from '../views/registry.ts';

export type { AggForm, Orientation };

export const SOURCES = ['ADSL', 'ADAE', 'ADRS', 'ADTR', 'ADTTE'] as const;
export type Source = (typeof SOURCES)[number];
export const SUBJECTS: Source = 'ADSL';

export const FORMS: readonly AggForm[] = [
  'grouped',
  'stacked',
  'stacked100',
  'pie',
  'histogram',
  'line',
  'range',
];
export const INTERVALS: readonly Interval[] = ['week', 'month', 'quarter', 'year'];

export interface Dim {
  field: string;
  /** number: the bin width (undefined: not chosen yet, `resolveWidths` fills in the default). */
  width?: number;
  /** date: the period. */
  interval?: Interval;
  /** Show the missing bucket (false: `missing: false`). Always true for a flag without one. */
  missing: boolean;
}
export type Metric = { count: 'subjects' } | { count: 'records' } | { summary: string };
export interface Config {
  source: Source;
  d1: Dim | null;
  d2: Dim | null;
  metric: Metric;
  form: AggForm;
  orientation: Orientation;
}
export interface Draw {
  form: AggForm;
  orientation: Orientation;
}

// ---------- fields ----------

interface FieldFacts {
  id: string;
  /** null: subject level (ADSL or derived); else the record-level dataset. */
  table: string | null;
  kind: Kind;
  /** category / ordinal: a closed list (its length). */
  values: number | null;
  open: boolean;
  /** A flag that writes "no" as null has no missing bucket. */
  noMissing: boolean;
}
const FACTS = new Map<string, FieldFacts>();
for (const f of FIELDS.fields)
  FACTS.set(f.id, {
    id: f.id,
    table: f.dataset === FIELDS.subjects.dataset ? null : f.dataset,
    kind: f.kind,
    values: f.values ? f.values.length : null,
    open: f.open === true,
    noMissing: f.kind === 'flag' && f.no === null,
  });
for (const f of FIELDS.derived)
  FACTS.set(f.id, {
    id: f.id,
    table: null,
    kind: f.kind,
    values: f.values ? f.values.length : null,
    open: false,
    noMissing: f.kind === 'flag' && f.no === null,
  });

export const factsOf = (id: string): FieldFacts | null => FACTS.get(id) ?? null;
export const isSource = (x: unknown): x is Source => (SOURCES as readonly unknown[]).includes(x);
const isRecordSource = (s: Source) => s !== SUBJECTS;

/** The fields a dimension may use with a source: subject-level fields always, and the source's
 * own fields when it is a record-level dataset (docs/request-protocol.md §2.1). */
export function dimFields(source: Source): string[] {
  return [...FACTS.values()]
    .filter((f) => f.table === null || f.table === source)
    .filter((f) => source !== SUBJECTS || f.table === null)
    .map((f) => f.id);
}
const allowedDim = (source: Source, id: string) => {
  const f = FACTS.get(id);
  return !!f && (f.table === null || (source !== SUBJECTS && f.table === source));
};

/** The number fields of the source itself, which a summary may use (§2.4). */
export function summaryFields(source: Source): string[] {
  return [...FACTS.values()]
    .filter(
      (f) => f.kind === 'number' && (source === SUBJECTS ? f.table === null : f.table === source),
    )
    .map((f) => f.id);
}

export type MetricKind = 'subjects' | 'records' | 'summary';
export const metricKind = (m: Metric): MetricKind =>
  'summary' in m ? 'summary' : m.count === 'records' ? 'records' : 'subjects';
/** The metrics a source offers: records only for a record-level source; a summary only when the
 * source has a number field. */
export function metricsFor(source: Source): MetricKind[] {
  return [
    'subjects',
    ...(isRecordSource(source) ? (['records'] as const) : []),
    ...(summaryFields(source).length ? (['summary'] as const) : []),
  ];
}

// ---------- request ----------

function dimBody(d: Dim): Record<string, unknown> {
  const f = FACTS.get(d.field);
  const out: Record<string, unknown> = { field: d.field };
  if (f?.kind === 'number') out['bins'] = { width: d.width };
  if (f?.kind === 'date') out['interval'] = d.interval ?? 'month';
  if (!d.missing && !f?.noMissing) out['missing'] = false;
  return out;
}

/** The aggregate request of a configuration, without `group`. Widths must be resolved. */
export function toBody(c: Pick<Config, 'source' | 'd1' | 'd2' | 'metric'>): Body {
  const by = [c.d1, c.d1 ? c.d2 : null].filter((d): d is Dim => d !== null).map(dimBody);
  return { v: 1, type: 'aggregate', source: c.source, by, metric: { ...c.metric } };
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const onlyKeys = (o: Obj, allowed: string[]) => Object.keys(o).every((k) => allowed.includes(k));
const goodWidth = (w: unknown): w is number => typeof w === 'number' && Number.isFinite(w) && w > 0;

function dimFrom(x: unknown, source: Source): Dim | null {
  if (!isObj(x) || typeof x['field'] !== 'string' || !allowedDim(source, x['field'])) return null;
  const f = FACTS.get(x['field'])!;
  const keys = ['field', 'missing'];
  if (f.kind === 'number') keys.push('bins');
  if (f.kind === 'date') keys.push('interval');
  if (!onlyKeys(x, keys)) return null;
  const missing = x['missing'];
  if (missing !== undefined && typeof missing !== 'boolean') return null;
  if (missing === false && f.noMissing) return null;
  const d: Dim = { field: f.id, missing: missing !== false };
  if (f.kind === 'number') {
    const bins = x['bins'];
    if (!isObj(bins) || !onlyKeys(bins, ['width']) || !goodWidth(bins['width'])) return null;
    d.width = bins['width'];
  }
  if (f.kind === 'date') {
    if (!(INTERVALS as readonly unknown[]).includes(x['interval'])) return null;
    d.interval = x['interval'] as Interval;
  }
  return d;
}

function metricFrom(x: unknown, source: Source): Metric | null {
  if (!isObj(x) || Object.keys(x).length !== 1) return null;
  if (x['count'] === 'subjects') return { count: 'subjects' };
  if (x['count'] === 'records') return isRecordSource(source) ? { count: 'records' } : null;
  if (typeof x['summary'] === 'string' && summaryFields(source).includes(x['summary']))
    return { summary: x['summary'] };
  return null;
}

/** The configuration (without form and direction) of a request the builder can make; null for
 * any other request. A request read back writes the same canonical request (`toBody`). */
export function fromBody(body: unknown): Pick<Config, 'source' | 'd1' | 'd2' | 'metric'> | null {
  if (!isObj(body) || !onlyKeys(body, ['v', 'type', 'source', 'by', 'metric'])) return null;
  if (body['v'] !== 1 || body['type'] !== 'aggregate' || !isSource(body['source'])) return null;
  const source = body['source'];
  const by = body['by'];
  if (!Array.isArray(by) || by.length > 2) return null;
  const metric = metricFrom(body['metric'], source);
  if (!metric) return null;
  const dims = by.map((d) => dimFrom(d, source));
  if (dims.some((d) => d === null)) return null;
  if (dims.length === 0 && !('summary' in metric)) return null;
  if (dims.length === 2 && dims[0]!.field === dims[1]!.field) return null;
  return { source, d1: dims[0] ?? null, d2: dims[1] ?? null, metric };
}

/** Whether the builder can make this request (its configuration writes it back unchanged, up to
 * the canonical form). */
export function expressible(body: unknown): boolean {
  const c = fromBody(body);
  if (!c) return false;
  return chartKey(toBody(c)) === chartKey(body as Body);
}

// ---------- forms ----------

export type FormReason =
  | 'summary'
  | 'count'
  | 'overlap'
  | 'rate'
  | 'needTwo'
  | 'needDim'
  | 'pieHidden'
  | 'pieRows'
  | 'pieMany'
  | 'pieBins'
  | 'histogram'
  | 'line';
export interface FormState {
  form: AggForm;
  ok: boolean;
  reason: FormReason | null;
}

/** At most this many pies side by side (one per bucket of the first dimension). */
export const MAX_PIES = 4;

/**
 * Which forms can draw a request, and why the others cannot (from the request and the field
 * registry, never from data):
 *
 * | Form | Needs | Not with |
 * |---|---|---|
 * | grouped | a count | |
 * | stacked, 100% stacked | a count, two dimensions | a record-level source counted in patients (cells overlap) |
 * | pie | a count, a dimension of categories as slices; with two, a first dimension of at most 4 values, its missing bucket counted when shown | overlap; the sliced dimension hiding its missing bucket; an open category (identifiers), number bins or date periods as slices |
 * | histogram | a count, one number dimension | overlap |
 * | line | a count, a date first dimension | rates (a record-level source in patients with a subject-level dimension: bars show shares, a line counts) |
 * | range | a summary | |
 */
export function formsFor(body: unknown): FormState[] {
  const b = isObj(body) ? body : {};
  const metric = isObj(b['metric']) ? b['metric'] : {};
  const summary = 'summary' in metric;
  const by = (Array.isArray(b['by']) ? b['by'] : []).map((d) => (isObj(d) ? d : {}));
  const facts = by.map((d) => (typeof d['field'] === 'string' ? FACTS.get(d['field']) : undefined));
  const source = b['source'];
  const overlap = source !== SUBJECTS && !summary && metric['count'] === 'subjects';
  const rate = overlap && facts.some((f) => f?.table === null);
  const two = by.length === 2;
  const k0 = facts[0]?.kind;
  const why = (form: AggForm): FormReason | null => {
    if (form === 'range') return summary ? null : 'count';
    if (summary) return 'summary';
    switch (form) {
      case 'grouped':
        return null;
      case 'stacked':
      case 'stacked100':
        return overlap ? 'overlap' : two ? null : 'needTwo';
      case 'pie': {
        if (overlap) return 'overlap';
        if (!by.length) return 'needDim';
        const sliced = two ? 1 : 0;
        if (by[sliced]!['missing'] === false) return 'pieHidden';
        if (facts[sliced]?.open) return 'pieMany';
        // slices are categories: bins and periods (up to hundreds) are drawn as bars
        if (facts[sliced]?.kind === 'number' || facts[sliced]?.kind === 'date') return 'pieBins';
        if (two) {
          // one pie per value of the first dimension, its missing bucket included when shown
          const f = facts[0];
          const listed = f && (f.kind === 'flag' ? 2 : f.values);
          const missing = f && !f.noMissing && by[0]!['missing'] !== false ? 1 : 0;
          if (!listed || listed + missing > MAX_PIES) return 'pieRows';
        }
        return null;
      }
      case 'histogram':
        if (overlap) return 'overlap';
        return by.length === 1 && k0 === 'number' && isObj(by[0]!['bins']) ? null : 'histogram';
      case 'line':
        if (rate) return 'rate';
        return k0 === 'date' ? null : 'line';
    }
  };
  return FORMS.map((form) => {
    const reason = why(form);
    return { form, ok: reason === null, reason };
  });
}

/** Forms drawn in either direction. */
export const orientable = (form: AggForm) =>
  form === 'grouped' || form === 'stacked' || form === 'stacked100' || form === 'range';

/** The drawing settings as kept: an available form (else the first available one) and, for a
 * form with no direction, vertical. Two charts are the same when their requests and their
 * normalized drawings are. */
export function normalizeDraw(body: unknown, draw: Draw): Draw {
  const states = formsFor(body);
  const ok = states.find((s) => s.form === draw.form)?.ok;
  const form = ok ? draw.form : (states.find((s) => s.ok)?.form ?? 'grouped');
  return { form, orientation: orientable(form) && draw.orientation === 'h' ? 'h' : 'v' };
}

/** A fixed group for comparing requests (the group never belongs to a chart). */
const KEY_GROUP = { v: 1, population: 'ITT', where: { and: [] } } as const;
/** The canonical form of a request without group ('' when it is not valid). */
export function chartKey(body: Body): string {
  const r = canonicalizeRequest(compose(body, KEY_GROUP as never));
  return r.ok ? r.key : '';
}
/** The identity of a chart: its canonical request and its normalized drawing. */
export function sameChartKey(body: Body, draw: Draw): string {
  const k = chartKey(body);
  if (!k) return '';
  const d = normalizeDraw(body, draw);
  return `${k}|${d.form}|${d.orientation}`;
}

// ---------- default ----------

const DEFAULT_SPEC = fromBody(ARM_BY_BOR)!;
export const DEFAULT_CONFIG: Config = Object.freeze({
  ...DEFAULT_SPEC,
  form: 'grouped',
  orientation: 'v',
}) as Config;

const sameDim = (a: Dim | null, b: Dim | null) =>
  a === b ||
  (!!a &&
    !!b &&
    a.field === b.field &&
    a.width === b.width &&
    a.interval === b.interval &&
    a.missing === b.missing);
export const sameConfig = (a: Config, b: Config) =>
  a.source === b.source &&
  sameDim(a.d1, b.d1) &&
  sameDim(a.d2, b.d2) &&
  JSON.stringify(a.metric) === JSON.stringify(b.metric) &&
  a.form === b.form &&
  a.orientation === b.orientation;

/** A configuration from a request and a drawing the builder can show; null when the request is
 * not one the builder makes. */
export function configOf(body: unknown, draw: Draw): Config | null {
  const c = fromBody(body);
  if (!c) return null;
  return { ...c, ...normalizeDraw(body, draw) };
}

// ---------- address ----------

/** The address keys, per dimension `d1…` / `d2…`: field, width, interval, missing ("0" hides). */
export const PARAM_KEYS = [
  'src',
  'd1',
  'd1w',
  'd1i',
  'd1m',
  'd2',
  'd2w',
  'd2i',
  'd2m',
  'm',
  'mf',
  'form',
  'o',
] as const;

/** A bin width as written in the address and the box: digits, an optional decimal part. */
export const DECIMAL = /^\d+(\.\d+)?$/;

/** A positive number written without an exponent (5e-7 -> 0.0000005, 3e21 -> 3000…0), and
 * read back as the same number. */
export function decimal(x: number): string {
  const s = String(x);
  const m = /^(\d)(?:\.(\d+))?e([-+]\d+)$/.exec(s);
  if (!m) return s;
  const digits = m[1]! + (m[2] ?? '');
  const exp = Number(m[3]);
  if (exp < 0) return `0.${'0'.repeat(-exp - 1)}${digits}`;
  return digits.length > exp + 1
    ? `${digits.slice(0, exp + 1)}.${digits.slice(exp + 1)}`
    : digits + '0'.repeat(exp + 1 - digits.length);
}

interface Params {
  get: (name: string) => string | null;
}
const MAX_PARAM = 200;

function dimParam(p: Params, n: 1 | 2, source: Source): Dim | null {
  const raw = (k: string) => {
    const v = p.get(`d${n}${k}`);
    return v !== null && v.length <= MAX_PARAM ? v : null;
  };
  const id = raw('');
  if (id === null || !allowedDim(source, id)) return null;
  const f = FACTS.get(id)!;
  const d: Dim = { field: id, missing: f.noMissing || raw('m') !== '0' };
  if (f.kind === 'number') {
    const w = raw('w');
    // a width written as a plain decimal number; anything else is left to the default
    // a decimal number, as the box writes it; an exponent (5e-7) is left to the default
    const num = w !== null && DECIMAL.test(w) ? Number(w) : NaN;
    if (goodWidth(num)) d.width = num;
  }
  if (f.kind === 'date') {
    const i = raw('i');
    d.interval = (INTERVALS as readonly string[]).includes(i ?? '') ? (i as Interval) : 'month';
  }
  return d;
}

/**
 * The configuration in an address. No builder parameter: the default chart. Otherwise each value
 * that cannot be read falls back to its default (source ADSL, metric patients, form the first
 * available one, vertical) or is left out (a second dimension that is unknown, not allowed with
 * the source, or the first one again). A count without a usable first dimension takes the
 * default chart's dimensions. A width that is missing or not a number above 0 stays undefined
 * (the default width, `resolveWidths`).
 */
export function readParams(p: Params): Config {
  if (!PARAM_KEYS.some((k) => p.get(k) !== null)) return { ...DEFAULT_CONFIG };
  const srcRaw = p.get('src');
  const source: Source = isSource(srcRaw) ? srcRaw : SUBJECTS;
  const m = p.get('m');
  const mf = p.get('mf');
  const metric: Metric =
    m === 'records' && isRecordSource(source)
      ? { count: 'records' }
      : m === 'summary' && mf !== null && summaryFields(source).includes(mf)
        ? { summary: mf }
        : { count: 'subjects' };
  let d1 = dimParam(p, 1, source);
  let d2 = d1 ? dimParam(p, 2, source) : null;
  if (d2 && d1 && d2.field === d1.field) d2 = null;
  if (!d1 && !('summary' in metric)) {
    d1 = { ...DEFAULT_SPEC.d1! };
    d2 = DEFAULT_SPEC.d2 ? { ...DEFAULT_SPEC.d2 } : null;
  }
  const spec = { source, d1, d2, metric };
  const formRaw = p.get('form');
  const draw = normalizeDraw(toBody(withWidths(spec, () => 1)), {
    form: (FORMS as readonly string[]).includes(formRaw ?? '') ? (formRaw as AggForm) : 'grouped',
    orientation: p.get('o') === 'h' ? 'h' : 'v',
  });
  return { ...spec, ...draw };
}

/** The address of a configuration ('' for the default chart). Written so that `readParams`
 * gives the same configuration back. */
export function writeParams(c: Config): string {
  if (sameConfig(c, DEFAULT_CONFIG)) return '';
  const q = new URLSearchParams();
  if (c.source !== SUBJECTS) q.set('src', c.source);
  const dim = (n: 1 | 2, d: Dim | null) => {
    if (!d) return;
    q.set(`d${n}`, d.field);
    if (d.width !== undefined) q.set(`d${n}w`, decimal(d.width));
    if (d.interval && d.interval !== 'month') q.set(`d${n}i`, d.interval);
    if (!d.missing) q.set(`d${n}m`, '0');
  };
  // the default chart's dimensions with a count are what an address without `d1` reads as
  const defaultDims =
    !('summary' in c.metric) && sameDim(c.d1, DEFAULT_SPEC.d1) && sameDim(c.d2, DEFAULT_SPEC.d2);
  if (!defaultDims) {
    dim(1, c.d1);
    dim(2, c.d1 ? c.d2 : null);
  }
  if ('summary' in c.metric) {
    q.set('m', 'summary');
    q.set('mf', c.metric.summary);
  } else if (c.metric.count === 'records') q.set('m', 'records');
  const first = formsFor(toBody(withWidths(c, () => 1))).find((s) => s.ok)?.form;
  if (c.form !== first) q.set('form', c.form);
  if (c.orientation === 'h') q.set('o', 'h');
  return q.toString();
}

/** A configuration with every number dimension's width chosen (`widthOf` gives the default). */
export function withWidths<T extends Pick<Config, 'd1' | 'd2'>>(
  c: T,
  widthOf: (field: string) => number,
): T {
  const fill = (d: Dim | null) =>
    d && FACTS.get(d.field)?.kind === 'number' && d.width === undefined
      ? { ...d, width: widthOf(d.field) }
      : d;
  return { ...c, d1: fill(c.d1), d2: fill(c.d2) };
}

// ---------- default width ----------

export interface Extent {
  min: number;
  max: number;
  /** Every value is a whole number. */
  integers: boolean;
}

/** The smallest and largest value of a number field over the whole data (every subject for a
 * subject-level field, every record for a record-level one); null when it has none. */
export function extentOf(prepared: Prepared, id: string): Extent | null {
  const f = FACTS.get(id);
  if (!f || f.kind !== 'number') return null;
  const col =
    f.table === null
      ? prepared.subjectColumns.get(id)
      : prepared.tables.get(f.table)?.columns.get(id.slice(id.indexOf('.') + 1));
  if (!col) return null;
  let min = Infinity;
  let max = -Infinity;
  let integers = true;
  for (const v of col) {
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
    if (!Number.isInteger(v)) integers = false;
  }
  return min <= max ? { min, max, integers } : null;
}

/** The default bins: about 10, from 8 to 12 where a tidy width allows it. */
export const TARGET_BINS = 10;

/**
 * A tidy bin width for values from `min` to `max` (origin 0): of 1, 2, 2.5 and 5 × 10^k, the one
 * whose number of bins is closest to 10 (ties: the wider). Whole-number data gets a whole width
 * of at least 1 (never 2.5), so 1 to 4 gets one bin per value. One value, or none: width 1.
 */
export function niceWidth(ext: Extent | null): number {
  if (!ext || !(ext.max > ext.min)) return 1;
  const span = ext.max - ext.min;
  const top = Math.floor(Math.log10(span));
  let best = { w: 1, d: Infinity };
  for (let k = top - 3; k <= top + 1; k++) {
    if (ext.integers && k < 0) continue;
    for (const m of [1, 2, 2.5, 5]) {
      if (ext.integers && m === 2.5 && k === 0) continue;
      // decimal widths written without floating-point noise (0.1, not 0.30000000000000004)
      const w = Number((m * 10 ** k).toPrecision(2));
      const d = Math.abs(binCount(ext.min, ext.max, w) - TARGET_BINS);
      if (d < best.d || (d === best.d && w > best.w)) best = { w, d };
    }
  }
  return best.w;
}

// ---------- run-time problems ----------

/** The control a run-time problem belongs to. */
export type Control = 'd1' | 'd2' | 'd1w' | 'd2w' | 'd1i' | 'd2i';
export type ProblemKey = 'tooManyBins' | 'tinyBins' | 'tooManyPeriods' | 'tooManyCells' | 'other';

/**
 * Where to show an error of a request the builder made, and in which words. The builder only
 * makes valid requests, so what is left are the run-time limits of the data
 * (docs/request-protocol.md §2.5): a dimension with more than 1,000 buckets (`by[i]`: its bin
 * width or its period, or the field itself), a width too small to separate the values (`BINS`),
 * more than 10,000 cells (`by`: the second dimension).
 */
export function runProblem(
  errors: readonly { code: string; path: string }[],
  c: Pick<Config, 'd1' | 'd2'>,
): { control: Control; key: ProblemKey } {
  const e = errors[0];
  const m = e ? /^by\[(\d)\]/.exec(e.path) : null;
  const n = m ? (Number(m[1]) === 1 ? 2 : 1) : null;
  if (e?.code === 'TOO_MANY_BUCKETS' && n !== null) {
    const kind = factsOf((n === 1 ? c.d1 : c.d2)?.field ?? '')?.kind;
    if (kind === 'number') return { control: `d${n}w`, key: 'tooManyBins' };
    if (kind === 'date') return { control: `d${n}i`, key: 'tooManyPeriods' };
    return { control: `d${n}`, key: 'tooManyCells' };
  }
  if (e?.code === 'BINS' && n !== null) return { control: `d${n}w`, key: 'tinyBins' };
  if (e?.code === 'TOO_MANY_BUCKETS') return { control: c.d2 ? 'd2' : 'd1', key: 'tooManyCells' };
  return { control: c.d2 ? 'd2' : 'd1', key: 'other' };
}

/** Every bin width of a request makes at most 1,000 bins over the whole data of its field (the
 * engine's limit; the builder never makes a wider request, a hand-written store might). */
export function binsFit(prepared: Prepared, body: unknown): boolean {
  const c = fromBody(body);
  if (!c) return false;
  return [c.d1, c.d2].every(
    (d) => !d || d.width === undefined || widthFits(prepared, d.field, d.width),
  );
}
/** A bin width of a field makes at most 1,000 bins over the whole data of the field. A width that
 * fits a small group may not: the dashboard keeps only charts any group can count, so such a
 * chart is drawn on the Charts page but cannot be added. */
export function widthFits(prepared: Prepared, field: string, width: number): boolean {
  const e = extentOf(prepared, field);
  return !e || binCount(e.min, e.max, width) <= MAX_BUCKETS;
}
/** The engine's limit of buckets on one dimension (docs/request-protocol.md §2.5). */
export const MAX_BUCKETS = 1000;
