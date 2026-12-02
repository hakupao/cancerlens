/**
 * response result -> best overall response: one stacked bar per level of `by` (CR, PR, SD, PD,
 * NE in the diverging colours, NE hatched, then subjects without a response in the missing
 * colour), the counts table, the objective response rate with its Clopper-Pearson interval and
 * the difference with its Wald interval, all as the engine returned them. Segment shares are
 * count / row `n` (the row's denominator).
 */
import type { ResponseResult } from '../../../engine/analysis/index.ts';
import { share } from '../format.ts';
import { armStyleOf, CATEGORY, type Token } from '../tokens.ts';
import { esc, fillStyle, joinList, labelColor, tipRow } from './common.ts';
import {
  cell,
  rangeCell,
  type Built,
  type Ctx,
  type LegendItem,
  type TableModel,
} from './types.ts';

export const RESPONSE_CATS = ['CR', 'PR', 'SD', 'PD', 'NE'] as const;
type Cat = (typeof RESPONSE_CATS)[number] | 'missing';

export interface ResponseModel {
  rows: {
    label: string;
    dash: number[] | null;
    token: Token | null;
    n: number;
    counts: Record<Cat, number>;
    orr: { estimate: number | null; lower: number | null; upper: number | null; x: number };
  }[];
  cats: { key: Cat; label: string; token: Token }[];
  difference: ResponseResult['difference'];
  param: string;
  groupCount: number;
}

export function responseModel(r: ResponseResult, ctx: Ctx): ResponseModel {
  const tokens = CATEGORY['DERIVED.BOR']!;
  const anyMissing = r.rows.some((row) => row.counts.missing > 0);
  const cats: ResponseModel['cats'] = RESPONSE_CATS.map((c) => ({
    key: c,
    label: ctx.labels.value('DERIVED.BOR', c),
    token: tokens[c]!,
  }));
  if (anyMissing)
    cats.push({ key: 'missing', label: ctx.labels.t('noResponse'), token: 'data-na' });
  return {
    rows: r.rows.map((row) => {
      const arm = armStyleOf(r.by, row.key);
      return {
        label:
          r.by === null
            ? ctx.labels.t('allPatients')
            : ctx.labels.value(r.by, row.missing ? null : row.key),
        dash: arm?.dash ?? null,
        token: arm?.token ?? null,
        n: row.n,
        counts: row.counts,
        orr: row.orr,
      };
    }),
    cats,
    difference: r.difference,
    param: r.param,
    groupCount: r.group.count,
  };
}

/** The counts table: one column per arm, a row per response (count and share of the arm),
 * then n, the objective response rate and its interval. */
export function responseTable(m: ResponseModel, ctx: Ctx): TableModel {
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  return {
    columns: [
      { label: '', numeric: false },
      ...m.rows.map((row) => ({ label: row.label, numeric: true })),
    ],
    rows: [
      ...m.cats.map((c) => ({
        head: c.key === 'missing' ? c.label : t('responseCode', { code: c.key }),
        cells: m.rows.map((row) => {
          const sh = share(row.counts[c.key], row.n);
          return {
            ...cell(
              t('countPct', { n: f.int(row.counts[c.key]), pct: f.pct(sh) }),
              row.counts[c.key],
            ),
            share: sh,
          };
        }),
      })),
      { head: 'n', cells: m.rows.map((row) => cell(f.int(row.n), row.n)) },
      {
        head: t('response.orr'),
        cells: m.rows.map((row) => cell(f.pct(row.orr.estimate), row.orr.estimate)),
      },
      {
        head: t('ci95'),
        cells: m.rows.map((row) =>
          rangeCell(f.range(row.orr.lower, row.orr.upper, f.pct), row.orr.lower, row.orr.upper),
        ),
      },
    ],
  };
}

export function responseBuild(r: ResponseResult, ctx: Ctx): Built {
  const m = responseModel(r, ctx);
  const table = responseTable(m, ctx);
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const summary = t('summary.response', {
    list: joinList(
      m.rows.map((row) =>
        t('summary.responseRow', {
          label: row.label,
          orr: f.pct(row.orr.estimate),
          n: f.int(row.n),
        }),
      ),
      ctx,
    ),
  });
  if (m.groupCount === 0 || m.rows.length === 0)
    return { state: 'empty', reason: 'group', table, summary };
  const p = ctx.palette;
  const series = m.cats.map((c) => ({
    type: 'bar',
    name: c.label,
    stack: 'all',
    barWidth: 22,
    emphasis: { disabled: true },
    itemStyle: { borderColor: p['surface-panel'], borderWidth: 1, ...fillStyle(c.token, ctx) },
    label: {
      show: true,
      position: 'inside',
      color: labelColor(c.token, ctx),
      fontSize: 14,
      fontFamily: p.font,
      formatter: (q: { dataIndex: number }) => {
        const row = m.rows[q.dataIndex]!;
        const v = share(row.counts[c.key], row.n);
        // a label only where the segment is wide enough for it
        return v !== null && v >= 0.12 ? f.pct(v) : '';
      },
    },
    data: m.rows.map((row) => share(row.counts[c.key], row.n) ?? 0),
  }));
  const option = {
    animation: false,
    grid: { left: Math.max(96, ctx.labelWidth), right: 16, top: 8, bottom: 28 },
    xAxis: {
      type: 'value',
      min: 0,
      max: 1,
      interval: 0.25,
      axisLabel: { formatter: (v: number) => f.pct0(v) },
      splitLine: { show: true },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: m.rows.map((row) => row.label),
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: { color: p['ink-1'], fontSize: 14 },
    },
    tooltip: {
      trigger: 'item',
      formatter: (q: { dataIndex: number; seriesIndex: number }) => {
        const row = m.rows[q.dataIndex]!;
        const c = m.cats[q.seriesIndex]!;
        return `<div style="margin-bottom:4px">${esc(row.label)} · ${esc(c.label)}</div>${tipRow(
          t('patients'),
          f.int(row.counts[c.key]),
        )}${tipRow(t('shareOfCategory'), f.pct(share(row.counts[c.key], row.n)))}`;
      },
    },
    series,
  };
  const legend: LegendItem[] = m.cats.map((c) => ({
    label: c.key === 'missing' ? c.label : t('withCode', { label: c.label, code: c.key }),
    token: c.token,
    hatch: c.token === 'bor-ne',
  }));
  const notes = m.rows.map((row) =>
    t('response.orrLine', {
      label: row.label,
      orr: f.pct(row.orr.estimate),
      ci: f.range(row.orr.lower, row.orr.upper, f.pct),
    }),
  );
  const d = m.difference;
  if (d)
    notes.push(
      d.status === 'ok' && d.estimate !== null
        ? t('response.difference', {
            d: f.points(d.estimate),
            lo: f.points(d.lower),
            hi: f.points(d.upper),
          })
        : d.status === 'out-of-range'
          ? t('orr.notEstimable')
          : t(`status.${d.status}`),
    );
  return {
    state: 'chart',
    option,
    table,
    summary,
    legend,
    height: m.rows.length * 44 + 40,
    notes,
  };
}
