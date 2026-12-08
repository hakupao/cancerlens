/**
 * aggregate result -> bars (vertical, horizontal; grouped, stacked, 100% stacked), pie,
 * histogram, time series. One model per result; every form reads it, so switching forms never
 * asks the engine again.
 *
 * Denominators (docs/request-protocol.md §2.2):
 * - 100% stacked bars and the pies of a two-dimension result: a cell over its row's bucket
 *   `value` (the margin, which also counts units in buckets hidden by `missing: false`). A hidden
 *   missing bucket therefore leaves its bar short of 100%: the legend names the gap ("not shown:
 *   missing") and a note under the chart says so. A pie would close the circle over the visible
 *   slices, so a pie of a request that hides the missing bucket is not drawn (a status instead).
 * - one dimension: a bucket over the group's size (`group.count`), or over all records
 *   (`total.value`) when the unit is a record.
 * - a record-level source counted in patients: a cell over the `total` of its subject-level
 *   bucket (incidence), and no stacking or pie (a patient can be in several cells).
 * One-dimension bars have one colour; categories without a fixed colour take the neutral ramp,
 * with a texture from the fifth on.
 * A missing bucket is drawn (last, in the missing colour) whenever it has units; a missing
 * bucket of 0 is left off the chart but stays in the table.
 */
import type { AggregateResult, Bucket, Key } from '../../../engine/aggregate/index.ts';
import { share } from '../format.ts';
import { histTicks, pieCenters, pieRadius, tickCount } from '../layout.ts';
import { armStyleOf, type Token } from '../tokens.ts';
import { esc, fillStyle, joinList, styleOf, tipRow } from './common.ts';
import { cell, type Built, type Ctx, type LegendItem, type TableModel } from './types.ts';

export type AggForm =
  | 'grouped'
  | 'stacked'
  | 'stacked100'
  | 'pie'
  | 'histogram'
  | 'line'
  /** A summary metric: median, quartiles and range (./range.ts). */
  | 'range';
export type Orientation = 'v' | 'h';

/** More cells than this are shown as a table only. */
export const MAX_DRAWN_CELLS = 600;

interface Cat {
  key: Key;
  label: string;
  token: Token;
  /** The bucket's margin (`value`). */
  margin: number;
  /** Units of this bucket: drawn when > 0 or not missing. */
  drawn: boolean;
  /** Texture over the colour (0 = none). */
  pattern: number;
  /** Number buckets: the bin's edges. */
  lo: number | null;
  hi: number | null;
}
export interface AggModel {
  field0: string | null;
  field1: string | null;
  /** The periods of date dimensions (they name the axis: "Quarter of randomization"). */
  interval0: string | undefined;
  interval1: string | undefined;
  x: Cat[];
  /** The second dimension's buckets; one pseudo-series when there is one dimension. */
  series: Cat[];
  /** values[i][j]: the cell of x bucket i and series bucket j. */
  values: number[][];
  groupCount: number;
  total: number;
  /** The second dimension hides its missing bucket (`missing: false`). */
  hiddenNote: boolean;
  /** The first dimension hides its missing bucket. */
  hidden0: boolean;
  /** What a unit is: a patient, or a record of a record-level source. */
  unit: 'patients' | 'records';
  /** A record-level source counted in patients: a patient can be in several cells, so cells do
   * not add up (no stacking, no pie). */
  overlapping: boolean;
  /** Rates (record-level source, patients): each cell over the patients of its category, the
   * `total` of the subject-level dimension's bucket (docs/request-protocol.md §2.2). */
  rate:
    | { along: 'series' | 'x'; den: number[] }
    /** Both dimensions subject-level: each cell over the patients of its own combination
     * (`Ctx.joint`, the same `by` counted on ADSL). */
    | { along: 'cell'; den: number[][] }
    | null;
}

const num = (v: unknown): number => (typeof v === 'number' ? v : NaN);

function cats(field: string, buckets: Bucket[], ctx: Ctx, interval: string | undefined): Cat[] {
  return buckets.map((b, i) => {
    const st = styleOf(field, b.key, i);
    return {
      key: b.key,
      label: ctx.labels.value(field, b.key, b, interval),
      token: st.token,
      pattern: st.pattern,
      margin: num(b.value),
      drawn: b.key !== null || num(b.value) > 0,
      lo: typeof b.min === 'number' ? b.min : null,
      hi: typeof b.max === 'number' ? b.max : null,
    };
  });
}

/** The model of an aggregate result with a count metric; null for a summary metric. */
export function aggregateModel(r: AggregateResult, req: unknown, ctx: Ctx): AggModel | null {
  if (!('count' in r.metric)) return null;
  const [d0, d1] = r.dims;
  const by = (
    typeof req === 'object' && req !== null && Array.isArray((req as { by?: unknown }).by)
      ? (req as { by: unknown[] }).by
      : []
  ) as { interval?: string; missing?: boolean }[];
  const byKey = new Map(r.cells.map((c) => [JSON.stringify(c.key), num(c.value)]));
  const x: Cat[] = d0
    ? cats(d0.field, d0.buckets, ctx, by[0]?.interval)
    : [
        {
          key: null,
          label: ctx.labels.t('allPatients'),
          token: 'data-2',
          pattern: 0,
          margin: num(r.total.value),
          drawn: true,
          lo: null,
          hi: null,
        },
      ];
  const series: Cat[] = d1
    ? cats(d1.field, d1.buckets, ctx, by[1]?.interval)
    : [
        {
          key: null,
          label: ctx.labels.t(r.metric.count === 'records' ? 'records' : 'patients'),
          token: 'data-2',
          pattern: 0,
          margin: num(r.total.value),
          drawn: true,
          lo: null,
          hi: null,
        },
      ];
  const values = x.map((xi) =>
    series.map((sj) => {
      const k = !d0 ? [] : !d1 ? [xi.key] : [xi.key, sj.key];
      return byKey.get(JSON.stringify(k)) ?? 0;
    }),
  );
  const hidden = !!d1 && by[1]?.missing === false;
  const unit = r.metric.count === 'records' ? 'records' : 'patients';
  const overlapping = r.source !== 'ADSL' && unit === 'patients';
  const totals = (d: typeof d0) =>
    d && d.level === 'subject' && d.buckets.every((b) => typeof b.total === 'number')
      ? d.buckets.map((b) => b.total!)
      : null;
  // both dimensions subject-level: a bucket total mixes the other dimension's categories, so
  // the denominator is the combination's own patients; without them, counts (no rate)
  const bothSubject = overlapping && d0?.level === 'subject' && d1?.level === 'subject';
  const joint = ctx.joint;
  const rateCell =
    bothSubject && joint
      ? x.map((xi) => series.map((sj) => joint.get(JSON.stringify([xi.key, sj.key])) ?? 0))
      : null;
  const rateSeries = overlapping && !bothSubject ? totals(d1) : null;
  const rateX = overlapping && !bothSubject && !rateSeries ? totals(d0) : null;
  return {
    hidden0: !!d0 && by[0]?.missing === false,
    unit,
    overlapping,
    rate: rateCell
      ? { along: 'cell', den: rateCell }
      : rateSeries
        ? { along: 'series', den: rateSeries }
        : rateX
          ? { along: 'x', den: rateX }
          : null,
    field0: d0?.field ?? null,
    field1: d1?.field ?? null,
    interval0: by[0]?.interval,
    interval1: by[1]?.interval,
    x,
    series,
    values,
    groupCount: r.group.count,
    total: num(r.total.value),
    hiddenNote: hidden,
  };
}

/** The table view: rows = first dimension, a column per second-dimension bucket, then the
 * row's margin. Every number is an engine count. */
export function aggregateTable(m: AggModel, ctx: Ctx): TableModel {
  const t = ctx.labels.t;
  const two = m.field1 !== null;
  return {
    columns: [
      { label: m.field0 ? ctx.labels.field(m.field0, m.interval0) : '', numeric: false },
      ...(two ? m.series.map((s) => ({ label: s.label, numeric: true })) : []),
      { label: two ? t('total') : m.series[0]!.label, numeric: true },
    ],
    rows: [
      ...m.x.map((xi, i) => ({
        head: xi.label,
        cells: [
          ...(two ? m.values[i]!.map((v) => cell(ctx.labels.fmt.int(v), v)) : []),
          cell(ctx.labels.fmt.int(xi.margin), xi.margin),
        ],
      })),
      ...(m.rate?.along === 'series' && two
        ? [
            {
              head: t('denominator'),
              cells: [
                ...(m.rate.den as number[]).map((d) => cell(ctx.labels.fmt.int(d), d)),
                cell(''),
              ],
            },
          ]
        : []),
      // the combination's patients, under the counts: numerator above, denominator below
      ...(m.rate?.along === 'cell'
        ? m.x.map((xi, i) => ({
            head: t('denominatorCell', { label: xi.label }),
            cells: [
              ...(m.rate!.den as number[][])[i]!.map((d) => cell(ctx.labels.fmt.int(d), d)),
              cell(''),
            ],
          }))
        : []),
    ],
  };
}

function summaryText(m: AggModel, ctx: Ctx): string {
  const f = ctx.labels.fmt;
  const parts = m.x.filter((x) => x.drawn).map((x) => `${x.label} ${f.int(x.margin)}`);
  const what = [
    m.field0 ? ctx.labels.field(m.field0, m.interval0, 'text') : null,
    m.field1 ? ctx.labels.field(m.field1, m.interval1, 'text') : null,
  ].filter((x): x is string => x !== null);
  return ctx.labels.t('summary.aggregate', {
    what: what.join(' × ') || ctx.labels.t('allPatients'),
    n: f.int(m.groupCount),
    list: joinList(parts, ctx),
  });
}

function legendOf(m: AggModel, ctx: Ctx, form: AggForm): LegendItem[] {
  const item = (c: Cat): LegendItem => ({
    label: c.label,
    token: c.token,
    hatch: c.token === 'bor-ne',
    pattern: c.pattern,
  });
  // one dimension: only a pie needs a key (bars carry the categories on their axis)
  if (m.field1 === null) return form === 'pie' ? xs(m).map((i) => item(m.x[i]!)) : [];
  const items = ss(m).map((j) => item(m.series[j]!));
  if (m.hiddenNote && form !== 'pie')
    items.push({
      label: ctx.labels.t('notShown', { name: ctx.labels.value(m.field1, null) }),
      token: 'data-na',
      ghost: true,
    });
  return items;
}

export function aggregateBuild(
  r: AggregateResult,
  req: unknown,
  form: AggForm,
  orientation: Orientation,
  ctx: Ctx,
): Built {
  const m = aggregateModel(r, req, ctx);
  if (!m) return { state: 'empty', reason: 'summary', table: null, summary: '' };
  const table = aggregateTable(m, ctx);
  const summary = summaryText(m, ctx);
  if (m.groupCount === 0) return { state: 'empty', reason: 'group', table, summary };
  if (m.x.length * m.series.length > MAX_DRAWN_CELLS)
    return { state: 'empty', reason: 'toomany', table, summary };
  if (m.total === 0 || !Number.isFinite(m.total))
    return { state: 'empty', reason: 'nodata', table, summary };
  if (m.overlapping && (form === 'stacked' || form === 'stacked100' || form === 'pie'))
    return { state: 'empty', reason: 'overlap', table, summary };
  if (form === 'pie' && (m.field1 === null ? m.hidden0 : m.hiddenNote))
    return { state: 'status', text: ctx.labels.t('pieHidden'), table, summary };
  const edges = form === 'histogram' && binsOf(m);
  const option =
    form === 'pie'
      ? pieOption(m, ctx)
      : form === 'line'
        ? lineOption(m, ctx)
        : edges
          ? histogramOption(m, edges, ctx)
          : barOption(m, form, form === 'histogram' ? 'v' : orientation, ctx);
  const notes = m.hiddenNote && form === 'stacked100' ? [ctx.labels.t('hiddenMissing')] : [];
  // a histogram on edges has no place for the missing bucket: its count goes under the chart
  const missing = m.x.find((x) => x.key === null);
  if (edges && missing && missing.margin > 0)
    notes.push(ctx.labels.t('missingCount', { n: ctx.labels.fmt.int(missing.margin) }));
  return {
    state: 'chart',
    option,
    table,
    summary,
    legend: legendOf(m, ctx, form),
    height: 0,
    notes,
  };
}

const xs = (m: AggModel) => m.x.map((x, i) => i).filter((i) => m.x[i]!.drawn);
const ss = (m: AggModel) => m.series.map((s, j) => j).filter((j) => m.series[j]!.drawn);

function barOption(m: AggModel, form: AggForm, o: Orientation, ctx: Ctx): Record<string, unknown> {
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const xi = xs(m);
  const sj = ss(m);
  const stacked = form === 'stacked' || form === 'stacked100';
  const pct = form === 'stacked100';
  const one = m.field1 === null;
  const hist = form === 'histogram';
  const rate = m.rate;
  const rateDen = (i: number, j: number): number =>
    rate!.along === 'cell'
      ? rate!.den[i]![j]!
      : rate!.along === 'series'
        ? rate!.den[j]!
        : rate!.den[i]!;
  const rateName = rate?.along === 'cell' ? t('rateAxisCell') : t('rateAxis');
  const catAxis = {
    type: 'category',
    data: xi.map((i) => (hist ? histTick(m.x[i]!.label) : m.x[i]!.label)),
    name: m.field0 ? ctx.labels.field(m.field0, m.interval0) : '',
    nameLocation: 'middle',
    nameGap: o === 'v' ? 32 : 0,
    axisTick: { show: false },
    axisLabel: { interval: hist ? 'auto' : 0, hideOverlap: true },
    inverse: o === 'h',
  };
  const valAxis = {
    type: 'value',
    min: 0,
    max: pct ? 1 : undefined,
    minInterval: pct || rate ? undefined : 1,
    axisLabel:
      pct || rate
        ? { formatter: (v: number) => f.pct0(v) }
        : { formatter: (v: number) => f.int(v) },
    name: pct ? t('shareOfCategory') : rate ? rateName : t(m.unit),
    nameLocation: 'end',
    nameTextStyle: { align: o === 'v' ? 'left' : 'right' },
  };
  if (o === 'h') {
    catAxis.name = '';
    (catAxis as Record<string, unknown>).axisLine = { show: false };
  }
  const left = o === 'h' ? Math.max(80, ctx.labelWidth) : 56;
  // horizontal bars on a phone: as many ticks as the plot's width has room for, none drawn over
  // another, and the axis name on a line of its own under them
  const bare = o === 'h' && ctx.narrow;
  if (bare)
    Object.assign(valAxis, {
      splitNumber: tickCount(ctx.width - left - 24),
      nameLocation: 'middle',
      nameGap: 32,
      nameTextStyle: { align: 'center' },
      axisLabel: { ...valAxis.axisLabel, hideOverlap: true },
    });
  const radius = stacked || o === 'h' ? 0 : o === 'v' ? [3, 3, 0, 0] : 0;
  // few categories get wider bars (a stacked bar about 112 px, a grouped bar 40 px)
  const barMax = hist
    ? 48
    : stacked
      ? xi.length <= 3
        ? 112
        : xi.length <= 6
          ? 56
          : 24
      : xi.length <= 3
        ? 40
        : 24;
  const series = sj.map((j) => {
    const s = m.series[j]!;
    return {
      type: 'bar',
      name: s.label,
      stack: stacked ? 'all' : undefined,
      barMaxWidth: barMax,
      barCategoryGap: hist ? '6%' : '30%',
      barGap: '8%',
      emphasis: { disabled: true },
      itemStyle: { borderRadius: radius },
      data: xi.map((i) => {
        const v = m.values[i]![j]!;
        // one dimension: one colour (the missing bucket keeps its own)
        const c = one ? m.x[i]! : s;
        const style = one
          ? fillStyle(c.key === null ? 'data-na' : 'data-2', ctx)
          : fillStyle(c.token, ctx, c.pattern);
        return {
          value: pct ? share(v, m.x[i]!.margin) : rate ? share(v, rateDen(i, j)) : v,
          itemStyle: { ...style, borderRadius: radius },
          raw: v,
        };
      }),
    };
  });
  const tooltip = {
    trigger: 'item',
    formatter: (p: { dataIndex: number; seriesIndex: number }) => {
      const i = xi[p.dataIndex]!;
      const j = sj[p.seriesIndex]!;
      const v = m.values[i]![j]!;
      const head = one ? m.x[i]!.label : `${m.x[i]!.label} · ${m.series[j]!.label}`;
      if (rate)
        return `<div style="margin-bottom:4px">${esc(head)}</div>${tipRow(t(m.unit), f.int(v))}${tipRow(
          rateName,
          `${f.pct(share(v, rateDen(i, j)))} (${f.int(v)} / ${f.int(rateDen(i, j))})`,
        )}`;
      const den = one ? (m.unit === 'records' ? m.total : m.groupCount) : m.x[i]!.margin;
      return `<div style="margin-bottom:4px">${esc(head)}</div>${tipRow(t(m.unit), f.int(v))}${tipRow(
        one ? t(m.unit === 'records' ? 'shareOfRecords' : 'shareOfGroup') : t('shareOfCategory'),
        f.pct(share(v, den)),
      )}`;
    },
  };
  return {
    animation: false,
    grid: { left, right: 24, top: 28, bottom: o === 'v' || bare ? 48 : 24, containLabel: false },
    xAxis: o === 'v' ? catAxis : valAxis,
    yAxis: o === 'v' ? valAxis : catAxis,
    tooltip,
    series,
  };
}

/** The bins of a histogram when every bin of the axis has two finite edges; else null (the
 * histogram is then drawn as category bars). */
function binsOf(m: AggModel): { lo: number; hi: number; ticks: number[] } | null {
  const bins = m.x.filter((x) => x.key !== null);
  if (!bins.length || bins.some((b) => b.lo === null || b.hi === null)) return null;
  const edges = [bins[0]!.lo!, ...bins.map((b) => b.hi!)];
  return { lo: edges[0]!, hi: edges[edges.length - 1]!, ticks: histTicks(edges) };
}

/** A histogram on a number axis: each bin a rectangle from its lower to its upper edge, so the
 * ticks sit on the bin edges. */
function histogramOption(
  m: AggModel,
  e: { lo: number; hi: number; ticks: number[] },
  ctx: Ctx,
): Record<string, unknown> {
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const bins = m.x.filter((x) => x.key !== null);
  const fill = fillStyle('data-2', ctx);
  return {
    animation: false,
    grid: { left: 56, right: 24, top: 28, bottom: 48 },
    xAxis: {
      type: 'value',
      min: e.lo,
      max: e.hi,

      name: m.field0 ? ctx.labels.field(m.field0, m.interval0) : '',
      nameLocation: 'middle',
      nameGap: 32,
      splitLine: { show: false },
      axisLine: { show: true },
      // ticks only on bin edges (unequal breaks included), a tidy subset when there are many
      axisTick: { show: true, customValues: e.ticks },
      axisLabel: { customValues: e.ticks, formatter: (v: number) => f.edge(v), hideOverlap: true },
    },
    yAxis: {
      type: 'value',
      min: 0,
      minInterval: 1,
      name: t(m.unit),
      nameTextStyle: { align: 'left' },
      axisLabel: { formatter: (v: number) => f.int(v) },
    },
    tooltip: {
      trigger: 'item',
      formatter: (p: { dataIndex: number }) => {
        const b = bins[p.dataIndex]!;
        return `<div style="margin-bottom:4px">${esc(b.label)}</div>${tipRow(t(m.unit), f.int(b.margin))}${tipRow(
          t(m.unit === 'records' ? 'shareOfRecords' : 'shareOfGroup'),
          f.pct(share(b.margin, m.unit === 'records' ? m.total : m.groupCount)),
        )}`;
      },
    },
    series: [
      {
        type: 'custom',
        name: m.field0 ?? '',
        encode: { x: [0, 1], y: 2 },
        data: bins.map((b) => ({ value: [b.lo, b.hi, b.margin] })),
        renderItem: (
          params: { dataIndex: number },
          api: { coord: (v: [number, number]) => [number, number] },
        ) => {
          const b = bins[params.dataIndex]!;
          const [x0, y0] = api.coord([b.lo!, 0]);
          const [x1, y1] = api.coord([b.hi!, b.margin]);
          return {
            type: 'rect',
            name: 'bin',
            shape: {
              x: x0 + 1,
              y: y1,
              width: Math.max(0, x1 - x0 - 2),
              height: y0 - y1,
              r: [3, 3, 0, 0],
            },
            style: { fill: fill['color'] as string },
          };
        },
      },
    ],
  };
}

/** Histogram ticks show the lower edge only: "[30, 35)" -> "30". */
function histTick(label: string): string {
  const m = /^[[(]([^,]+),/.exec(label);
  return m ? m[1]! : label;
}

function pieOption(m: AggModel, ctx: Ctx): Record<string, unknown> {
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const one = m.field1 === null;
  const rows = one ? [-1] : xs(m);
  const centers = pieCenters(rows.length);
  const radius = pieRadius(rows.length);
  const series = rows.map((i, n) => {
    const slices = one
      ? xs(m).map((k) => ({ cat: m.x[k]!, v: m.values[k]![0]! }))
      : ss(m).map((j) => ({ cat: m.series[j]!, v: m.values[i]![j]! }));
    const den = one ? (m.unit === 'records' ? m.total : m.groupCount) : m.x[i]!.margin;
    return {
      type: 'pie',
      name: one ? '' : m.x[i]!.label,
      center: [centers[n], '52%'],
      radius,
      avoidLabelOverlap: true,
      startAngle: 90,
      clockwise: true,
      label: { show: false },
      emphasis: { disabled: true },
      itemStyle: { borderColor: ctx.palette['surface-panel'], borderWidth: 1 },
      title: one ? undefined : m.x[i]!.label,
      data: slices
        .filter((s) => s.v > 0)
        .map((s) => ({
          name: s.cat.label,
          value: s.v,
          itemStyle: fillStyle(s.cat.token, ctx, s.cat.pattern),
          tip: `${tipRow(s.cat.label, f.int(s.v))}${tipRow(
            one
              ? t(m.unit === 'records' ? 'shareOfRecords' : 'shareOfGroup')
              : t('shareOfCategory'),
            f.pct(share(s.v, den)),
          )}`,
        })),
    };
  });
  return {
    animation: false,
    tooltip: {
      trigger: 'item',
      formatter: (p: { seriesName: string; data: { tip: string } }) =>
        `${p.seriesName ? `<div style="margin-bottom:4px">${esc(p.seriesName)}</div>` : ''}${p.data.tip}`,
    },
    title: one
      ? undefined
      : rows.map((i, n) => ({
          text: m.x[i]!.label,
          left: centers[n],
          top: 0,
          textAlign: 'center',
          textStyle: { fontSize: 14, fontWeight: 500, color: ctx.palette['ink-1'] },
        })),
    series,
  };
}

function lineOption(m: AggModel, ctx: Ctx): Record<string, unknown> {
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const xi = xs(m);
  const sj = ss(m);
  const one = m.field1 === null;
  return {
    animation: false,
    grid: { left: 56, right: 24, top: 28, bottom: 48 },
    xAxis: {
      type: 'category',
      data: xi.map((i) => m.x[i]!.label),
      name: m.field0 ? ctx.labels.field(m.field0, m.interval0) : '',
      nameLocation: 'middle',
      nameGap: 32,
      boundaryGap: false,
      axisLabel: { hideOverlap: true },
    },
    yAxis: {
      type: 'value',
      min: 0,
      minInterval: 1,
      name: t(m.unit),
      nameTextStyle: { align: 'left' },
      axisLabel: { formatter: (v: number) => f.int(v) },
    },
    tooltip: {
      trigger: 'axis',
      formatter: (ps: { dataIndex: number; seriesIndex: number }[]) => {
        const i = xi[ps[0]?.dataIndex ?? 0]!;
        return `<div style="margin-bottom:4px">${esc(m.x[i]!.label)}</div>${ps
          .map((p) =>
            tipRow(
              one ? t(m.unit) : m.series[sj[p.seriesIndex]!]!.label,
              f.int(m.values[i]![sj[p.seriesIndex]!]!),
            ),
          )
          .join('')}`;
      },
    },
    series: sj.map((j) => {
      const s = m.series[j]!;
      const arm = armStyleOf(m.field1, s.key);
      const color = ctx.palette[one ? 'data-1' : s.token];
      return {
        type: 'line',
        name: s.label,
        showSymbol: true,
        symbol: arm?.symbol ?? 'circle',
        symbolSize: 5,
        emphasis: { disabled: true },
        lineStyle: { color, width: 2, type: arm?.dash ?? 'solid' },
        itemStyle: { color },
        data: xi.map((i) => ({
          value: m.values[i]![j]!,
          itemStyle: m.x[i]!.key === null ? { color: ctx.palette['data-na'] } : undefined,
        })),
      };
    }),
  };
}
