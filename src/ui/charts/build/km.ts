/**
 * km result -> Kaplan-Meier chart: step lines from the result's rows, censoring ticks at the rows
 * with censorings, the median guides where the engine reports a median (none where it is not
 * reached), an optional confidence band from the rows' `lower` / `upper`, and the risk table
 * from the result's `atRisk`. The y axis is in percent, the x axis in months.
 */
import type { KmCurve, KmResult } from '../../../engine/analysis/index.ts';
import { toMonths } from '../format.ts';
import { armStyleOf, type Token } from '../tokens.ts';
import { esc, joinList, tipRow, tokenOf } from './common.ts';
import {
  cell,
  rangeCell,
  type Built,
  type Ctx,
  type LegendItem,
  type TableModel,
} from './types.ts';

export interface KmCurveModel {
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
  curves: KmCurveModel[];
  riskTimes: number[];
  groupCount: number;
  xMax: number;
}

export function kmModel(r: KmResult, ctx: Ctx): KmModel {
  const curves = r.curves.map((c, i): KmCurveModel => {
    const arm = armStyleOf(r.by, c.key);
    const token: Token = arm
      ? arm.token
      : r.by === null
        ? 'data-1'
        : tokenOf(r.by, c.missing ? null : c.key, i);
    return {
      label:
        r.by === null
          ? ctx.labels.t('allPatients')
          : ctx.labels.value(r.by, c.missing ? null : c.key),
      token,
      wash: arm?.wash ?? null,
      dash: arm?.dash ?? null,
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
    curves,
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
    rows: m.curves.map((c) => ({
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

export function kmBuild(r: KmResult, ctx: Ctx, opts: { band: boolean }): Built {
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
        show: true,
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
  const meds = m.curves
    .filter((c) => c.median.t !== null)
    .map((c) => ({ x: toMonths(c.median.t!), color: p[c.token], text: f.months(c.median.t) }))
    .sort((a, b) => a.x - b.x);
  const reached = meds.length > 0;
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
        value: [0, 0.5],
        label: {
          show: true,
          position: 'insideBottomLeft',
          offset: [6, -4],
          formatter: reached ? t('km.median') : t('km.medianNR'),
          color: p['ink-2'],
          fontSize: 14,
          fontFamily: p.font,
        },
      },
      ...meds.map((d, i) => ({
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
    grid: { left: ctx.labelWidth, right: 96, top: 30, bottom: 44 },
    xAxis: {
      type: 'value',
      min: 0,
      max: m.xMax,
      interval: 3,
      name: t('km.x'),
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
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'line' },
      formatter: (ps: { seriesName: string; value: [number, number]; seriesType: string }[]) => {
        const lines = ps
          .filter((q) => q.seriesType === 'line' && m.curves.some((c) => c.label === q.seriesName))
          .map((q) => tipRow(q.seriesName, f.pct(q.value[1])));
        const x = ps[0]?.value[0] ?? 0;
        return `<div style="margin-bottom:4px">${esc(t('km.atMonths', { m: f.num(x, 1) }))}</div>${lines.join('')}`;
      },
    },
    series,
  };
  const legend: LegendItem[] = m.curves.map((c) => ({
    label: c.label,
    token: c.token,
    line: true,
    dash: c.dash,
  }));
  return { state: 'chart', option, table, summary, legend, height: 0 };
}
