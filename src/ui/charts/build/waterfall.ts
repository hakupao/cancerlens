/**
 * The response section's waterfall and spider plots (data-spec V8, V9) from the page's subject
 * rows (`analysis/responseRows.ts`): the ECharts options, their tables and summaries. Every value
 * is a field of the rows (a `PCHG` of ADTR, a month of a record): nothing is computed here.
 *
 * - Waterfall: one panel per arm (the experimental arm first), one bar per subject in the rows'
 *   order (the largest increase on the left), the bar's colour the subject's best overall
 *   response as a thin mark (`bor-*-mark`, D38; NE hollow: an outline in its mark colour), the
 *   RECIST lines at +20% (progression) and −30% (partial response). No ECharts tooltip and no
 *   emphasis: the page draws the hover, the selection and the reading (`ResponseCharts.tsx`).
 * - Spider: one line per subject from the baseline (0, 0), by response (default) or by arm,
 *   thin and translucent so that one line drawn over them (the selection) stands out; the same
 *   reference lines. Lines of one colour are one series with a break between subjects.
 */
import type { SubjectInfo, SpiderPoint } from '../../analysis/responseRows.ts';
import { ARM_STYLE, BOR_MARK, type Token } from '../tokens.ts';
import { cell, type Ctx, type LegendItem, type TableModel } from './types.ts';

export const CATS = ['CR', 'PR', 'SD', 'PD', 'NE'] as const;
/** RECIST 1.1: +20% from the nadir is progression, −30% from baseline a partial response. */
export const REF_LINES = [20, -30] as const;
const PANEL_TITLE = 30;
const PANEL_GAP = 16;

/** A change in percent ("+12.5%", "−55.0%"), the typographic minus. */
export function change(x: number | null, ctx: Ctx, digits = 1): string {
  if (x === null) return '–';
  const sign = x > 0 ? '+' : x < 0 ? '−' : '';
  return `${sign}${ctx.labels.fmt.num(Math.abs(x), digits)}%`;
}

/** The token of a subject's mark: its response; no response is NE's (hollow). */
export const markOf = (bor: string | null): Token => BOR_MARK[bor ?? 'NE'] ?? 'bor-ne-mark';
export const isHollow = (bor: string | null): boolean =>
  bor === null || !(bor in BOR_MARK) || bor === 'NE';

/** Every response, in CR → NE order, as legend items (a hollow box for NE): the same legend for
 * every group, so the meaning of a colour and the tile's height do not change with the group. */
function borLegend(ctx: Ctx): LegendItem[] {
  return CATS.map((c) => ({
    label: ctx.labels.t('withCode', { label: ctx.labels.value('DERIVED.BOR', c), code: c }),
    token: BOR_MARK[c]!,
    ...(c === 'NE' ? { ghost: true } : {}),
  }));
}

/** Arms in drawing order: the experimental arm, the control, then any other (missing last). */
export function armOrder(arms: Iterable<string | null>): (string | null)[] {
  const known = Object.keys(ARM_STYLE);
  return [...new Set(arms)].sort((a, b) => {
    const i = a === null ? 99 : known.includes(a) ? known.indexOf(a) : 50;
    const j = b === null ? 99 : known.includes(b) ? known.indexOf(b) : 50;
    return i - j || String(a).localeCompare(String(b));
  });
}

/** A change axis: from −100% (or lower) to +40% (or higher), both ends whole multiples of the
 * step, so 0 is always a tick and the ticks are evenly spaced; the step is the smallest of 20,
 * 50 and 100 that keeps at most 8 intervals. */
export function axisTicks(values: number[]): { min: number; max: number; interval: number } {
  const lo = Math.min(-100, ...values);
  const hi = Math.max(40, ...values);
  for (const step of [20, 50, 100]) {
    let min = 0;
    while (min > lo) min -= step;
    let max = 0;
    while (max < hi) max += step;
    let n = 0;
    for (let x = min; x < max; x += step) n++;
    if (n <= 8 || step === 100) return { min, max, interval: step };
  }
  return { min: -100, max: 100, interval: 100 };
}

function refLines(ctx: Ctx) {
  const p = ctx.palette;
  return {
    silent: true,
    symbol: 'none',
    animation: false,
    lineStyle: { color: p['ink-2'], type: [4, 3], width: 1 },
    label: { color: p['ink-2'], fontSize: 12, fontFamily: p.font },
    // +20% at the right end (the bars there go down), −30% at the left end (they go up)
    data: REF_LINES.map((y) => ({
      yAxis: y,
      label: {
        position: y > 0 ? 'insideEndTop' : 'insideStartBottom',
        formatter: () => change(y, ctx, 0),
      },
    })),
  };
}

export interface WaterfallPanel {
  arm: string | null;
  label: string;
  bars: SubjectInfo[];
}

export interface WaterfallBuilt {
  option: Record<string, unknown>;
  height: number;
  panels: WaterfallPanel[];
  legend: LegendItem[];
  table: TableModel;
  summary: string;
}

const PANEL_H = { wide: 200, narrow: 170 };

export function waterfallBuild(bars: SubjectInfo[], noBar: number, ctx: Ctx): WaterfallBuilt {
  const p = ctx.palette;
  const t = ctx.labels.t;
  const armLabel = (a: string | null) => ctx.labels.value('ADSL.TRT01P', a);
  // both arms always have a panel (an arm without bars: an empty one), so the chart keeps its
  // height whatever the group
  const panels: WaterfallPanel[] = armOrder([
    ...Object.keys(ARM_STYLE),
    ...bars.map((b) => b.arm),
  ]).map((a) => ({
    arm: a,
    label: armLabel(a),
    bars: bars.filter((b) => b.arm === a),
  }));
  const ph = ctx.narrow ? PANEL_H.narrow : PANEL_H.wide;
  const ticks = axisTicks(bars.map((b) => b.best!));
  const grid = panels.map((_, i) => ({
    left: 52,
    right: 12,
    top: i * (ph + PANEL_TITLE + PANEL_GAP) + PANEL_TITLE,
    height: ph,
  }));
  const option = {
    animation: false,
    grid,
    graphic: panels.map((pn, i) => ({
      type: 'text',
      left: 0,
      // 3 px down: the text's ascent stays inside the chart
      top: i * (ph + PANEL_TITLE + PANEL_GAP) + 3,
      style: {
        text: t('waterfall.panel', { arm: pn.label, n: pn.bars.length }),
        fill: p['ink-1'],
        font: `500 14px ${p.font}`,
      },
    })),
    xAxis: panels.map((pn, i) => ({
      type: 'category',
      gridIndex: i,
      data: pn.bars.map((b) => b.usubjid),
      show: false,
    })),
    yAxis: panels.map((_, i) => ({
      type: 'value',
      gridIndex: i,
      ...ticks,
      axisLabel: { formatter: (v: number) => change(v, ctx, 0), fontSize: 12 },
      splitLine: { show: true },
    })),
    series: panels.map((pn, i) => ({
      type: 'bar',
      xAxisIndex: i,
      yAxisIndex: i,
      barCategoryGap: pn.bars.length > 120 ? '0%' : '20%',
      // a bar at 0% (no change) is drawn 2 px tall, so every subject has a visible bar
      barMinHeight: 2,
      silent: true,
      emphasis: { disabled: true },
      markLine: refLines(ctx),
      data: pn.bars.map((b) => ({
        value: b.best,
        itemStyle: isHollow(b.bor)
          ? { color: p['surface-panel'], borderColor: p[markOf(b.bor)], borderWidth: 1 }
          : { color: p[markOf(b.bor)] },
      })),
    })),
  };
  const fmt = ctx.labels.fmt;
  const table: TableModel = {
    columns: [
      { label: t('response.patient'), numeric: false },
      { label: ctx.labels.field('ADSL.TRT01P'), numeric: false },
      { label: t('response.bor'), numeric: false },
      { label: t('response.best'), numeric: true },
    ],
    rows: bars.map((b) => ({
      head: b.usubjid,
      cells: [
        cell(armLabel(b.arm)),
        cell(b.bor === null ? t('noResponse') : ctx.labels.value('DERIVED.BOR', b.bor)),
        cell(change(b.best, ctx), b.best),
      ],
    })),
  };
  const summary = t('summary.waterfall', {
    n: fmt.int(bars.length),
    none: fmt.int(noBar),
  });
  return {
    option,
    height: panels.length ? panels.length * (ph + PANEL_TITLE + PANEL_GAP) - PANEL_GAP + 8 : 0,
    panels,
    legend: borLegend(ctx),
    table,
    summary,
  };
}

export type SpiderBy = 'bor' | 'arm';

export interface SpiderBuilt {
  option: Record<string, unknown>;
  height: number;
  legend: LegendItem[];
  table: TableModel;
  summary: string;
}

export const SPIDER_H = { wide: 340, narrow: 300 };

export function spiderBuild(
  lines: { subject: SubjectInfo; points: SpiderPoint[] }[],
  by: SpiderBy,
  ctx: Ctx,
): SpiderBuilt {
  const p = ctx.palette;
  const t = ctx.labels.t;
  const fmt = ctx.labels.fmt;
  const all = lines.flatMap((l) => l.points);
  const ticks = axisTicks(all.map((x) => x.pchg));
  const maxMonth = Math.max(6, ...all.map((x) => x.month));
  const step = maxMonth > 24 ? 6 : 3;
  let end = 0;
  while (end < maxMonth) end += step;
  // every response (or both arms) in the legend whatever the group; a series per colour
  const groups =
    by === 'bor'
      ? CATS.map((c) => ({
          key: c as string | null,
          token: BOR_MARK[c]!,
          dash: c === 'NE' ? [3, 3] : null,
          label: t('withCode', { label: ctx.labels.value('DERIVED.BOR', c), code: c }),
          of: (s: SubjectInfo) => (s.bor ?? 'NE') === c || (c === 'NE' && isHollow(s.bor)),
        }))
      : armOrder([...Object.keys(ARM_STYLE), ...lines.map((l) => l.subject.arm)]).map((a) => ({
          key: a,
          token: (a !== null && ARM_STYLE[a]?.token) || ('data-na' as Token),
          dash: (a !== null && ARM_STYLE[a]?.dash) || null,
          label: ctx.labels.value('ADSL.TRT01P', a),
          of: (s: SubjectInfo) => s.arm === a,
        }));
  const series = groups.map((g) => ({
    type: 'line',
    name: g.label,
    silent: true,
    showSymbol: false,
    connectNulls: false,
    emphasis: { disabled: true },
    lineStyle: {
      color: p[g.token],
      width: 1.25,
      opacity: 0.45,
      ...(g.dash ? { type: g.dash } : {}),
    },
    // one series per colour: the subjects' lines, a break (null) between two subjects
    data: lines
      .filter((l) => g.of(l.subject))
      .flatMap((l) => [...l.points.map((x) => [x.month, x.pchg]), [null, null]]),
  }));
  if (series[0]) Object.assign(series[0], { markLine: refLines(ctx) });
  const option = {
    animation: false,
    grid: { left: 52, right: 16, top: 12, bottom: 44 },
    xAxis: {
      type: 'value',
      min: 0,
      max: end,
      interval: step,
      name: t('spider.axis'),
      nameLocation: 'middle',
      nameGap: 28,
      nameTextStyle: { color: p['ink-2'], fontSize: 12 },
      axisLabel: { fontSize: 12 },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      ...ticks,
      axisLabel: { formatter: (v: number) => change(v, ctx, 0), fontSize: 12 },
      splitLine: { show: true },
    },
    series,
  };
  const table: TableModel = {
    columns: [
      { label: t('response.patient'), numeric: false },
      { label: ctx.labels.field('ADSL.TRT01P'), numeric: false },
      { label: t('response.bor'), numeric: false },
      { label: t('spider.measurements'), numeric: true },
      { label: t('spider.last'), numeric: true },
      { label: t('spider.lowest'), numeric: true },
    ],
    rows: lines.map((l) => {
      const post = l.points.slice(1);
      const last = post.at(-1)!;
      const low = Math.min(...post.map((x) => x.pchg));
      return {
        head: l.subject.usubjid,
        cells: [
          cell(ctx.labels.value('ADSL.TRT01P', l.subject.arm)),
          cell(
            l.subject.bor === null
              ? t('noResponse')
              : ctx.labels.value('DERIVED.BOR', l.subject.bor),
          ),
          cell(fmt.int(post.length), post.length),
          cell(change(last.pchg, ctx), last.pchg),
          cell(change(low, ctx), low),
        ],
      };
    }),
  };
  return {
    option,
    height: ctx.narrow ? SPIDER_H.narrow : SPIDER_H.wide,
    legend: groups.map((g) => ({
      label: g.label,
      token: g.token,
      line: true,
      dash: g.dash,
    })),
    table,
    summary: t('summary.spider', { n: fmt.int(lines.length) }),
  };
}
