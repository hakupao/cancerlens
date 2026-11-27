/**
 * Dispatch: an engine result and the view's drawing settings -> what the tile shows. A result of
 * another type than the view draws (an edited request) gets its table and a note, never a crash.
 */
import type {
  AggregateResult,
  FlowResult,
  RequestError,
  RunResult,
} from '../../../engine/aggregate/index.ts';
import type {
  ForestResult,
  KmResult,
  ResponseResult,
  TteResult,
} from '../../../engine/analysis/index.ts';
import {
  aggregateBuild,
  aggregateModel,
  aggregateTable,
  type AggForm,
  type Orientation,
} from './aggregate.ts';
import { flowBuild, flowModel, flowTable } from './flow.ts';
import { forestBuild, forestModel, forestTable } from './forest.ts';
import { kmBuild, kmModel, kmTable } from './km.ts';
import { responseBuild, responseModel, responseTable } from './response.ts';
import { tteModel, tteTable } from './tte.ts';
import { cell, type Built, type Ctx, type TableModel } from './types.ts';

export type ViewKind = 'aggregate' | 'km' | 'forest' | 'flow' | 'response' | 'tte';

export interface Draw {
  form: AggForm;
  orientation: Orientation;
  band: boolean;
  hideEmpty: boolean;
}
export const DEFAULT_DRAW: Draw = {
  form: 'grouped',
  orientation: 'v',
  band: false,
  hideEmpty: true,
};

export type Shown =
  | Built
  | { state: 'error'; errors: RequestError[] }
  | { state: 'wrong'; table: TableModel | null; summary: string }
  /** A comparison shown as a readout (tte): its table, the tile draws the readout. */
  | { state: 'readout'; table: TableModel; summary: string };

/** A summary metric (mean, median, ...) per bucket: a table, no chart. */
function summaryTable(r: AggregateResult, ctx: Ctx): TableModel {
  const f = ctx.labels.fmt;
  const keys = ['n', 'missing', 'mean', 'sd', 'median', 'q1', 'q3', 'min', 'max'] as const;
  const [d0, d1] = r.dims;
  const label = (k: unknown[]) =>
    k.map((v, i) => ctx.labels.value(r.dims[i]!.field, v as never)).join(' · ') ||
    ctx.labels.t('allPatients');
  return {
    columns: [
      {
        label: [d0, d1]
          .filter(Boolean)
          .map((d) => ctx.labels.field(d!.field))
          .join(' × '),
        numeric: false,
      },
      ...keys.map((k) => ({ label: ctx.labels.t(`stats.${k}`), numeric: true })),
    ],
    rows: r.cells.map((c) => {
      const s = c.value as unknown as Record<string, number | null>;
      return {
        head: label(c.key),
        cells: keys.map((k) => {
          const v = s?.[k] ?? null;
          return cell(v === null ? '–' : f.num(v, k === 'n' || k === 'missing' ? 0 : 2), v);
        }),
      };
    }),
  };
}

/** The table of any result, whatever view it is shown in. */
export function tableOf(
  r: Exclude<RunResult, { ok: false }>,
  body: unknown,
  ctx: Ctx,
): TableModel | null {
  switch (r.type) {
    case 'aggregate': {
      const m = aggregateModel(r, body, ctx);
      return m ? aggregateTable(m, ctx) : summaryTable(r, ctx);
    }
    case 'km':
      return kmTable(kmModel(r, ctx), ctx);
    case 'forest':
      return forestTable(forestModel(r, ctx, false), ctx);
    case 'flow':
      return flowTable(flowModel(r, ctx), ctx);
    case 'response':
      return responseTable(responseModel(r, ctx), ctx);
    case 'tte':
      return tteTable(tteModel(r, ctx), ctx);
    default:
      return null;
  }
}

export function show(
  kind: ViewKind,
  result: RunResult,
  body: unknown,
  draw: Draw,
  ctx: Ctx,
): Shown {
  if (!result.ok) return { state: 'error', errors: result.errors };
  if (result.type !== kind)
    return { state: 'wrong', table: tableOf(result, body, ctx), summary: '' };
  switch (result.type) {
    case 'aggregate': {
      const b = aggregateBuild(result, body, draw.form, draw.orientation, ctx);
      if (b.state === 'empty' && b.reason === 'summary')
        return { ...b, table: summaryTable(result, ctx) };
      return b;
    }
    case 'km':
      return kmBuild(result as KmResult, ctx, { band: draw.band });
    case 'forest':
      return forestBuild(result as ForestResult, ctx, { hideEmpty: draw.hideEmpty });
    case 'flow':
      return flowBuild(result as FlowResult, ctx);
    case 'response':
      return responseBuild(result as ResponseResult, ctx);
    default: {
      const m = tteModel(result as TteResult, ctx);
      const f = ctx.labels.fmt;
      return {
        state: 'readout',
        table: tteTable(m, ctx),
        summary: ctx.labels.t('summary.tte', {
          param: m.param,
          hr: m.hr ? f.hr(m.hr.estimate) : '–',
          p: f.p(m.p),
        }),
      };
    }
  }
}

/** The texts of the label column on the left of a chart (measured by the tile, so the column
 * fits its longest entry and the KM risk table lines up with the plot). */
export function columnLabels(result: RunResult, ctx: Pick<Ctx, 'labels'>): string[] {
  if (!result.ok) return [];
  const L = ctx.labels;
  switch (result.type) {
    case 'km':
      return result.curves.map((c) =>
        result.by === null ? L.t('allPatients') : L.value(result.by, c.missing ? null : c.key),
      );
    case 'forest':
      return [
        L.t('forest.overall'),
        ...result.rows.map((r) => `   ${L.value(r.field ?? '', r.missing ? null : r.key)}`),
        ...[...new Set(result.rows.map((r) => r.field ?? ''))].map((f) => L.field(f)),
      ];
    case 'response':
      return result.rows.map((r) =>
        result.by === null ? L.t('allPatients') : L.value(result.by, r.missing ? null : r.key),
      );
    case 'aggregate': {
      const d = result.dims[0];
      return d ? d.buckets.map((b) => L.value(d.field, b.key, b)) : [];
    }
    default:
      return [];
  }
}
