/**
 * The cohort endpoints page's views from its model (`engine/analysis/rwd-endpoints.ts`): the
 * Kaplan–Meier charts of rwOS and rwTTNT (the analysis page's builder, `build/km.ts`, with the
 * cohort's axes), the cumulative incidence of the next line and of death before it, Gray's test
 * and the two-level hazard ratios in words, the table views and the text summaries, in the
 * language shown. Pure (unit-tested): no DOM, no ECharts runtime; every number is a field of the
 * model.
 */
import { joinList } from '../charts/build/common.ts';
import { kmBuild, LEVEL_DASH } from '../charts/build/km.ts';
import { cell, rangeCell, type Ctx, type TableModel } from '../charts/build/types.ts';
import { toMonths } from '../charts/format.ts';
import { KM_GRID } from '../charts/layout.ts';
import { KM_LEVEL_STYLE, type Token } from '../charts/tokens.ts';
import { cifAt } from '../analysis/competing.ts';
import { yTop } from '../analysis/competingBuild.ts';
import type { Cif, Cox, Gray } from '../../engine/analysis/competing.ts';
import { DAYS_PER_MONTH } from '../../engine/analysis/types.ts';
import { KM_MIN_AT_RISK, RISK_STEP_MONTHS } from '../../engine/analysis/rwd-overview.ts';
import type {
  CauseKey,
  EndpointKm,
  Level,
  RwdEndpoints,
} from '../../engine/analysis/rwd-endpoints.ts';
import type { RwdT, RwdView } from './overviewBuild.ts';

export type EndpointKind = 'rwos' | 'rwttnt';

import { CIF_HEIGHT } from './reserves.ts';
export { CIF_HEIGHT };
/** The months at which the summary reads the cumulative incidence (two years). */
export const CIF_SUMMARY_MONTHS = 24;
const CIF_LEFT = 56;
const CIF_RIGHT = 24;

/** A level's name: the field's value (or "not recorded"), or every patient when not split. */
export const levelName = (by: string | null, key: Level['key'], ctx: Pick<Ctx, 'labels'>) =>
  by === null ? ctx.labels.t('allPatients') : ctx.labels.value(by, key);

/** rwOS or rwTTNT: the KM chart with the endpoint's axes, its events named, and notes for the
 * curves cut short. */
export function kmEndpointView(e: RwdEndpoints, kind: EndpointKind, t: RwdT, ctx: Ctx): RwdView {
  const km: EndpointKm = e[kind];
  const built = kmBuild(km, ctx, { band: false, medianRight: true });
  const f = ctx.labels.fmt;
  const table = built.table
    ? {
        ...built.table,
        columns: built.table.columns.map((c, i) =>
          i === 2 ? { ...c, label: t(`endpoints.${kind}.events`) } : c,
        ),
      }
    : { columns: [], rows: [] };
  const drawn = km.curves.filter((c) => c.n > 0);
  const summary = t(`endpoints.${kind}.summary`, {
    list: joinList(
      drawn.map((c) =>
        t(`endpoints.${kind}.item`, {
          label: levelName(km.by, c.missing ? null : c.key, ctx),
          n: f.int(c.n),
          events: f.int(c.events),
          median:
            c.median.t === null
              ? ctx.labels.t('km.medianNotReached')
              : ctx.labels.t('km.medianValue', { m: f.months(c.median.t) }),
        }),
      ),
      ctx,
    ),
  });
  if (built.state !== 'chart') return { option: null, table, summary, legend: [] };
  // a level with patients whose curve stops at once (fewer than KM_MIN_AT_RISK from the start)
  const short = drawn.filter((c) => c.rows.length === 0);
  const o = built.option as { xAxis: Record<string, unknown>; yAxis: Record<string, unknown> };
  return {
    option: {
      ...built.option,
      xAxis: { ...o.xAxis, interval: RISK_STEP_MONTHS, name: t(`endpoints.${kind}.x`) },
      yAxis: { ...o.yAxis, name: t(`endpoints.${kind}.y`) },
    },
    table,
    summary,
    legend: built.legend,
    notes: [
      ...(built.notes ?? []),
      t('km.tail', { min: KM_MIN_AT_RISK }),
      ...(short.length
        ? [
            t('endpoints.short', {
              list: joinList(
                short.map((c) => levelName(km.by, c.missing ? null : c.key, ctx)),
                ctx,
              ),
              min: KM_MIN_AT_RISK,
            }),
          ]
        : []),
    ],
  };
}

/** One curve of the cumulative incidence chart. */
interface CifCurve {
  label: string;
  token: Token;
  dash: number[] | null;
  cif: Cif;
}

/** The curves drawn: not split (or one level only: nothing to compare), the next line and death
 * before it for every patient; split into levels, the chosen cause per level (a level's colour
 * and line type as on the KM charts). */
function cifCurves(e: RwdEndpoints, cause: CauseKey, t: RwdT, ctx: Ctx): CifCurve[] {
  const by = e.rwttnt.by;
  if (by === null || e.split.status !== 'ok') {
    const all = e.cif.levels[0]!;
    return [
      {
        label: t('endpoints.cif.nextLine'),
        token: KM_LEVEL_STYLE[0]!.token,
        dash: null,
        cif: all.nextLine,
      },
      {
        label: t('endpoints.cif.death'),
        token: KM_LEVEL_STYLE[1]!.token,
        dash: LEVEL_DASH[1]!,
        cif: all.death,
      },
    ];
  }
  return e.cif.levels.map((l, i) => ({
    label: levelName(by, l.missing ? null : l.key, ctx),
    token: l.missing ? 'data-na' : KM_LEVEL_STYLE[i % KM_LEVEL_STYLE.length]!.token,
    dash: LEVEL_DASH[i % LEVEL_DASH.length]!,
    cif: l[cause],
  }));
}

/** Fields whose levels differ plainly in the cancers they hold (or are the cancers): the Gray
 * line says that a difference cannot be put down to the field. */
const CONFOUND = new Set(['ADSL.SEX', 'ADSL.CANCTYPE']);

/** Gray's test of the chosen cause across the levels, in words (null when not split). */
export function grayText(g: Gray | null, t: RwdT, ctx: Pick<Ctx, 'labels'>): string | null {
  if (!g) return null;
  const f = ctx.labels.fmt;
  if (g.status === 'ok' && g.statistic !== null)
    return t('endpoints.cif.gray', { stat: f.num(g.statistic, 2), df: g.df, p: f.p(g.p) });
  return t(`endpoints.cif.grayStatus.${g.status}`);
}

/** The cumulative incidence tile: the chart, its table (every 12 months), its summary and legend,
 * and Gray's test when split. */
export function cifView(
  e: RwdEndpoints,
  cause: CauseKey,
  t: RwdT,
  ctx: Ctx,
): RwdView & { gray: string | null; confound: string | null } {
  const f = ctx.labels.fmt;
  const p = ctx.palette;
  const curves = cifCurves(e, cause, t, ctx).filter((c) => c.cif.n > 0);
  // each curve drawn while at least KM_MIN_AT_RISK of its patients are still followed, as the
  // KM curves (the table view and the summary read the whole estimate)
  const drawnRows = (c: CifCurve) => c.cif.rows.filter((r) => r.nRisk >= KM_MIN_AT_RISK);
  const top = yTop(curves.flatMap((c) => drawnRows(c).map((r) => r.cif)));
  const short = curves.filter((c) => drawnRows(c).length === 0);
  // the axis to the longest curve as drawn (not to the last record of anyone)
  const lastDrawn = Math.max(0, ...curves.flatMap((c) => drawnRows(c).map((r) => r.t)));
  const xMax = toMonths(lastDrawn > 0 ? lastDrawn : e.cif.last) + 0.5;
  const times = e.rwttnt.riskTimes;
  const table: TableModel = {
    columns: [
      { label: t('endpoints.cif.colTime'), numeric: false },
      ...curves.flatMap((c) => [
        { label: t('endpoints.cif.colCif', { label: c.label }), numeric: true },
        { label: t('endpoints.cif.colCi', { label: c.label }), numeric: true },
        { label: t('endpoints.cif.colRisk', { label: c.label }), numeric: true },
      ]),
    ],
    rows: times.map((tm) => ({
      head: f.monthsShort(tm),
      cells: curves.flatMap((c) => {
        const x = cifAt(c.cif, tm);
        return [
          cell(f.pct(x.cif), x.cif),
          rangeCell(f.range(x.lower, x.upper, f.pct), x.lower, x.upper),
          cell(f.int(x.atRisk), x.atRisk),
        ];
      }),
    })),
  };
  const gray = e.cif.gray
    ? grayText(e.cif.gray[cause], t, ctx)
    : e.split.status === 'one-level'
      ? t('endpoints.cif.grayStatus.one-group')
      : null;
  // the plainest confounding of a split, said next to the test
  const confound =
    e.split.status === 'ok' && e.split.field && CONFOUND.has(e.split.field)
      ? t(`endpoints.cif.confound.${e.split.field.slice(5)}`)
      : null;
  const summary = t('endpoints.cif.summary', {
    list: joinList(
      curves.map((c) =>
        t('endpoints.cif.item', {
          label: c.label,
          n: f.int(c.cif.n),
          events: f.int(c.cif.events),
          months: CIF_SUMMARY_MONTHS,
          at: f.pct(cifAt(c.cif, CIF_SUMMARY_MONTHS * DAYS_PER_MONTH).cif),
        }),
      ),
      ctx,
    ),
  });
  if (curves.length === 0) return { option: null, table, summary, legend: [], gray, confound };
  const option = {
    animation: false,
    grid: { left: CIF_LEFT, right: CIF_RIGHT, top: KM_GRID.top, bottom: KM_GRID.bottom },
    xAxis: {
      type: 'value',
      min: 0,
      max: xMax,
      interval: RISK_STEP_MONTHS,
      name: t('endpoints.rwttnt.x'),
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
      name: t('endpoints.cif.y'),
      nameTextStyle: { align: 'left' },
      axisLabel: { formatter: (v: number) => f.pct0(v) },
    },
    series: curves.map((c, i) => ({
      type: 'line',
      name: c.label,
      step: 'end',
      showSymbol: false,
      z: 4 + i,
      data: [[0, 0], ...drawnRows(c).map((r) => [toMonths(r.t), r.cif])],
      lineStyle: { color: p[c.token], width: 2, type: c.dash ?? 'solid' },
      itemStyle: { color: p[c.token] },
      emphasis: { disabled: true },
    })),
  };
  return {
    option,
    table,
    summary,
    legend: curves.map((c) => ({ label: c.label, token: c.token, line: true, dash: c.dash })),
    notes: [
      t('km.tail', { min: KM_MIN_AT_RISK }),
      ...(short.length
        ? [
            t('endpoints.short', {
              list: joinList(
                short.map((c) => c.label),
                ctx,
              ),
              min: KM_MIN_AT_RISK,
            }),
          ]
        : []),
    ],
    gray,
    confound,
  };
}

/** A Cox fit in words when it gives no ratio, else null. */
export function coxStatus(c: Cox, t: RwdT): string | null {
  return c.status === 'ok' && c.hr !== null ? null : t(`endpoints.hr.status.${c.status}`);
}

/** The two-level comparison: one row per endpoint (events per level, the hazard ratio of the
 * second level against the first with its interval, the Wald p value). */
export function hrTable(e: RwdEndpoints, t: RwdT, ctx: Pick<Ctx, 'labels'>): TableModel | null {
  const hr = e.hr;
  if (!hr) return null;
  const f = ctx.labels.fmt;
  const by = e.split.field!;
  const ref = levelName(by, hr.reference.key, ctx);
  const other = levelName(by, hr.other.key, ctx);
  const events = (km: EndpointKm, i: number) => {
    const c = km.curves[i]!;
    return cell(`${f.int(c.events)} / ${f.int(c.n)}`, c.events);
  };
  return {
    columns: [
      { label: t('endpoints.hr.endpoint'), numeric: false },
      { label: t('endpoints.hr.eventsOf', { label: ref }), numeric: true },
      { label: t('endpoints.hr.eventsOf', { label: other }), numeric: true },
      { label: t('endpoints.hr.hrCi'), numeric: true },
      { label: t('endpoints.hr.p'), numeric: true },
    ],
    rows: (['rwos', 'rwttnt'] as const).map((k) => {
      const c = hr[k];
      const status = coxStatus(c, t);
      return {
        head: t(`endpoints.${k}.short`),
        cells: [
          events(e[k], 0),
          events(e[k], 1),
          status
            ? cell(status)
            : rangeCell(`${f.hr(c.hr)} (${f.range(c.lower, c.upper, f.hr)})`, c.lower, c.upper),
          cell(status ? '–' : f.p(c.p), status ? null : c.p),
        ],
      };
    }),
  };
}
