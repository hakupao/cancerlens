/**
 * aggregate result with a summary metric -> the "median and range" chart: for every bucket (and,
 * with a second dimension, every series side by side in the bucket's band) a point at the
 * median, a thick line from the first to the third quartile and a thin line from the minimum to
 * the maximum. Every number is a statistic of the result (docs/request-protocol.md §2.4); none is
 * computed here. A bucket with n = 0 has nothing to draw: it keeps its place on the axis (a
 * missing bucket of 0 is left off, as in the count charts) and the table writes "—".
 */
import type { AggregateResult, Bucket, Key } from '../../../engine/aggregate/index.ts';
import { bandOffsets } from '../layout.ts';
import { esc, joinList, styleOf, tipRow } from './common.ts';
import { MAX_DRAWN_CELLS, type Orientation } from './aggregate.ts';
import { cell, type Built, type Ctx, type LegendItem, type TableModel } from './types.ts';
import { lineColor, type Token } from '../tokens.ts';

export const STAT_KEYS = [
  'n',
  'missing',
  'mean',
  'sd',
  'median',
  'q1',
  'q3',
  'min',
  'max',
] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type Stats = { n: number; missing: number } & Record<
  Exclude<StatKey, 'n' | 'missing'>,
  number | null
>;

interface Cat {
  key: Key;
  label: string;
  token: Token;
}
export interface RangeModel {
  field0: string | null;
  field1: string | null;
  interval0: string | undefined;
  interval1: string | undefined;
  /** The summarised field. */
  metric: string;
  x: Cat[];
  /** The second dimension's buckets; one pseudo-series when there is one dimension or none. */
  series: Cat[];
  /** stats[i][j]: the cell of x bucket i and series bucket j. */
  stats: Stats[][];
  groupCount: number;
}

const EMPTY: Stats = {
  n: 0,
  missing: 0,
  mean: null,
  sd: null,
  median: null,
  q1: null,
  q3: null,
  min: null,
  max: null,
};

function statsOf(v: unknown): Stats {
  if (typeof v !== 'object' || v === null) return EMPTY;
  const o = v as Record<string, unknown>;
  const num = (k: StatKey) => {
    const x = o[k];
    return typeof x === 'number' && Number.isFinite(x) ? x : null;
  };
  return {
    n: num('n') ?? 0,
    missing: num('missing') ?? 0,
    mean: num('mean'),
    sd: num('sd'),
    median: num('median'),
    q1: num('q1'),
    q3: num('q3'),
    min: num('min'),
    max: num('max'),
  };
}

function cats(field: string, buckets: Bucket[], ctx: Ctx, interval: string | undefined): Cat[] {
  return buckets.map((b, i) => ({
    key: b.key,
    label: ctx.labels.value(field, b.key, b, interval),
    token: styleOf(field, b.key, i).token,
  }));
}

/** The model of an aggregate result with a summary metric; null for a count metric. */
export function rangeModel(r: AggregateResult, req: unknown, ctx: Ctx): RangeModel | null {
  if (!('summary' in r.metric)) return null;
  const [d0, d1] = r.dims;
  const by = (
    typeof req === 'object' && req !== null && Array.isArray((req as { by?: unknown }).by)
      ? (req as { by: unknown[] }).by
      : []
  ) as { interval?: string }[];
  const metric = r.metric.summary;
  const all: Cat = { key: null, label: ctx.labels.t('allPatients'), token: 'data-2' };
  const x = d0 ? cats(d0.field, d0.buckets, ctx, by[0]?.interval) : [all];
  const series = d1 ? cats(d1.field, d1.buckets, ctx, by[1]?.interval) : [all];
  const byKey = new Map(r.cells.map((c) => [JSON.stringify(c.key), c.value]));
  const stats = x.map((xi) =>
    series.map((sj) =>
      statsOf(byKey.get(JSON.stringify(!d0 ? [] : !d1 ? [xi.key] : [xi.key, sj.key]))),
    ),
  );
  return {
    field0: d0?.field ?? null,
    field1: d1?.field ?? null,
    interval0: by[0]?.interval,
    interval1: by[1]?.interval,
    metric,
    x,
    series,
    stats,
    groupCount: r.group.count,
  };
}

/** The names of the dimensions (a date with its period). */
const dimNames = (m: RangeModel, ctx: Ctx, use: 'axis' | 'text' = 'axis'): string[] =>
  [
    m.field0 ? ctx.labels.field(m.field0, m.interval0, use) : null,
    m.field1 ? ctx.labels.field(m.field1, m.interval1, use) : null,
  ].filter((x): x is string => x !== null);

/** A statistic as text: n and missing whole, mean and SD with two decimals, the others with up
 * to two; "—" when there is none. */
export function statText(k: StatKey, v: number | null, ctx: Ctx): string {
  if (v === null) return '—';
  const f = ctx.labels.fmt;
  if (k === 'n' || k === 'missing') return f.int(v);
  if (k === 'mean' || k === 'sd') return f.num(v, 2);
  return f.num(v, Number.isInteger(v) ? 0 : 2);
}

/** The table view: one row per cell (the first dimension outermost), every statistic. */
export function rangeTable(m: RangeModel, ctx: Ctx): TableModel {
  const two = m.field1 !== null;
  return {
    columns: [
      {
        label: dimNames(m, ctx).join(' × '),
        numeric: false,
      },
      ...STAT_KEYS.map((k) => ({ label: ctx.labels.t(`stats.${k}`), numeric: true })),
    ],
    rows: m.x.flatMap((xi, i) =>
      m.series.map((sj, j) => {
        const s = m.stats[i]![j]!;
        return {
          head: m.field0 === null ? xi.label : two ? `${xi.label} · ${sj.label}` : xi.label,
          cells: STAT_KEYS.map((k) => cell(statText(k, s[k], ctx), s[k])),
        };
      }),
    ),
  };
}

/** Buckets that have a value somewhere (a missing bucket of 0 everywhere is left off). */
const drawnX = (m: RangeModel) =>
  m.x.map((_, i) => i).filter((i) => m.x[i]!.key !== null || m.stats[i]!.some((s) => s.n > 0));
const drawnS = (m: RangeModel) =>
  m.series
    .map((_, j) => j)
    .filter((j) => m.series[j]!.key !== null || m.stats.some((row) => row[j]!.n > 0));

function summaryText(m: RangeModel, ctx: Ctx): string {
  const parts: string[] = [];
  for (const i of drawnX(m))
    for (const j of drawnS(m)) {
      const s = m.stats[i]![j]!;
      if (s.n === 0) continue;
      const head = m.field1 === null ? m.x[i]!.label : `${m.x[i]!.label} · ${m.series[j]!.label}`;
      parts.push(`${head} ${statText('median', s.median, ctx)}`);
    }
  return ctx.labels.t('summary.range', {
    field: ctx.labels.field(m.metric, undefined, 'text'),
    what: dimNames(m, ctx, 'text').join(' × ') || ctx.labels.t('allPatients'),
    list: joinList(parts, ctx),
  });
}

export function rangeBuild(
  r: AggregateResult,
  req: unknown,
  orientation: Orientation,
  ctx: Ctx,
): Built {
  const m = rangeModel(r, req, ctx);
  if (!m) return { state: 'empty', reason: 'nodata', table: null, summary: '' };
  const table = rangeTable(m, ctx);
  const summary = summaryText(m, ctx);
  if (m.groupCount === 0) return { state: 'empty', reason: 'group', table, summary };
  if (m.x.length * m.series.length > MAX_DRAWN_CELLS)
    return { state: 'empty', reason: 'toomany', table, summary };
  if (!m.stats.some((row) => row.some((s) => s.n > 0)))
    return { state: 'empty', reason: 'nodata', table, summary };
  const legend: LegendItem[] =
    m.field1 === null
      ? []
      : drawnS(m).map((j) => ({ label: m.series[j]!.label, token: m.series[j]!.token }));
  return {
    state: 'chart',
    option: rangeOption(m, orientation, ctx),
    table,
    summary,
    legend,
    height: 0,
    notes: [],
  };
}

function rangeOption(m: RangeModel, o: Orientation, ctx: Ctx): Record<string, unknown> {
  const t = ctx.labels.t;
  const xi = drawnX(m);
  const sj = drawnS(m);
  const one = m.field1 === null;
  const k = sj.length;
  const v = o === 'v';
  const catAxis: Record<string, unknown> = {
    type: 'category',
    data: xi.map((i) => m.x[i]!.label),
    name: m.field0 ? ctx.labels.field(m.field0, m.interval0) : '',
    nameLocation: v ? 'middle' : 'start',
    nameGap: v ? 32 : 8,
    nameTextStyle: v ? undefined : { align: 'right' },
    axisTick: { show: false },
    axisLabel: { interval: 0, hideOverlap: true },
    inverse: !v,
  };
  if (!v) catAxis['axisLine'] = { show: false };
  const valAxis = {
    type: 'value',
    scale: true,
    name: ctx.labels.field(m.metric),
    nameLocation: 'end',
    nameTextStyle: { align: v ? 'left' : 'right' },
    axisLabel: { formatter: (x: number) => ctx.labels.fmt.edge(x) },
  };
  const tip = (i: number, j: number) => {
    const s = m.stats[i]![j]!;
    const head = one ? m.x[i]!.label : `${m.x[i]!.label} · ${m.series[j]!.label}`;
    return `<div style="margin-bottom:4px">${esc(head)}</div>${STAT_KEYS.map((key) =>
      tipRow(t(`stats.${key}`), statText(key, s[key], ctx)),
    ).join('')}`;
  };
  const series = sj.map((j, n) => {
    const s = m.series[j]!;
    const tokenOf = (i: number): Token =>
      one ? (m.x[i]!.key === null ? 'data-na' : 'data-1') : s.key === null ? 'data-na' : s.token;
    const items = xi.map((i, pos) => ({ i, pos, st: m.stats[i]![j]! })).filter((d) => d.st.n > 0);
    return {
      type: 'custom',
      name: s.label,
      encode: v ? { x: 0, y: [1, 2, 3, 4, 5] } : { y: 0, x: [1, 2, 3, 4, 5] },
      data: items.map((d) => ({
        value: [d.pos, d.st.min, d.st.q1, d.st.median, d.st.q3, d.st.max],
        tip: tip(d.i, j),
      })),
      renderItem: (
        params: { dataIndex: number },
        api: {
          coord: (p: [number, number]) => [number, number];
          size: (p: [number, number]) => [number, number];
        },
      ) => {
        const d = items[params.dataIndex]!;
        const st = d.st;
        const band = v ? api.size([1, 0])[0] : api.size([0, 1])[1];
        const offset = bandOffsets(band, k)[n]!;
        const at = (value: number): [number, number] => {
          const p = api.coord(v ? [d.pos, value] : [value, d.pos]);
          return v ? [p[0] + offset, p[1]] : [p[0], p[1] + offset];
        };
        const token = tokenOf(d.i);
        const fill = ctx.palette[token];
        // lines in a colour of at least 3:1 on the panel; a light fill keeps its colour inside
        const edge = lineColor(ctx.palette, token);
        const [a0, a1] = [at(st.min!), at(st.max!)];
        const [b0, b1] = [at(st.q1!), at(st.q3!)];
        const c = at(st.median!);
        const box = v
          ? { x: b0[0] - 3, y: Math.min(b0[1], b1[1]), width: 6, height: Math.abs(b1[1] - b0[1]) }
          : { x: Math.min(b0[0], b1[0]), y: b0[1] - 3, width: Math.abs(b1[0] - b0[0]), height: 6 };
        return {
          type: 'group',
          children: [
            {
              type: 'line',
              shape: { x1: a0[0], y1: a0[1], x2: a1[0], y2: a1[1] },
              style: { stroke: edge, lineWidth: 1.5 },
            },
            {
              type: 'rect',
              shape: box,
              style: { fill, stroke: edge === fill ? undefined : edge, lineWidth: 1 },
            },
            {
              type: 'circle',
              shape: { cx: c[0], cy: c[1], r: 5 },
              style: { fill: ctx.palette['surface-panel'], stroke: edge, lineWidth: 2 },
            },
          ],
        };
      },
    };
  });
  const left = v ? 56 : Math.max(80, ctx.labelWidth);
  return {
    animation: false,
    grid: { left, right: 24, top: 28, bottom: v ? 48 : 24, containLabel: false },
    xAxis: v ? catAxis : valAxis,
    yAxis: v ? valAxis : catAxis,
    tooltip: {
      trigger: 'item',
      formatter: (p: { data: { tip: string } }) => p.data.tip,
    },
    series,
  };
}
