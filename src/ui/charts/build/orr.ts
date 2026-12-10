/**
 * response result -> the response section of the analysis page: the objective response rate
 * table (an HTML table drawn by the page, `analysis/OrrTable.tsx`) and the stacked response bar
 * (one 100% bar per level of `by`). Both read the one `response` request of the section and show
 * every number as the engine returned it. Unlike the counts table of the best-response tile
 * (`response.ts`, left as it is), a response is written by its name with its standard
 * abbreviation ("Complete response (CR)"), never as the stored code alone (D35).
 */
import type { ResponseResult } from '../../../engine/analysis/index.ts';
import { share } from '../format.ts';
import { esc, fillStyle, labelColor, tipRow } from './common.ts';
import { responseModel, type ResponseModel } from './response.ts';
import {
  cell,
  rangeCell,
  type Built,
  type Ctx,
  type LegendItem,
  type TableModel,
} from './types.ts';

type Cat = ResponseModel['cats'][number];

/** A response's name with its abbreviation; the missing category by its name alone. */
export const catName = (c: Cat, ctx: Ctx) =>
  c.key === 'missing' ? c.label : ctx.labels.t('withCode', { label: c.label, code: c.key });

export interface OrrModel extends ResponseModel {
  /** The difference line under the table: the estimate and its interval, or why there is none;
   * null without a reference. */
  differenceText: string | null;
  /** The two levels compared, as the page names them (other, reference); null without one. */
  compared: [string, string] | null;
}

export function orrModel(r: ResponseResult, ctx: Ctx): OrrModel {
  const m = responseModel(r, ctx);
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const d = m.difference;
  const name = (key: unknown) =>
    r.by === null ? '' : ctx.labels.value(r.by, key as Parameters<typeof ctx.labels.value>[1]);
  const compared: OrrModel['compared'] =
    d && (d.status === 'ok' || d.status === 'out-of-range') && r.reference !== null
      ? [name(d.other), name(r.reference)]
      : null;
  const differenceText = !d
    ? null
    : d.status === 'ok' && d.estimate !== null
      ? t('orr.differenceValue', {
          d: f.points(d.estimate),
          lo: f.points(d.lower),
          hi: f.points(d.upper),
        })
      : d.status === 'out-of-range'
        ? t('orr.notEstimable')
        : t(`status.${d.status}`);
  return { ...m, differenceText, compared };
}

/** The data table of both views: a column per level of `by` (and the difference), a row per
 * response (count and share of the level), then n, the rate and its interval. */
export function orrTable(m: OrrModel, ctx: Ctx): TableModel {
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const diff = m.difference !== null;
  const blank = cell('');
  return {
    columns: [
      { label: '', numeric: false },
      ...m.rows.map((row) => ({ label: row.label, numeric: true })),
      ...(diff ? [{ label: t('orr.difference'), numeric: true }] : []),
    ],
    rows: [
      {
        head: 'n',
        cells: [...m.rows.map((row) => cell(f.int(row.n), row.n)), ...(diff ? [blank] : [])],
      },
      ...m.cats.map((c) => ({
        head: catName(c, ctx),
        cells: [
          ...m.rows.map((row) => {
            const sh = share(row.counts[c.key], row.n);
            return {
              ...cell(
                t('countPct', { n: f.int(row.counts[c.key]), pct: f.pct(sh) }),
                row.counts[c.key],
              ),
              share: sh,
            };
          }),
          ...(diff ? [blank] : []),
        ],
      })),
      {
        head: t('orr.rate'),
        cells: [
          ...m.rows.map((row) => cell(f.pct(row.orr.estimate), row.orr.estimate)),
          ...(diff
            ? [
                m.difference!.status === 'ok' && m.difference!.estimate !== null
                  ? cell(f.points(m.difference!.estimate), m.difference!.estimate)
                  : cell(m.differenceText ?? ''),
              ]
            : []),
        ],
      },
      {
        head: t('ci95'),
        cells: [
          ...m.rows.map((row) =>
            rangeCell(f.range(row.orr.lower, row.orr.upper, f.pct), row.orr.lower, row.orr.upper),
          ),
          ...(diff
            ? [
                m.difference!.status === 'ok'
                  ? rangeCell(
                      t('orr.pointsRange', {
                        lo: f.points(m.difference!.lower),
                        hi: f.points(m.difference!.upper),
                      }),
                      m.difference!.lower,
                      m.difference!.upper,
                    )
                  : blank,
              ]
            : []),
        ],
      },
    ],
  };
}

export function orrSummary(m: OrrModel, ctx: Ctx): string {
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  return t('summary.orr', {
    param: t(`orr.param.${m.param === 'CBOR' ? 'cbor' : 'bor'}`),
    list: m.rows
      .map((row) =>
        t('summary.responseRow', {
          label: row.label,
          orr: f.pct(row.orr.estimate),
          n: f.int(row.n),
        }),
      )
      .join(t('listSep')),
  });
}

/** Font size of the labels inside the bars. */
const BAR_LABEL = 14;
/** Room a share label needs in a segment (px): its text, at a generous width per character
 * (digits, the separator and %), and 4 px on each side. A narrower segment has no label; its
 * share is in the tooltip and the table view. */
export const labelRoom = (text: string) => Math.ceil(text.length * BAR_LABEL * 0.66) + 8;

/** The bar's grid: the label column on the left as measured by the tile. */
const barGrid = (ctx: Ctx) => ({
  left: Math.max(96, ctx.labelWidth),
  right: 16,
  top: 8,
  bottom: 28,
});

export function borBarBuild(r: ResponseResult, ctx: Ctx, fill = false): Built {
  const m = orrModel(r, ctx);
  const table = orrTable(m, ctx);
  const summary = orrSummary(m, ctx);
  if (m.groupCount === 0 || m.rows.length === 0)
    return { state: 'empty', reason: 'group', table, summary };
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const p = ctx.palette;
  const grid = barGrid(ctx);
  const plot = ctx.width > 0 ? ctx.width - grid.left - grid.right : 0;
  const series = m.cats.map((c) => ({
    type: 'bar',
    name: catName(c, ctx),
    stack: 'all',
    // filling a taller tile: half of each row's band, at most 64 px
    ...(fill ? { barWidth: '50%', barMaxWidth: 64 } : { barWidth: 22 }),
    emphasis: { disabled: true },
    itemStyle: { borderColor: p['surface-panel'], borderWidth: 1, ...fillStyle(c.token, ctx) },
    label: {
      show: true,
      position: 'inside',
      color: labelColor(c.token, ctx),
      fontSize: BAR_LABEL,
      fontFamily: p.font,
      formatter: (q: { dataIndex: number }) => {
        const row = m.rows[q.dataIndex]!;
        const v = share(row.counts[c.key], row.n);
        if (v === null || v === 0) return '';
        const text = f.pct(v);
        // a label only where the segment is wide enough for it (unknown width: from 12%)
        return (plot > 0 ? v * plot >= labelRoom(text) : v >= 0.12) ? text : '';
      },
    },
    data: m.rows.map((row) => share(row.counts[c.key], row.n) ?? 0),
  }));
  const option = {
    animation: false,
    grid,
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
        return `<div style="margin-bottom:4px">${esc(row.label)} · ${esc(catName(c, ctx))}</div>${tipRow(
          t('patients'),
          f.int(row.counts[c.key]),
        )}${tipRow(t('orr.shareOf', { label: row.label }), f.pct(share(row.counts[c.key], row.n)))}`;
      },
    },
    series,
  };
  const legend: LegendItem[] = m.cats.map((c) => ({
    label: catName(c, ctx),
    token: c.token,
    hatch: c.token === 'bor-ne',
  }));
  return {
    state: 'chart',
    option,
    table,
    summary,
    legend,
    // filling: 0, the tile's height (the chart's room in its cell)
    height: fill ? 0 : m.rows.length * 44 + 40,
  };
}
