/**
 * `aggregate`: counts or a numeric summary per bucket of 0 to 2 dimensions, with the
 * denominators of every bucket (docs/request-protocol.md §2).
 */
import type { Value } from '../fields.ts';
import { form as conditionForm } from '../query/canonical.ts';
import type { FieldInfo } from '../query/catalog.ts';
import type { Prepared } from '../query/prepare.ts';
import { recordIndexes } from '../query/records.ts';
import { compileCondition, type Compiled } from '../query/validate.ts';
import { has, isObj, type Ctx, type Obj } from './ctx.ts';
import { buildAxis, compileDim, dimForm, type Axis, type DimSpec } from './dims.ts';
import type { RequestType, Selection } from './protocol.ts';
import { summarize } from './summary.ts';
import {
  REQUEST_LIMITS,
  type AggregateResult,
  type Bucket,
  type Cell,
  type DimensionResult,
  type Metric,
  type MetricValue,
  type RequestError,
} from './types.ts';

export interface AggregateC {
  source: string;
  /** null: the subject dataset. */
  table: string | null;
  where: Compiled | null;
  dims: DimSpec[];
  metric: { t: 'count'; unit: 'subjects' | 'records' } | { t: 'summary'; f: FieldInfo };
}

function compileMetric(ctx: Ctx, raw: unknown, table: string | null): AggregateC['metric'] | null {
  if (!isObj(raw))
    return ctx.err(
      'METRIC',
      'metric',
      'metric is { count: "subjects" | "records" } or { summary: field }',
    );
  const c = has(raw, 'count');
  if (c === has(raw, 'summary'))
    return ctx.err('METRIC', 'metric', 'metric has exactly one of count, summary');
  ctx.unknownKeys(raw, new Set([c ? 'count' : 'summary']), 'metric');
  if (c) {
    const unit = raw['count'];
    if (unit !== 'subjects' && unit !== 'records')
      return ctx.err('METRIC', 'metric.count', 'count is "subjects" or "records"');
    if (unit === 'records' && table === null)
      return ctx.err(
        'METRIC',
        'metric.count',
        'the subject dataset has one record per subject: count subjects',
      );
    return { t: 'count', unit };
  }
  const f = ctx.field(raw['summary'], 'metric.summary');
  if (!f) return null;
  if (f.kind !== 'number')
    return ctx.err(
      'METRIC',
      'metric.summary',
      `summary takes a number field, ${f.id} is ${f.kind}`,
    );
  // The summarized values are those of the units: a field of the source itself.
  if (f.table !== table) {
    if (f.table === null)
      return ctx.err(
        'FIELD_DATASET',
        'metric.summary',
        `with source ${table}, summarize a ${table} field (subject-level values are not per record)`,
      );
    ctx.level(f, table, 'metric.summary');
    return null;
  }
  return { t: 'summary', f };
}

const KEYS = new Set(['source', 'where', 'by', 'metric']);

function compile(ctx: Ctx, x: Obj): AggregateC | null {
  const cat = ctx.cat;
  if (!has(x, 'source')) return ctx.err('MISSING_KEY', 'source', 'an aggregate needs source');
  const source = x['source'];
  if (
    typeof source !== 'string' ||
    (source !== cat.subjectDataset && !cat.recordDatasets.has(source))
  )
    return ctx.err('SOURCE', 'source', `source is ${cat.subjectDataset} or a record dataset`);
  const table = source === cat.subjectDataset ? null : source;

  let where: Compiled | null = null;
  if (has(x, 'where')) {
    if (table === null)
      ctx.err(
        'WHERE_SOURCE',
        'where',
        `where filters records: put conditions on ${source} in the group`,
      );
    else {
      const c = compileCondition(x['where'], cat, table, 'where');
      ctx.adopt(c.errors, '');
      where = c.node;
    }
  }

  const dims: DimSpec[] = [];
  if (!has(x, 'by')) ctx.err('MISSING_KEY', 'by', 'an aggregate needs by (a list, possibly empty)');
  else {
    const list = x['by'];
    if (!Array.isArray(list)) ctx.err('DIM_COUNT', 'by', 'by is a list of dimensions');
    else {
      const len = list.length; // read once
      if (len > REQUEST_LIMITS.dims)
        ctx.err('DIM_COUNT', 'by', `by has at most ${REQUEST_LIMITS.dims} dimensions`);
      else
        for (let i = 0; i < len; i++) {
          const d = compileDim(ctx, list[i], `by[${i}]`, table);
          if (d) dims.push(d);
        }
    }
  }

  let metric: AggregateC['metric'] | null = null;
  if (!has(x, 'metric')) ctx.err('MISSING_KEY', 'metric', 'an aggregate needs metric');
  else metric = compileMetric(ctx, x['metric'], table);

  if (ctx.errors.length || !metric) return null;
  return { source, table, where, dims, metric };
}

/** Units of one bucket or cell: their distinct subjects, records and summary values. */
class Acc {
  units = 0;
  subjects = new Set<number>();
  values: number[] = [];
  missing = 0;
}

function value(c: AggregateC, a: Acc): MetricValue {
  if (c.metric.t === 'summary') return summarize(a.values, a.missing);
  return c.metric.unit === 'subjects' ? a.subjects.size : a.units;
}

function execute(
  prepared: Prepared,
  c: AggregateC,
  sel: Selection,
): AggregateResult | { ok: false; errors: RequestError[] } {
  const n = prepared.n;
  const table = c.table === null ? null : prepared.tables.get(c.table)!;
  const groupSubjects: number[] = [];
  for (let s = 0; s < n; s++) if (sel.mask[s]) groupSubjects.push(s);
  // A unit is a subject (subject dataset) or a record of a group subject that passes where.
  const units = table
    ? recordIndexes(prepared, c.table!, c.where).filter((r) => sel.mask[table.subject[r]!])
    : groupSubjects;
  const subjectOf = table ? (u: number) => table.subject[u]! : (u: number) => u;
  const EMPTY: Value[] = [];
  const reader = (f: FieldInfo) => {
    if (f.table === null) {
      const col = prepared.subjectColumns.get(f.id) ?? EMPTY;
      return (u: number) => col[subjectOf(u)];
    }
    const col = table!.columns.get(f.variable!) ?? EMPTY;
    return (u: number) => col[u];
  };

  // Axes: a subject-level dimension over all group subjects (so every subject has a bucket and a
  // denominator), a record-level one over the units.
  const axes: Axis[] = [];
  const reads = c.dims.map((d) => reader(d.f));
  for (let i = 0; i < c.dims.length; i++) {
    const d = c.dims[i]!;
    const col = d.level === 'subject' ? (prepared.subjectColumns.get(d.f.id) ?? EMPTY) : null;
    const values = col ? groupSubjects.map((s) => col[s]) : units.map(reads[i]!);
    const r = buildAxis(d, values);
    if ('code' in r)
      return {
        ok: false,
        errors: [
          {
            code: r.code,
            path: r.code === 'BINS' ? `by[${i}].bins` : `by[${i}]`,
            message: r.message,
          },
        ],
      };
    axes.push(r.axis);
  }

  const metricRead = c.metric.t === 'summary' ? reader(c.metric.f) : null;
  const add = (a: Acc, u: number, s: number) => {
    a.units++;
    a.subjects.add(s);
    if (metricRead) {
      const v = metricRead(u);
      if (typeof v === 'number') a.values.push(v);
      else a.missing++;
    }
  };

  const total = new Acc();
  const margins = axes.map((ax) => ax.buckets.map(() => new Acc()));
  const denominators = c.dims.map((d, i) => {
    if (d.level !== 'subject') return null;
    const col = prepared.subjectColumns.get(d.f.id) ?? EMPTY;
    const t = new Array<number>(axes[i]!.buckets.length).fill(0);
    for (const s of groupSubjects) t[axes[i]!.index(col[s])]!++;
    return t;
  });
  const width = axes.length === 2 ? axes[1]!.buckets.length : 1;
  const cells = new Map<number, Acc>();
  for (const u of units) {
    const s = subjectOf(u);
    add(total, u, s);
    let at = 0;
    for (let i = 0; i < axes.length; i++) {
      const b = axes[i]!.index(reads[i]!(u));
      add(margins[i]![b]!, u, s);
      at = i === 0 ? b * width : at + b;
    }
    if (axes.length) {
      let a = cells.get(at);
      if (!a) cells.set(at, (a = new Acc()));
      add(a, u, s);
    }
  }

  // Which buckets are returned (indexes into each axis).
  const shown = axes.map((ax, i) => {
    const d = c.dims[i]!;
    const out: number[] = [];
    ax.buckets.forEach((b, j) => {
      const used = margins[i]![j]!.units > 0 || (denominators[i]?.[j] ?? 0) > 0;
      if (b.role === 'missing' ? d.missing : b.role === 'regular' ? d.empty || used : used)
        out.push(j);
    });
    return out;
  });
  const product = shown.reduce((p, s) => p * s.length, 1);
  if (product > REQUEST_LIMITS.cells)
    return {
      ok: false,
      errors: [
        {
          code: 'TOO_MANY_BUCKETS',
          path: 'by',
          message: `${product} cells; at most ${REQUEST_LIMITS.cells}`,
        },
      ],
    };

  const dims: DimensionResult[] = c.dims.map((d, i) => ({
    field: d.f.id,
    kind: d.f.kind,
    level: d.level,
    buckets: shown[i]!.map((j) => {
      const ab = axes[i]!.buckets[j]!;
      const m = margins[i]![j]!;
      const b: Bucket = { key: ab.key, subjects: m.subjects.size, value: value(c, m) };
      if (ab.from !== undefined) Object.assign(b, { from: ab.from, to: ab.to });
      if (ab.min !== undefined)
        Object.assign(b, {
          min: ab.min,
          max: ab.max,
          minIncluded: ab.minIncluded,
          maxIncluded: ab.maxIncluded,
        });
      const t = denominators[i];
      if (t) b.total = t[j]!;
      return b;
    }),
  }));

  const none = new Acc();
  const out: Cell[] = [];
  if (axes.length === 0)
    out.push({ key: [], subjects: total.subjects.size, value: value(c, total) });
  else if (axes.length === 1)
    for (const j of shown[0]!) {
      const a = cells.get(j * width) ?? none;
      out.push({ key: [axes[0]!.buckets[j]!.key], subjects: a.subjects.size, value: value(c, a) });
    }
  else
    for (const j of shown[0]!)
      for (const k of shown[1]!) {
        const a = cells.get(j * width + k) ?? none;
        out.push({
          key: [axes[0]!.buckets[j]!.key, axes[1]!.buckets[k]!.key],
          subjects: a.subjects.size,
          value: value(c, a),
        });
      }

  const metric: Metric =
    c.metric.t === 'summary' ? { summary: c.metric.f.id } : { count: c.metric.unit };
  return {
    ok: true,
    type: 'aggregate',
    group: { population: sel.population, base: sel.base, count: sel.count },
    source: c.source,
    metric,
    dims,
    cells: out,
    total: { subjects: total.subjects.size, value: value(c, total) },
  };
}

function form(c: AggregateC): Record<string, unknown> {
  return {
    by: c.dims.map(dimForm),
    metric: c.metric.t === 'summary' ? { summary: c.metric.f.id } : { count: c.metric.unit },
    source: c.source,
    ...(c.where ? { where: conditionForm(c.where) } : {}),
  };
}

export const AGGREGATE: RequestType<AggregateC> = { keys: KEYS, compile, execute, form };
