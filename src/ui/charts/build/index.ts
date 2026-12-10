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
  Table1Result,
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
import { rangeBuild, rangeModel, rangeTable } from './range.ts';
import { forestBuild, forestModel, forestTable } from './forest.ts';
import { kmBuild, kmModel, kmTable } from './km.ts';
import {
  aeTableModel,
  aeTableSummary,
  aeTableTable,
  bflyBuild,
  type AeExtra,
  type BflyRows,
} from './ae.ts';
import { borBarBuild, orrModel, orrSummary, orrTable } from './orr.ts';
import { responseBuild, responseModel, responseTable } from './response.ts';
import { table1Model, table1Summary, table1Table } from './table1.ts';
import { tteModel, tteTable } from './tte.ts';
import type { Built, Ctx, TableModel } from './types.ts';

export type ViewKind =
  | 'aggregate'
  | 'km'
  | 'forest'
  | 'flow'
  | 'response'
  | 'tte'
  /** The CONSORT diagram: a flow result drawn as boxes (HTML, by the page). */
  | 'consort'
  | 'table1'
  /** The objective response rate table: a response result drawn in HTML by the page. */
  | 'orr'
  /** The stacked response bar of the response section (no counts table under it). */
  | 'borbar'
  /** The adverse event table: aggregate results drawn in HTML by the page. */
  | 'aetable'
  /** The adverse event butterfly plot (shares of each arm and their difference, by event term). */
  | 'aebutterfly'
  /** Drawn from the data in the browser, with no request (views/DataTile.tsx). */
  | 'data';

/** The result type each kind of view draws. */
const RESULT_OF: Record<ViewKind, string> = {
  aggregate: 'aggregate',
  km: 'km',
  forest: 'forest',
  flow: 'flow',
  response: 'response',
  tte: 'tte',
  consort: 'flow',
  table1: 'table1',
  orr: 'response',
  borbar: 'response',
  aetable: 'aggregate',
  aebutterfly: 'aggregate',
  data: 'none',
};

export interface Draw {
  form: AggForm;
  orientation: Orientation;
  band: boolean;
  hideEmpty: boolean;
  /** Table 1: the tests are shown (the analysis page's switch; off by default). */
  tests?: boolean;
  /** The AE table: the request it draws (its own, unedited) and the section's further results,
   * run by the page with the same group. An edited request is shown as its data table. */
  ae?: { body: unknown; extra: AeExtra } | null;
  /** The butterfly plot: the event terms drawn, in order (null: every term of the result). */
  terms?: BflyRows | null;
  /** The response bar fills the height its tile gives it (a dashboard grid cell, P2-3): its bars
   * grow with it, up to a limit, instead of keeping the page's 22 px. */
  fill?: boolean;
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
  | { state: 'readout'; table: TableModel; summary: string }
  /** Drawn in HTML by the page (the CONSORT diagram, the baseline table): its table. */
  | { state: 'dom'; table: TableModel; summary: string };

/** A summary metric (mean, median, ...) per bucket: the table of the range chart. */
function summaryTable(r: AggregateResult, body: unknown, ctx: Ctx): TableModel {
  return rangeTable(rangeModel(r, body, ctx)!, ctx);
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
      return m ? aggregateTable(m, ctx) : summaryTable(r, body, ctx);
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
    case 'table1':
      return table1Table(table1Model(r, ctx), ctx);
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
  if (result.type !== RESULT_OF[kind])
    return { state: 'wrong', table: tableOf(result, body, ctx), summary: '' };
  if (kind === 'consort') {
    const f = result as FlowResult;
    return {
      state: 'dom',
      table: flowTable(flowModel(f, ctx), ctx),
      summary: ctx.labels.t('summary.consort', { n: ctx.labels.fmt.int(f.group.count) }),
    };
  }
  if (kind === 'orr') {
    const m = orrModel(result as ResponseResult, ctx);
    const table = orrTable(m, ctx);
    const summary = orrSummary(m, ctx);
    // no patient in the group: said in words, as the charts do (no empty table)
    if (m.groupCount === 0 || m.rows.length === 0)
      return { state: 'empty', reason: 'group', table, summary };
    return { state: 'dom', table, summary };
  }
  if (kind === 'borbar') return borBarBuild(result as ResponseResult, ctx, draw.fill === true);
  // the safety views count patients: a request counting records (an edit) is shown as its table
  const patients = (r: AggregateResult) => (r.metric as { count?: string }).count === 'subjects';
  if ((kind === 'aetable' || kind === 'aebutterfly') && !patients(result as AggregateResult))
    return { state: 'wrong', table: tableOf(result, body, ctx), summary: '' };
  if (kind === 'aetable') {
    const own = draw.ae && JSON.stringify(draw.ae.body) === JSON.stringify(body);
    if (!own) return { state: 'wrong', table: tableOf(result, body, ctx), summary: '' };
    const m = aeTableModel(result as AggregateResult, draw.ae!.extra, ctx);
    const table = aeTableTable(m, ctx);
    const summary = aeTableSummary(m, ctx);
    // no patient in the group: said in words, as the charts do (no empty table)
    if (m.groupCount === 0 || m.arms.length === 0)
      return { state: 'empty', reason: 'group', table, summary };
    // patients but no event of this kind: a sentence over the one-row table, no reserved space
    if (m.groups.length === 0)
      return { state: 'status', text: ctx.labels.t('ae.noEvents'), table, summary };
    return { state: 'dom', table, summary };
  }
  if (kind === 'aebutterfly') {
    const r = result as AggregateResult;
    // an edited request of another shape is drawn as its table
    if (r.dims.length !== 2 || r.dims[0]!.field !== 'ADAE.AEDECOD')
      return { state: 'wrong', table: tableOf(result, body, ctx), summary: '' };
    return bflyBuild(r, draw.terms ?? null, ctx);
  }
  switch (result.type) {
    case 'aggregate': {
      const summary = 'summary' in result.metric;
      // the range chart draws a summary metric, and only that
      if (draw.form === 'range')
        return summary
          ? rangeBuild(result, body, draw.orientation, ctx)
          : { state: 'empty', reason: 'form', table: tableOf(result, body, ctx), summary: '' };
      const b = aggregateBuild(result, body, draw.form, draw.orientation, ctx);
      if (b.state === 'empty' && b.reason === 'summary')
        return { ...b, table: summaryTable(result, body, ctx) };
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
    case 'table1': {
      const m = table1Model(result as Table1Result, ctx);
      const table = table1Table(m, ctx, draw.tests === true);
      // no patient in the group: said in words, as the charts do (no empty table)
      if (m.groupCount === 0)
        return { state: 'empty', reason: 'group', table, summary: table1Summary(m, ctx) };
      return { state: 'dom', table, summary: table1Summary(m, ctx) };
    }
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
      // the curves drawn (levels with patients), as the risk table lists them
      return result.curves
        .filter((c) => c.n > 0)
        .map((c) =>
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
