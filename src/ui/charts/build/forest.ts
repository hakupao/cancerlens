/**
 * forest result -> forest plot: one row per level (the overall row first), the hazard ratio and
 * its interval on a log2 axis with the reference line at 1. A row whose status is not `ok` shows
 * the status in words and has no point. Levels with n = 0 can be folded away.
 */
import type { ForestResult, ForestRow } from '../../../engine/analysis/index.ts';
import type { Value } from '../../../engine/fields.ts';
import { logRange } from '../layout.ts';
import { esc, tipRow } from './common.ts';
import { cell, rangeCell, type Built, type Ctx, type TableModel } from './types.ts';

export const FOREST_ROW_PX = 26;
/** Width of the text columns right of the plot (n, events, HR and interval). */
export const FOREST_TEXT_PX = 340;

export interface ForestLine {
  kind: 'head' | 'row';
  label: string;
  field: string | null;
  row: ForestRow | null;
}
export interface ForestModel {
  lines: ForestLine[];
  reference: Value;
  other: Value | null;
  by: string;
  hidden: number;
  groupCount: number;
}

export function forestModel(r: ForestResult, ctx: Ctx, hideEmpty: boolean): ForestModel {
  const lines: ForestLine[] = [];
  let hidden = 0;
  if (r.overall)
    lines.push({ kind: 'row', label: ctx.labels.t('forest.overall'), field: null, row: r.overall });
  let field: string | null = null;
  for (const row of r.rows) {
    if (hideEmpty && row.n === 0) {
      hidden += 1;
      continue;
    }
    if (row.field !== field) {
      field = row.field;
      // the field's name as the analysis page's rows and sentences say it (`__text`)
      lines.push({
        kind: 'head',
        label: ctx.labels.field(field ?? '', undefined, 'text'),
        field,
        row: null,
      });
    }
    lines.push({
      kind: 'row',
      label: ctx.labels.value(row.field ?? '', row.missing ? null : row.key),
      field: row.field,
      row,
    });
  }
  const keys = r.overall?.arms.map((a) => a.key) ?? [];
  return {
    lines,
    reference: r.reference,
    // a group without patients in the compared arm still names it (the table's two event
    // columns, the axis' two sides): the field's other level
    other:
      keys.find((k) => k !== r.reference) ?? ctx.labels.otherLevel?.(r.by, r.reference) ?? null,
    by: r.by,
    hidden,
    groupCount: r.group.count,
  };
}

const statusText = (row: ForestRow, ctx: Ctx) => ctx.labels.t(`status.${row.status}`);

/** The two levels the ratio divides, for its name in plain language ("KVR-3318 ÷ Control"). */
const ratioOf = (m: ForestModel, ctx: Ctx) => ({
  other: m.other === null ? '–' : ctx.labels.value(m.by, m.other),
  ref: ctx.labels.value(m.by, m.reference),
});

export function forestTable(m: ForestModel, ctx: Ctx): TableModel {
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const arms = [m.other, m.reference];
  return {
    columns: [
      { label: '', numeric: false },
      { label: 'n', numeric: true },
      ...arms.map((a) => ({
        label:
          a === null
            ? t('forest.eventsN')
            : t('forest.eventsOf', { arm: ctx.labels.value(m.by, a) }),
        numeric: true,
      })),
      { label: t('forest.hr', ratioOf(m, ctx)), numeric: true },
      { label: t('ci95'), numeric: true },
    ],
    rows: m.lines
      .filter((l) => l.kind === 'row')
      .map((l) => {
        const row = l.row!;
        const ev = (k: Value | null) => row.arms.find((a) => a.key === k);
        return {
          head: l.field
            ? ctx.labels.t('fieldValue', {
                field: ctx.labels.field(l.field, undefined, 'text'),
                value: l.label,
              })
            : l.label,
          cells: [
            cell(f.int(row.n), row.n),
            ...arms.map((k) => {
              const a = ev(k);
              return a ? cell(`${f.int(a.events)} / ${f.int(a.n)}`, a.events) : cell('–');
            }),
            row.status === 'ok' ? cell(f.hr(row.hr), row.hr) : cell(statusText(row, ctx)),
            row.status === 'ok'
              ? rangeCell(f.range(row.lower, row.upper, f.hr), row.lower, row.upper)
              : cell(''),
          ],
        };
      }),
  };
}

export function forestBuild(r: ForestResult, ctx: Ctx, opts: { hideEmpty: boolean }): Built {
  const t = ctx.labels.t;
  const f = ctx.labels.fmt;
  const m = forestModel(r, ctx, opts.hideEmpty);
  const table = forestTable(m, ctx);
  const okRows = m.lines.filter((l) => l.row?.status === 'ok');
  const summary = t('summary.forest', {
    rows: f.int(m.lines.filter((l) => l.kind === 'row').length),
    overall: r.overall?.status === 'ok' ? f.hr(r.overall.hr) : '–',
  });
  if (r.status !== 'ok') return { state: 'status', text: t(`status.${r.status}`), table, summary };
  if (m.groupCount === 0) return { state: 'empty', reason: 'group', table, summary };
  const p = ctx.palette;
  const range = logRange(okRows.flatMap((l) => [l.row!.lower!, l.row!.upper!]));
  const cats = m.lines.map((_, i) => String(i));
  const textX = [36, 196, 244];
  const armLabel = (k: Value | null) => (k === null ? '–' : ctx.labels.value(m.by, k));
  const armPair = `${armLabel(m.other)} | ${armLabel(m.reference)}`;
  const option = {
    animation: false,
    grid: { left: ctx.labelWidth, right: FOREST_TEXT_PX, top: 48, bottom: 40 },
    xAxis: {
      type: 'log',
      logBase: 2,
      min: range.min,
      max: range.max,
      name: t('forest.axis', ratioOf(m, ctx)),
      nameLocation: 'middle',
      nameGap: 26,
      axisLabel: { formatter: (v: number) => f.num(v, v >= 1 ? 0 : v >= 0.25 ? 2 : 3) },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'category',
      data: cats,
      inverse: true,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        formatter: (v: string) => {
          const l = m.lines[Number(v)]!;
          return l.kind === 'head' || l.field === null ? `{h|${l.label}}` : `{l|${l.label}}`;
        },
        rich: {
          h: { fontWeight: 600, color: p['ink-1'], fontSize: 14, fontFamily: p.font },
          l: { color: p['ink-2'], fontSize: 14, fontFamily: p.font, padding: [0, 0, 0, 12] },
        },
        align: 'left',
        margin: ctx.labelWidth - 8,
      },
    },
    tooltip: {
      trigger: 'item',
      formatter: (q: { dataIndex: number }) => {
        const l = m.lines[q.dataIndex]!;
        if (!l.row) return '';
        const row = l.row;
        return `<div style="margin-bottom:4px">${esc(l.label)}</div>${tipRow('n', f.int(row.n))}${
          row.status === 'ok'
            ? tipRow(
                t('forest.hr', ratioOf(m, ctx)),
                t('valueCi', { v: f.hr(row.hr), ci: f.range(row.lower, row.upper, f.hr) }),
              )
            : tipRow(t('forest.hr', ratioOf(m, ctx)), statusText(row, ctx))
        }`;
      },
    },
    series: [
      {
        type: 'custom',
        name: 'forest',
        data: m.lines.map((l, i) => {
          const row = l.row;
          const ok = row?.status === 'ok';
          return {
            value: [ok ? row!.hr : null, i, ok ? row!.lower : null, ok ? row!.upper : null],
            status: row?.status ?? null,
          };
        }),
        encode: { x: [0, 2, 3], y: 1 },
        renderItem: (
          params: { dataIndex: number },
          api: {
            value: (d: number) => number | null;
            coord: (v: [number, number]) => [number, number];
            getWidth: () => number;
          },
        ) => {
          const l = m.lines[params.dataIndex]!;
          const [, y] = api.coord([1, params.dataIndex]);
          const right = api.getWidth() - FOREST_TEXT_PX;
          const children: Record<string, unknown>[] = [];
          const text = (x: number, s: string, weight = 400, color = p['ink-1']) =>
            children.push({
              type: 'text',
              x: right + x,
              y,
              style: {
                text: s,
                fill: color,
                font: `${weight} 14px ${p.font}`,
                textAlign: 'right',
                textVerticalAlign: 'middle',
              },
            });
          if (params.dataIndex === 0) {
            const hy = y - FOREST_ROW_PX;
            for (const [x, s, dy] of [
              [textX[0]!, 'n', 0],
              [textX[1]!, t('forest.events'), -18],
              [textX[1]!, armPair, 0],
              [textX[2]! + 96, t('forest.hrCi'), 0],
            ] as [number, string, number][])
              children.push({
                type: 'text',
                x: right + x,
                y: hy + dy,
                style: {
                  text: s,
                  fill: p['ink-2'],
                  font: `400 14px ${p.font}`,
                  textAlign: 'right',
                  textVerticalAlign: 'middle',
                },
              });
          }
          const row = l.row;
          if (!row) return { type: 'group', $mergeChildren: false, children };
          text(textX[0]!, f.int(row.n));
          // events in the order of the header: the compared arm, then the reference
          const ev = [m.other, m.reference]
            .map((k) => row.arms.find((a) => a.key === k))
            .map((a) => (a ? f.int(a.events) : '–'))
            .join(' | ');
          text(textX[1]!, ev);
          if (row.status === 'ok') {
            const [x0] = api.coord([row.lower!, params.dataIndex]);
            const [x1] = api.coord([row.upper!, params.dataIndex]);
            const [xe] = api.coord([row.hr!, params.dataIndex]);
            children.push({
              type: 'line',
              shape: { x1: x0, y1: y, x2: x1, y2: y },
              style: { stroke: p['ink-1'], lineWidth: 1.5 },
            });
            const size = l.field === null ? 10 : 8;
            children.push({
              type: 'rect',
              name: 'point',
              shape: { x: xe - size * 0.5, y: y - size * 0.5, width: size, height: size },
              style: { fill: p['ink-1'] },
            });
            text(
              textX[2]! + 96,
              t('valueCi', { v: f.hr(row.hr), ci: f.range(row.lower, row.upper, f.hr) }),
            );
          } else {
            text(textX[2]! + 96, ctx.labels.t(`statusShort.${row.status}`), 400, p['ink-2']);
          }
          return { type: 'group', $mergeChildren: false, children };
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
          lineStyle: { color: p['line-axis'], width: 1, type: 'solid' },
          data: [{ xAxis: 1 }],
        },
      },
    ],
  };
  const other = m.other === null ? '–' : ctx.labels.value(m.by, m.other);
  const ref = ctx.labels.value(m.by, m.reference);
  return {
    state: 'chart',
    option,
    table,
    summary,
    legend: [],
    height: m.lines.length * FOREST_ROW_PX + 98,
    footer: [t('forest.favours', { arm: other }), t('forest.favours', { arm: ref })],
  };
}
