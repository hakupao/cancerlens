/**
 * km result -> Kaplan-Meier chart: step lines from the result's rows, censoring ticks at the rows
 * with censorings, the median guides where the engine reports a median (none where it is not
 * reached), an optional confidence band from the rows' `lower` / `upper`, and the risk table
 * from the result's `atRisk`. The y axis is in percent, the x axis in months. The chart has no
 * tooltip: the analysis page reads the curves with its crosshair (`analysis/Crosshair.tsx`).
 */
import type { KmCurve, KmResult } from '../../../engine/analysis/index.ts';
import { toMonths } from '../format.ts';
import { guidesCross, KM_GRID, KM_HEIGHT, KM_NAME_FONT, kmNameGap } from '../layout.ts';
import { armStyleOf, KM_LEVEL_STYLE, type Token } from '../tokens.ts';
import { joinList, tokenOf } from './common.ts';
import {
  cell,
  rangeCell,
  type Built,
  type Ctx,
  type LegendItem,
  type TableModel,
} from './types.ts';

/** What the builder reads of a `km` result: the trial's request result, or the cohort's rwOS
 * curves (`engine/analysis/rwd-overview.ts`, no population). */
export type KmInput = Pick<KmResult, 'by' | 'reverse' | 'riskTimes' | 'curves'> & {
  param: string;
  group: { count: number };
  /** Every level of `by` in a fixed order (the cohort's cancers): a curve's colour and line type
   * are those of its level's place in this list, whichever curves have patients, so a level keeps
   * its colour in every group. Without it, by the place among the curves drawn. */
  levels?: readonly string[];
};

export interface KmCurveModel {
  /** The curve's place in the result (`r.curves`). */
  index: number;
  label: string;
  token: Token;
  wash: Token | null;
  dash: number[] | null;
  /** [months, survival] from (0, 1) through every row. */
  line: [number, number][];
  /** Rows with a censoring: [months, survival]. */
  censors: [number, number][];
  /** Pointwise interval per row: [months, lower, upper] (rows with an interval only). */
  band: [number, number, number][];
  n: number;
  events: number;
  median: KmCurve['median'];
  atRisk: { t: number; n: number }[];
}
export interface KmModel {
  param: string;
  reverse: boolean;
  /** The curves drawn: the levels with patients (a level of the field no patient of the group
   * has would be a flat line at 100%), as on Table 1 and the forest plot. */
  curves: KmCurveModel[];
  /** Every curve of the result, the empty ones too: the table view. */
  allCurves: KmCurveModel[];
  riskTimes: number[];
  groupCount: number;
  xMax: number;
}

/** The plot's right margin, where the arms' names are. */
const KM_RIGHT = 96;
/** The right margin without names (on a phone): room for the last tick. */
export const KM_RIGHT_BARE = 24;
/** The left margin on a phone: the y axis' labels only. Below 600 px every KM chart, the arms'
 * too, has no names beside the plot (the legend above names the curves) and each risk-table name
 * on a line of its own above its numbers (RiskTable), so the chart fits the tile whatever the
 * names' length (D61 ① ⑤). */
export const KM_AXIS_LEFT = 48;

/** Curves by another field than the arm: some curve drawn (with patients) is not an arm. */
export const kmByField = (r: KmInput): boolean =>
  r.by !== null && r.curves.some((c) => c.n > 0 && !armStyleOf(r.by, c.key));

/** Line types of curves by another field than the arm, by the level's place: no two curves of a
 * chart (up to five) differ by colour alone. Their colours (`KM_LEVEL_STYLE`) repeat after four,
 * so colour and line type together repeat only after twenty curves. */
export const LEVEL_DASH: readonly (number[] | null)[] = [
  null,
  [6, 4],
  [2, 3],
  [10, 3, 2, 3],
  [1, 5],
];

/** One name's height on the survival scale, from the name's size and the chart's height
 * (`layout.ts`). */
export const NAME_GAP = kmNameGap(KM_NAME_FONT, KM_HEIGHT);

/** A name further than this from its curve's end (survival scale, or a curve ending more than a
 * month before the plot's end) is joined to it by a thin guide line. */
export const GUIDE_FROM = 0.01;

/** The heights of the curves' names (survival scale), from their ends: in the same order, each at
 * least NAME_GAP from the next, as close to its curve's end as that allows (the names of curves
 * ending at the same height are spread around it). Given the ends' times (`xs`) and the names'
 * place (`at`, months), the order also keeps the guide lines from the ends to the names apart:
 * of curves ending at the same height the one ending sooner is named higher, and two names
 * whose guide lines would cross trade places. */
export function nameHeights(ends: number[], xs?: number[], at = 0): number[] {
  const order = ends
    .map((y, i) => ({ y, i }))
    .sort((a, b) => b.y - a.y || (xs ? xs[a.i]! - xs[b.i]! : 0) || a.i - b.i);
  const ys = order.map((o) => o.y);
  // down from the top, then back up from the bottom where the column ran below the axis
  for (let k = 1; k < ys.length; k++) ys[k] = Math.min(ys[k]!, ys[k - 1]! - NAME_GAP);
  const low = 0;
  if (ys.length && ys[ys.length - 1]! < low) {
    ys[ys.length - 1] = low;
    for (let k = ys.length - 2; k >= 0; k--) ys[k] = Math.max(ys[k]!, ys[k + 1]! + NAME_GAP);
  }
  if (xs) {
    const crosses = (a: number, b: number, ha: number, hb: number) =>
      guidesCross([xs[a]!, ends[a]!, ha], [xs[b]!, ends[b]!, hb], at);
    for (let pass = 0, changed = true; changed && pass < order.length; pass++) {
      changed = false;
      for (let k = 1; k < order.length; k++)
        for (let j = 0; j < k; j++)
          if (crosses(order[j]!.i, order[k]!.i, ys[j]!, ys[k]!)) {
            [order[j], order[k]] = [order[k]!, order[j]!];
            changed = true;
          }
    }
  }
  const out = new Array<number>(ends.length);
  order.forEach((o, k) => (out[o.i] = ys[k]!));
  return out;
}

export function kmModel(r: KmInput, ctx: Ctx): KmModel {
  // colours and line types by the place among the curves drawn
  let drawn = 0;
  const allCurves = r.curves.map((c, index): KmCurveModel => {
    const place = c.n > 0 ? drawn++ : -1;
    const fixed = r.levels && typeof c.key === 'string' ? r.levels.indexOf(c.key) : -1;
    const i = fixed >= 0 ? fixed : place;
    const arm = armStyleOf(r.by, c.key);
    // by another field: a colour of its own by the curve's place (a missing value stays neutral)
    const level =
      r.by !== null && !arm && !c.missing
        ? KM_LEVEL_STYLE[Math.max(i, 0) % KM_LEVEL_STYLE.length]!
        : null;
    const token: Token = arm
      ? arm.token
      : r.by === null
        ? 'data-1'
        : (level?.token ?? tokenOf(r.by, null, Math.max(i, 0)));
    return {
      index,
      label:
        r.by === null
          ? ctx.labels.t('allPatients')
          : ctx.labels.value(r.by, c.missing ? null : c.key),
      token,
      wash: arm?.wash ?? level?.wash ?? null,
      dash: arm ? arm.dash : r.by === null ? null : LEVEL_DASH[Math.max(i, 0) % LEVEL_DASH.length]!,
      line: [[0, 1], ...c.rows.map((row): [number, number] => [toMonths(row.t), row.surv])],
      censors: c.rows
        .filter((row) => row.nCensor > 0)
        .map((row): [number, number] => [toMonths(row.t), row.surv]),
      band: c.rows
        .filter((row) => row.lower !== null && row.upper !== null)
        .map((row): [number, number, number] => [toMonths(row.t), row.lower!, row.upper!]),
      n: c.n,
      events: c.events,
      median: c.median,
      atRisk: c.atRisk,
    };
  });
  const last = Math.max(0, ...r.curves.flatMap((c) => c.rows.map((row) => row.t)), ...r.riskTimes);
  return {
    param: r.param,
    reverse: r.reverse,
    curves: allCurves.filter((c) => c.n > 0),
    allCurves,
    riskTimes: r.riskTimes,
    groupCount: r.group.count,
    // half a month past the last time: no empty tick after the data
    xMax: toMonths(last) + 0.5,
  };
}

export function kmTable(m: KmModel, ctx: Ctx): TableModel {
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  return {
    columns: [
      { label: '', numeric: false },
      { label: 'n', numeric: true },
      { label: t(m.reverse ? 'km.censored' : 'km.events'), numeric: true },
      { label: t('km.medianMonths'), numeric: true },
      { label: t('ci95'), numeric: true },
      ...m.riskTimes.map((rt) => ({
        label: t('km.atRiskAt', { m: f.monthsShort(rt) }),
        numeric: true,
      })),
    ],
    rows: m.allCurves.map((c) => ({
      head: c.label,
      cells: [
        cell(f.int(c.n), c.n),
        cell(f.int(c.events), c.events),
        cell(f.months(c.median.t), c.median.t),
        rangeCell(f.monthsRange(c.median.lower, c.median.upper), c.median.lower, c.median.upper),
        ...c.atRisk.map((a) => cell(f.int(a.n), a.n)),
      ],
    })),
  };
}

export function kmBuild(
  r: KmInput,
  ctx: Ctx,
  /** `medianRight`: the "Median" label at the right end of the 50% line, not the left (the
   * cohort's long axis, where a curve can cross 50% close to the y axis, over the label). */
  opts: { band: boolean; medianRight?: boolean },
): Built {
  const m = kmModel(r, ctx);
  const table = kmTable(m, ctx);
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const summary = t('summary.km', {
    param: r.param,
    list: joinList(
      m.curves.map((c) =>
        t('summary.kmCurve', {
          label: c.label,
          n: f.int(c.n),
          events: f.int(c.events),
          median:
            c.median.t === null
              ? t('km.medianNotReached')
              : t('km.medianValue', { m: f.months(c.median.t) }),
        }),
      ),
      ctx,
    ),
  });
  if (m.groupCount === 0 || m.curves.length === 0 || m.curves.every((c) => c.n === 0))
    return { state: 'empty', reason: m.groupCount === 0 ? 'group' : 'nodata', table, summary };
  const p = ctx.palette;
  const series: Record<string, unknown>[] = [];
  // Curves by another field than the arm: the names in one column right of the plot, each at the
  // height of its curve's end, moved apart where they would overlap (one series, so they can be),
  // so every curve is named and none is told apart by colour alone. The arms keep their names at
  // the curves' ends. On a phone (`ctx.narrow`) neither: the curves are named by the legend above
  // the chart only (each with its line type, not by colour alone), and the risk table's names go
  // on lines of their own, so the plot starts after the axis' labels (KM_AXIS_LEFT).
  const byField = kmByField(r);
  const column = byField && !ctx.narrow;
  m.curves.forEach((c, i) => {
    const color = p[c.token];
    if (opts.band && c.band.length) {
      const stack = `band${i}`;
      series.push({
        type: 'line',
        step: 'end',
        stack,
        silent: true,
        symbol: 'none',
        lineStyle: { opacity: 0 },
        tooltip: { show: false },
        data: c.band.map(([x, lo]) => [x, lo]),
      });
      series.push({
        type: 'line',
        step: 'end',
        stack,
        silent: true,
        symbol: 'none',
        lineStyle: { opacity: 0 },
        areaStyle: { color: p[c.wash ?? 'line-grid'], opacity: 1 },
        tooltip: { show: false },
        data: c.band.map(([x, lo, hi]) => [x, hi - lo]),
      });
    }
    series.push({
      type: 'line',
      name: c.label,
      step: 'end',
      showSymbol: false,
      z: 4 + i,
      data: c.line,
      lineStyle: { color, width: 2, type: c.dash ?? 'solid' },
      itemStyle: { color },
      emphasis: { disabled: true },
      endLabel: {
        show: !byField && !ctx.narrow,
        formatter: c.label,
        color: p['ink-1'],
        fontSize: 14,
        fontWeight: 500,
        fontFamily: p.font,
        distance: 8,
      },
      labelLayout: { moveOverlap: 'shiftY' },
    });
    series.push({
      type: 'scatter',
      name: `${c.label} · ${t('km.censoredMark')}`,
      silent: true,
      z: 5 + i,
      tooltip: { show: false },
      symbol: 'rect',
      symbolSize: [1.5, 8],
      itemStyle: { color },
      data: c.censors,
    });
  });
  const ends = m.curves.map((c) => c.line[c.line.length - 1]!);
  const names = column
    ? nameHeights(
        ends.map((e) => e[1]),
        ends.map((e) => e[0]),
        m.xMax,
      )
    : [];
  // a name moved away from its curve's end, or a curve ending early: a thin neutral guide line
  // from the end of the curve to its name
  if (column)
    m.curves.forEach((c, i) => {
      const [xEnd, yEnd] = c.line[c.line.length - 1]!;
      if (Math.abs(names[i]! - yEnd) <= GUIDE_FROM && m.xMax - xEnd <= 1) return;
      series.push({
        type: 'line',
        silent: true,
        symbol: 'none',
        clip: false,
        z: 3,
        tooltip: { show: false },
        lineStyle: { color: p['line-axis'], width: 1, type: 'solid' },
        data: [
          [xEnd, yEnd],
          [m.xMax, names[i]!],
        ],
      });
    });
  if (column)
    series.push({
      type: 'scatter',
      silent: true,
      symbolSize: 0,
      clip: false,
      z: 7,
      tooltip: { show: false },
      data: m.curves.map((c, i) => ({
        name: c.label,
        value: [m.xMax, names[i]!],
        label: {
          show: true,
          position: 'right',
          distance: 8,
          formatter: c.label,
          color: p['ink-1'],
          fontSize: KM_NAME_FONT,
          fontWeight: 500,
          fontFamily: p.font,
        },
      })),
    });
  const meds = m.curves
    .filter((c) => c.median.t !== null)
    .map((c) => ({ x: toMonths(c.median.t!), color: p[c.token], text: f.months(c.median.t) }))
    .sort((a, b) => a.x - b.x);
  const reached = meds.length > 0;
  // more than two curves: their medians' numbers would overlap on the axis; the lines stay, in
  // their curves' colours, and the numbers are in the table view (a note under the chart says
  // so: over the plot it would cross the curves)
  const many = m.curves.length > 2;
  series.push({
    type: 'line',
    data: [],
    silent: true,
    markLine: {
      symbol: 'none',
      silent: true,
      label: { show: false },
      lineStyle: { width: 1, type: 'solid' },
      data: reached
        ? [
            [
              { coord: [0, 0.5], lineStyle: { color: p['line-axis'] } },
              { coord: [meds[meds.length - 1]!.x, 0.5] },
            ],
            ...meds.map((d) => [
              { coord: [d.x, 0.5], lineStyle: { color: d.color } },
              { coord: [d.x, 0] },
            ]),
          ]
        : [],
    },
  });
  series.push({
    type: 'scatter',
    silent: true,
    symbolSize: 0,
    z: 6,
    tooltip: { show: false },
    data: [
      {
        value: [opts.medianRight ? m.xMax : 0, 0.5],
        label: {
          show: true,
          position: opts.medianRight ? 'insideBottomRight' : 'insideBottomLeft',
          offset: opts.medianRight ? [-6, -4] : [6, -4],
          formatter: reached ? t('km.median') : t('km.medianNR'),
          color: p['ink-2'],
          fontSize: 14,
          fontFamily: p.font,
        },
      },
      ...(many ? [] : meds).map((d, i) => ({
        value: [d.x, 0.06],
        label: {
          show: true,
          position: i === meds.length - 1 ? 'right' : 'left',
          distance: 6,
          formatter: d.text,
          color: p['ink-1'],
          fontSize: 14,
          fontWeight: 500,
          fontFamily: p.font,
        },
      })),
    ],
  });
  const option = {
    animation: false,
    // the column of names takes the width of the longest, measured: the label column on the
    // left is measured on the same names (its width less its swatch and gaps, ViewTile), here
    // with room for the heavier weight of the names and their distance from the plot
    grid: {
      left: ctx.narrow ? KM_AXIS_LEFT : ctx.labelWidth,
      right: column
        ? Math.max(KM_RIGHT, Math.ceil((ctx.labelWidth - 50) * 1.08) + 16)
        : byField || ctx.narrow
          ? KM_RIGHT_BARE
          : KM_RIGHT,
      top: KM_GRID.top,
      bottom: KM_GRID.bottom,
    },
    xAxis: {
      type: 'value',
      min: 0,
      max: m.xMax,
      interval: 3,
      name: t(m.param === 'DOR' && !m.reverse ? 'km.xDor' : 'km.x'),
      nameLocation: 'middle',
      nameGap: 28,
      splitLine: { show: false },
      axisLabel: { formatter: (v: number) => f.int(v), showMaxLabel: false },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 1,
      interval: 0.25,
      name: t(m.param === 'OS' && !m.reverse ? 'km.yOS' : 'km.y'),
      nameTextStyle: { align: 'left' },
      axisLabel: { formatter: (v: number) => f.pct0(v) },
    },
    series,
  };
  const legend: LegendItem[] = m.curves.map((c) => ({
    label: c.label,
    token: c.token,
    line: true,
    dash: c.dash,
  }));
  // the levels left out, said in words (the table view lists them with n = 0)
  const empty = m.allCurves.filter((c) => c.n === 0).map((c) => c.label);
  const notes = [
    ...(many && reached ? [t('km.medianInTable')] : []),
    ...(empty.length ? [t('km.notDrawn', { list: joinList(empty, ctx) })] : []),
  ];
  return { state: 'chart', option, table, summary, legend, height: 0, notes };
}
