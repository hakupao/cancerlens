/**
 * The two further analyses of the analysis page as charts, table views and text summaries (pure,
 * no DOM): the cumulative incidence curves of the competing-risk tile and the cut-point
 * comparison of the ORV-BM1 tile. Every number is a field of the engine's results
 * (`competing.ts`); the curves are read as step functions (`cifAt`). Loaded on demand with the
 * engine functions it runs (`CompetingSection.tsx`), so the rest of the page does not carry
 * them; the two runs are timed (performance measures `cl-cif`, `cl-cutpoint`).
 */
import type { CutRow, CutSide } from '../../engine/analysis/competing.ts';
import { joinList } from '../charts/build/common.ts';
import {
  cell,
  rangeCell,
  type Ctx,
  type LegendItem,
  type TableModel,
} from '../charts/build/types.ts';
import { toMonths } from '../charts/format.ts';
import type { T } from '../charts/labels.ts';
import { KM_GRID, logRange } from '../charts/layout.ts';
import { ARM_STYLE } from '../charts/tokens.ts';
import type { CifChoice } from './address.ts';
import {
  cifAt,
  cifRun as runCif,
  cutRow,
  cutRun as runCuts,
  type CifRun,
  type CutRun,
  type Sets,
} from './competing.ts';

/** The competing-risk analysis of the group, timed (performance measure `cl-cif`). */
export function cifRun(sets: Sets, subjects: ReadonlySet<string>, choice: CifChoice): CifRun {
  const start = performance.now();
  const r = runCif(sets, subjects, choice);
  performance.measure('cl-cif', { start, end: performance.now() });
  return r;
}

/** The 13 cuts of the group, timed (performance measure `cl-cutpoint`: the slider's cost is
 * this, once per group; a step of the slider computes nothing). */
export function cutRun(sets: Sets, subjects: ReadonlySet<string>): CutRun | null {
  const start = performance.now();
  const r = runCuts(sets, subjects);
  performance.measure('cl-cutpoint', { start, end: performance.now() });
  return r;
}

export const CIF_HEIGHT = 360;
/** The arms' names at the curves' ends (none on a phone: the legend names them). */
const CIF_RIGHT = 96;
const CIF_RIGHT_BARE = 24;
const CIF_LEFT = 56;

/** The y axis' top: the smallest of these at or above every estimate and interval end, so a rare
 * cause (a few per cent) is not drawn flat along the bottom of a 0–100% axis. */
const Y_TOPS: readonly [number, number][] = [
  [0.05, 0.01],
  [0.1, 0.02],
  [0.2, 0.05],
  [0.3, 0.1],
  [0.4, 0.1],
  [0.5, 0.1],
  [0.6, 0.2],
  [0.8, 0.2],
  [1, 0.25],
];
export function yTop(values: number[]): { max: number; interval: number } {
  const hi = Math.max(0, ...values.filter((v) => Number.isFinite(v)));
  const [max, interval] = Y_TOPS.find(([m]) => hi <= m + 1e-12) ?? Y_TOPS[Y_TOPS.length - 1]!;
  return { max, interval };
}

export interface CifBuilt {
  option: Record<string, unknown>;
  table: TableModel;
  summary: string;
  legend: LegendItem[];
}

/** The competing-risk tile. `tc`: the `competing.cif` texts. */
export function cifBuild(
  run: CifRun,
  ctx: Ctx,
  tc: T,
  opts: { band: boolean; title: string },
): CifBuilt {
  const f = ctx.labels.fmt;
  const p = ctx.palette;
  const armName = (key: string) => ctx.labels.value('ADSL.TRT01P', key);
  const drawn = run.arms.filter((a) => a.cif.n > 0);
  const top = yTop(drawn.flatMap((a) => a.cif.rows.flatMap((r) => [r.cif, r.upper ?? 0])));
  const last = Math.max(0, ...run.times, ...drawn.flatMap((a) => a.cif.rows.map((r) => r.t)));
  const xMax = toMonths(last) + 0.5;
  const series: Record<string, unknown>[] = [];
  drawn.forEach((a, i) => {
    const s = ARM_STYLE[a.key]!;
    const color = p[s.token];
    const band = a.cif.rows.filter((r) => r.lower !== null && r.upper !== null);
    if (opts.band && band.length) {
      const stack = `band${i}`;
      series.push({
        type: 'line',
        step: 'end',
        stack,
        silent: true,
        symbol: 'none',
        lineStyle: { opacity: 0 },
        tooltip: { show: false },
        data: band.map((r) => [toMonths(r.t), r.lower]),
      });
      series.push({
        type: 'line',
        step: 'end',
        stack,
        silent: true,
        symbol: 'none',
        lineStyle: { opacity: 0 },
        areaStyle: { color: p[s.wash], opacity: 1 },
        tooltip: { show: false },
        data: band.map((r) => [toMonths(r.t), r.upper! - r.lower!]),
      });
    }
    series.push({
      type: 'line',
      name: armName(a.key),
      step: 'end',
      showSymbol: false,
      z: 4 + i,
      data: [[0, 0], ...a.cif.rows.map((r) => [toMonths(r.t), r.cif])],
      lineStyle: { color, width: 2, type: s.dash ?? 'solid' },
      itemStyle: { color },
      emphasis: { disabled: true },
      endLabel: {
        show: !ctx.narrow,
        formatter: armName(a.key),
        color: p['ink-1'],
        fontSize: 14,
        fontWeight: 500,
        fontFamily: p.font,
        distance: 8,
      },
      labelLayout: { moveOverlap: 'shiftY' },
    });
  });
  const option = {
    animation: false,
    grid: {
      left: CIF_LEFT,
      right: ctx.narrow ? CIF_RIGHT_BARE : CIF_RIGHT,
      top: KM_GRID.top,
      bottom: KM_GRID.bottom,
    },
    xAxis: {
      type: 'value',
      min: 0,
      max: xMax,
      interval: 3,
      name: ctx.labels.t('km.x'),
      nameLocation: 'middle',
      nameGap: 28,
      splitLine: { show: false },
      axisLabel: { formatter: (v: number) => f.int(v), showMaxLabel: false },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: top.max,
      interval: top.interval,
      name: tc('y'),
      nameTextStyle: { align: 'left' },
      axisLabel: { formatter: (v: number) => f.pct0(v) },
    },
    series,
  };
  return {
    option,
    table: cifTable(run, ctx, tc),
    summary: tc('summary', {
      title: opts.title,
      list: joinList(
        drawn.map((a) =>
          tc('summaryArm', {
            arm: armName(a.key),
            n: a.cif.n,
            events: a.cif.events,
            competing: a.cif.competing,
          }),
        ),
        ctx,
      ),
    }),
    legend: drawn.map((a) => ({
      label: armName(a.key),
      token: ARM_STYLE[a.key]!.token,
      line: true,
      dash: ARM_STYLE[a.key]!.dash,
    })),
  };
}

/** The table view: per time (every 3 months), per arm the cumulative incidence, its interval and
 * the patients still at risk. */
export function cifTable(run: CifRun, ctx: Ctx, tc: T): TableModel {
  const f = ctx.labels.fmt;
  const armName = (key: string) => ctx.labels.value('ADSL.TRT01P', key);
  // the arms with patients, as the chart: an arm the group has none of is no column of 0%
  const arms = run.arms.filter((a) => a.cif.n > 0);
  return {
    columns: [
      { label: tc('colTime'), numeric: false },
      ...arms.flatMap((a) => [
        { label: tc('colCif', { arm: armName(a.key) }), numeric: true },
        { label: tc('colCi', { arm: armName(a.key) }), numeric: true },
        { label: tc('colRisk', { arm: armName(a.key) }), numeric: true },
      ]),
    ],
    rows: run.times.map((t) => ({
      head: f.monthsShort(t),
      cells: arms.flatMap((a) => {
        const x = cifAt(a.cif, t);
        return [
          cell(f.pct(x.cif), x.cif),
          rangeCell(f.range(x.lower, x.upper, f.pct), x.lower, x.upper),
          cell(f.int(x.atRisk), x.atRisk),
        ];
      }),
    })),
  };
}

/** A side of the cut in words when it has no comparison, or null. `tc`: the `competing.cut`
 * texts. */
export function sideStatus(s: CutSide, tc: T): string | null {
  if (s.status !== 'ok') return tc(`status.${s.status}`);
  if (s.cox.status !== 'ok') return tc('status.cox');
  return null;
}

export interface CutBuilt {
  row: CutRow;
  option: Record<string, unknown>;
  height: number;
  summary: string;
  /** Every cut of the slider (the table view). */
  table: TableModel;
}

const CUT_ROW_PX = 40;
const CUT_LEFT = 116;
const CUT_LEFT_NARROW = 92;

/** The cut-point tile at one percentile: the hazard ratio and its interval for every patient with
 * a value, at or above the cut and below it, on a log axis with the line at 1 and a dashed line
 * at the overall ratio. `tc`: the `competing.cut` texts. */
export function cutBuild(run: CutRun, percent: number, ctx: Ctx, tc: T): CutBuilt {
  const f = ctx.labels.fmt;
  const p = ctx.palette;
  const row = cutRow(run, percent);
  const lines: { label: string; cox: CutSide['cox'] | null }[] = [
    { label: tc('short.overall'), cox: run.overall },
    { label: tc('short.high'), cox: sideStatus(row.high, tc) === null ? row.high.cox : null },
    { label: tc('short.low'), cox: sideStatus(row.low, tc) === null ? row.low.cox : null },
  ];
  const ok = lines.filter((l) => l.cox?.status === 'ok' && l.cox.hr !== null);
  const range = logRange(ok.flatMap((l) => [l.cox!.lower!, l.cox!.upper!]));
  const overallHr = run.overall.status === 'ok' ? run.overall.hr : null;
  const option = {
    animation: false,
    grid: { left: ctx.narrow ? CUT_LEFT_NARROW : CUT_LEFT, right: 24, top: 12, bottom: 44 },
    xAxis: {
      type: 'log',
      logBase: 2,
      min: range.min,
      max: range.max,
      name: tc('axis'),
      nameLocation: 'middle',
      nameGap: 28,
      axisLabel: { formatter: (v: number) => f.num(v, v >= 1 ? 0 : v >= 0.25 ? 2 : 3) },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'category',
      data: lines.map((_, i) => String(i)),
      inverse: true,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        formatter: (v: string) => lines[Number(v)]!.label,
        color: p['ink-1'],
        fontSize: 14,
        fontFamily: p.font,
      },
    },
    series: [
      {
        type: 'custom',
        name: 'cut',
        silent: true,
        data: lines.map((l, i) => ({
          value: [l.cox?.hr ?? null, i, l.cox?.lower ?? null, l.cox?.upper ?? null],
        })),
        encode: { x: [0, 2, 3], y: 1 },
        renderItem: (
          params: { dataIndex: number },
          api: { coord: (v: [number, number]) => [number, number] },
        ) => {
          const l = lines[params.dataIndex]!;
          const c = l.cox;
          if (!c || c.status !== 'ok' || c.hr === null)
            return { type: 'group', $mergeChildren: false, children: [] };
          const [x0, y] = api.coord([c.lower!, params.dataIndex]);
          const [x1] = api.coord([c.upper!, params.dataIndex]);
          const [xe] = api.coord([c.hr, params.dataIndex]);
          const size = params.dataIndex === 0 ? 10 : 8;
          return {
            type: 'group',
            $mergeChildren: false,
            children: [
              {
                type: 'line',
                shape: { x1: x0, y1: y, x2: x1, y2: y },
                style: { stroke: p['ink-1'], lineWidth: 1.5 },
              },
              {
                type: 'rect',
                shape: { x: xe - size * 0.5, y: y - size * 0.5, width: size, height: size },
                style: { fill: p['ink-1'] },
              },
            ],
          };
        },
        z: 3,
      },
      {
        type: 'line',
        data: [],
        silent: true,
        markLine: {
          symbol: 'none',
          silent: true,
          label: { show: false },
          data: [
            { xAxis: 1, lineStyle: { color: p['line-axis'], width: 1, type: 'solid' } },
            ...(overallHr !== null
              ? [{ xAxis: overallHr, lineStyle: { color: p['ink-2'], width: 1, type: [4, 4] } }]
              : []),
          ],
        },
      },
    ],
  };
  const hrText = (s: CutSide) => sideStatus(s, tc) ?? f.hr(s.cox.hr);
  return {
    row,
    option,
    height: lines.length * CUT_ROW_PX + 56,
    summary: tc('summary', {
      p: row.percent,
      cut: f.num(row.cut, 1),
      nh: row.high.n,
      hrh: hrText(row.high),
      nl: row.low.n,
      hrl: hrText(row.low),
    }),
    table: cutTable(run, ctx, tc),
  };
}

/** The table view: every cut of the slider. */
export function cutTable(run: CutRun, ctx: Ctx, tc: T): TableModel {
  const f = ctx.labels.fmt;
  const side = (s: CutSide) => {
    const why = sideStatus(s, tc);
    return [
      cell(f.int(s.n), s.n),
      cell(f.int(s.events), s.events),
      why === null ? cell(f.hr(s.cox.hr), s.cox.hr) : cell(why),
      why === null
        ? rangeCell(f.range(s.cox.lower, s.cox.upper, f.hr), s.cox.lower, s.cox.upper)
        : cell(''),
      s.logRank.status === 'ok' ? cell(f.p(s.logRank.p), s.logRank.p) : cell('–'),
    ];
  };
  return {
    columns: [
      { label: tc('table.p'), numeric: false },
      { label: tc('table.cut'), numeric: true },
      ...(['high', 'low'] as const).flatMap((k) =>
        (['n', 'events', 'hr', 'ci', 'p'] as const).map((c) => ({
          label: tc(`table.${k}`, { col: tc(`table.col.${c}`) }),
          numeric: true,
        })),
      ),
      { label: tc('table.diff'), numeric: true },
    ],
    rows: run.rows.map((r) => ({
      head: tc('table.percentile', { p: r.percent }),
      cells: [
        cell(f.num(r.cut, 1), r.cut),
        ...side(r.high),
        ...side(r.low),
        r.interaction ? cell(f.p(r.interaction.p), r.interaction.p) : cell('–'),
      ],
    })),
  };
}
