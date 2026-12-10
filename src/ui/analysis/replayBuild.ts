/**
 * The data-maturity replay as charts, a table view and a text summary (pure, no DOM): the
 * Kaplan-Meier curves of one frame on the x axis of the published data, the hazard ratio at
 * every cut-off computed so far, the table of all cut-offs and the sentence a screen reader is
 * given. Every number is a field of the engine's results (`replay.ts`). Loaded on demand with the
 * run of a frame (`ReplaySection.tsx`), timed as the performance measure `cl-replay-run`.
 */
import type { KmResult } from '../../engine/analysis/index.ts';
import type { Group } from '../../engine/query/index.ts';
import { kmModel } from '../charts/build/km.ts';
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
import { KM_GRID } from '../charts/layout.ts';
import {
  framePrepared,
  frameRun,
  REPLAY_DATES,
  trendPoint,
  type FrameRows,
  type FrameRun,
  type ReplayEp,
  type TrendPoint,
} from './replay.ts';

/** One frame's curves and comparison for the group, timed (performance measure `cl-replay-run`:
 * indexing the frame, once, and the two requests). */
export function runFrame(
  frame: FrameRows,
  group: Group,
  ep: ReplayEp,
): FrameRun & { point: TrendPoint } {
  const start = performance.now();
  const r = frameRun(framePrepared(frame), group, ep);
  performance.measure('cl-replay-run', { start, end: performance.now() });
  return { ...r, point: trendPoint(frame.cutoff, r.tte) };
}

export const REPLAY_KM_HEIGHT = 300;
export const TREND_HEIGHT = 190;
const KM_LEFT = 48;
const KM_RIGHT = 96;
const KM_RIGHT_BARE = 24;

export interface KmFrameBuilt {
  option: Record<string, unknown>;
  legend: LegendItem[];
}

/** The curves of one frame by planned arm, censorings marked, on an x axis from 0 to the
 * published data's last time (`xMaxDays`) whatever the frame, so the curves grow to the right
 * from frame to frame. No median guides: the readout gives the medians. */
export function kmFrameBuild(km: KmResult, ctx: Ctx, xMaxDays: number): KmFrameBuilt {
  const m = kmModel(km, ctx);
  const p = ctx.palette;
  const f = ctx.labels.fmt;
  const series: Record<string, unknown>[] = [];
  m.curves.forEach((c, i) => {
    const color = p[c.token];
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
        show: !ctx.narrow,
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
      silent: true,
      z: 5 + i,
      tooltip: { show: false },
      symbol: 'rect',
      symbolSize: [1.5, 8],
      itemStyle: { color },
      data: c.censors,
    });
  });
  const option = {
    animation: false,
    grid: {
      left: KM_LEFT,
      right: ctx.narrow ? KM_RIGHT_BARE : KM_RIGHT,
      top: KM_GRID.top,
      bottom: KM_GRID.bottom,
    },
    xAxis: {
      type: 'value',
      min: 0,
      max: toMonths(xMaxDays) + 0.5,
      interval: ctx.narrow ? 6 : 3,
      name: ctx.labels.t('km.x'),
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
      name: ctx.labels.t(km.param === 'OS' ? 'km.yOS' : 'km.y'),
      nameTextStyle: { align: 'left' },
      axisLabel: { formatter: (v: number) => f.pct0(v) },
    },
    series,
  };
  return {
    option,
    legend: m.curves.map((c) => ({ label: c.label, token: c.token, line: true, dash: c.dash })),
  };
}

/** The trend's y axis: the same in every frame and for every group, so a point never moves when
 * another cut-off arrives (log scale, base 2). An interval reaching beyond it is cut at the edge
 * with an arrow; an estimate beyond it has no square, only the arrow. */
export const TREND_MIN = 0.125;
export const TREND_MAX = 8;

/** The hazard ratio and its interval at every cut-off computed so far (`points`, by the place of
 * the cut-off; null: not computed yet), on a fixed log axis with the line at 1; the frame shown is
 * drawn larger. A cut-off without a ratio has no mark (the table view says why). `tr`: the
 * `replay` texts. */
export function trendBuild(
  points: readonly (TrendPoint | null)[],
  current: number,
  ctx: Ctx,
  tr: T,
): Record<string, unknown> {
  const p = ctx.palette;
  const f = ctx.labels.fmt;
  const inside = (v: number) => v >= TREND_MIN && v <= TREND_MAX;
  const clamp = (v: number) => Math.min(TREND_MAX, Math.max(TREND_MIN, v));
  return {
    animation: false,
    grid: { left: KM_LEFT, right: ctx.narrow ? 16 : 24, top: 30, bottom: 30 },
    xAxis: {
      type: 'category',
      data: REPLAY_DATES.map((d) => d),
      axisTick: { alignWithLabel: true },
      axisLabel: {
        formatter: (v: string) => f.month(v),
        // on a phone every other cut-off is named (the stepper names the one shown)
        interval: ctx.narrow ? 1 : 0,
        hideOverlap: true,
      },
    },
    yAxis: {
      type: 'log',
      logBase: 2,
      min: TREND_MIN,
      max: TREND_MAX,
      name: tr('trend.axis'),
      nameTextStyle: { align: 'left' },
      axisLabel: { formatter: (v: number) => f.num(v, v >= 1 ? 0 : v >= 0.25 ? 2 : 3) },
      splitLine: { show: false },
    },
    series: [
      {
        type: 'line',
        silent: true,
        symbol: 'none',
        connectNulls: false,
        lineStyle: { color: p['line-axis'], width: 1 },
        data: points.map((x) => (x?.hr && inside(x.hr.estimate) ? x.hr.estimate : null)),
        z: 2,
      },
      {
        type: 'custom',
        silent: true,
        data: points.map((x, i) => ({
          value: x?.hr
            ? [i, clamp(x.hr.estimate), clamp(x.hr.lower), clamp(x.hr.upper)]
            : [i, null, null, null],
        })),
        encode: { x: 0, y: [1, 2, 3] },
        renderItem: (
          params: { dataIndex: number },
          api: { coord: (v: [number, number]) => [number, number] },
        ) => {
          const x = points[params.dataIndex]?.hr;
          if (!x) return { type: 'group', $mergeChildren: false, children: [] };
          const [cx, y0] = api.coord([params.dataIndex, clamp(x.lower)]);
          const [, y1] = api.coord([params.dataIndex, clamp(x.upper)]);
          const [, ye] = api.coord([params.dataIndex, clamp(x.estimate)]);
          const on = params.dataIndex === current;
          const size = on ? 11 : 7;
          const color = on ? p['ink-1'] : p['ink-2'];
          const arrow = (y: number, up: boolean) => ({
            type: 'polygon',
            shape: {
              points: up
                ? [
                    [cx - 4, y + 6],
                    [cx + 4, y + 6],
                    [cx, y],
                  ]
                : [
                    [cx - 4, y - 6],
                    [cx + 4, y - 6],
                    [cx, y],
                  ],
            },
            style: { fill: color },
          });
          return {
            type: 'group',
            $mergeChildren: false,
            children: [
              {
                type: 'line',
                shape: { x1: cx, y1: y0, x2: cx, y2: y1 },
                style: { stroke: color, lineWidth: on ? 2 : 1.25 },
              },
              ...(inside(x.estimate)
                ? [
                    {
                      type: 'rect',
                      shape: { x: cx - size / 2, y: ye - size / 2, width: size, height: size },
                      style: { fill: color },
                    },
                  ]
                : []),
              ...(x.upper > TREND_MAX ? [arrow(y1, true)] : []),
              ...(x.lower < TREND_MIN ? [arrow(y0, false)] : []),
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
          data: [{ yAxis: 1, lineStyle: { color: p['line-axis'], width: 1, type: [4, 4] } }],
        },
      },
    ],
  };
}

/** Why a cut-off has no hazard ratio, in words. `tc`: the chart texts (`status.*`). */
export const statusText = (pt: TrendPoint, tc: T): string =>
  pt.n === 0 ? tc('status.empty') : tc(`status.${pt.status ?? 'empty'}`);

/** The table view: per cut-off the patients and events of each arm, the hazard ratio with its
 * interval and the p value; a cut-off not computed yet says so. */
export function framesTable(
  points: readonly (TrendPoint | null)[],
  arms: readonly string[],
  ctx: Ctx,
  tr: T,
): TableModel {
  const f = ctx.labels.fmt;
  const tc = ctx.labels.t;
  const armName = (key: string) => ctx.labels.value('ADSL.TRT01P', key);
  return {
    columns: [
      { label: tr('table.cutoff'), numeric: false },
      ...arms.flatMap((a) => [
        { label: tr('table.n', { arm: armName(a) }), numeric: true },
        { label: tr('table.events', { arm: armName(a) }), numeric: true },
      ]),
      { label: tr('table.hr'), numeric: true },
      { label: tr('table.ci'), numeric: true },
      { label: tr('table.p'), numeric: true },
    ],
    rows: REPLAY_DATES.map((d, i) => {
      const pt = points[i] ?? null;
      if (!pt)
        return {
          head: f.date(d),
          cells: [
            ...arms.flatMap(() => [cell('…'), cell('…')]),
            cell(tr('table.pending')),
            cell(''),
            cell(''),
          ],
        };
      const byArm = (key: string) => pt.arms.find((a) => a.key === key);
      return {
        head: f.date(d),
        cells: [
          ...arms.flatMap((key) => {
            const a = byArm(key);
            return [cell(f.int(a?.n ?? 0), a?.n ?? 0), cell(f.int(a?.events ?? 0), a?.events ?? 0)];
          }),
          pt.hr ? cell(f.hr(pt.hr.estimate), pt.hr.estimate) : cell(statusText(pt, tc)),
          pt.hr
            ? rangeCell(f.range(pt.hr.lower, pt.hr.upper, f.hr), pt.hr.lower, pt.hr.upper)
            : cell(''),
          pt.hr && pt.p !== null ? cell(f.p(pt.p), pt.p) : cell('–'),
        ],
      };
    }),
  };
}

/** The sentence a screen reader is given for the frame shown (and the consistency check reads:
 * ", N patients, " per arm). */
export function frameSummary(
  pt: TrendPoint,
  ctx: Ctx,
  tr: T,
  opts: { title: string; date: string; k: number },
): string {
  const f = ctx.labels.fmt;
  const armName = (key: string) => ctx.labels.value('ADSL.TRT01P', key);
  return tr('summary', {
    title: opts.title,
    date: opts.date,
    k: opts.k,
    of: REPLAY_DATES.length,
    list: joinList(
      pt.arms.map((a) =>
        tr('summaryArm', {
          arm: armName(a.key),
          n: a.n,
          events: a.events,
          median:
            a.median === null
              ? ctx.labels.t('km.medianNotReached')
              : ctx.labels.t('km.medianValue', { m: f.months(a.median) }),
        }),
      ),
      ctx,
    ),
    hr: pt.hr
      ? tr('summaryHr', {
          hr: f.hr(pt.hr.estimate),
          ci: f.range(pt.hr.lower, pt.hr.upper, f.hr),
        })
      : statusText(pt, ctx.labels.t),
  });
}
