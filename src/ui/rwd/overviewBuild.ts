/**
 * The cohort overview's views from its model (`overview.ts`): the ECharts options, the table views
 * and the text summaries, in the language shown. Pure (unit-tested): no DOM, no ECharts runtime.
 * It computes nothing: every number is a field of the model, and shares are written by
 * `format.ts` (`share`). The Kaplan–Meier chart is the analysis page's own builder (`build/km.ts`)
 * with the cohort's axes: months since the advanced diagnosis, a tick every 12 months.
 */
import { kmBuild } from '../charts/build/km.ts';
import { esc, fillStyle, joinList, tipRow } from '../charts/build/common.ts';
import {
  cell,
  rangeCell,
  type Ctx,
  type LegendItem,
  type TableModel,
} from '../charts/build/types.ts';
import { share } from '../charts/format.ts';
import { KM_LEVEL_STYLE, type Token } from '../charts/tokens.ts';
import {
  CANCERS,
  KM_MIN_AT_RISK,
  RISK_STEP_MONTHS,
  type Cancer,
  type RwdOverview,
} from '../../engine/analysis/rwd-overview.ts';

/** The cohort's dictionary (the `rwd` namespace). */
export type RwdT = (key: string, values?: Record<string, string | number>) => string;

/** Each cancer's colour: the KM curves' four colours (`KM_LEVEL_STYLE`), in the order of
 * `CANCERS`, on every chart of the page. The KM builder colours curves by their place among the
 * curves drawn; with every cancer drawn (each has patients) the place is the cancer's. */
export const CANCER_TOKEN: Record<Cancer, Token> = Object.fromEntries(
  CANCERS.map((c, i) => [c, KM_LEVEL_STYLE[i]!.token]),
) as Record<Cancer, Token>;

export const cancerName = (t: RwdT, c: Cancer) => t(`cancer.${c}`);

export interface RwdView {
  option: Record<string, unknown> | null;
  table: TableModel;
  summary: string;
  legend: LegendItem[];
  notes?: string[];
}

/** Heights of the charts (px). */
import { COMPOSITION_HEIGHT, ENROLMENT_HEIGHT } from './reserves.ts';
export { COMPOSITION_HEIGHT, ENROLMENT_HEIGHT };

/** The KPI figures as text. */
export function kpis(m: RwdOverview, t: RwdT, ctx: Pick<Ctx, 'labels'>) {
  const f = ctx.labels.fmt;
  return {
    patients: f.int(m.n),
    cancers: f.int(m.cancers),
    followUp: m.followUp.t === null ? f.nr : t('kpi.followUpValue', { m: f.months(m.followUp.t) }),
    deaths: f.int(m.deaths),
    deathsShare: f.pct(share(m.deaths, m.n)),
    twoLines: f.int(m.twoLines),
    twoLinesShare: f.pct(share(m.twoLines, m.n)),
  };
}

/** Patients by cancer: one horizontal bar per cancer, its count and share at its end. */
export function compositionView(m: RwdOverview, t: RwdT, ctx: Ctx): RwdView {
  const f = ctx.labels.fmt;
  const rows = m.byCancer.map((b) => ({
    ...b,
    label: cancerName(t, b.cancer),
    share: share(b.n, m.n),
  }));
  const table: TableModel = {
    columns: [
      { label: t('survival.cancer'), numeric: false },
      { label: t('composition.axis'), numeric: true },
      { label: t('composition.share'), numeric: true },
    ],
    rows: rows.map((r) => ({
      head: r.label,
      cells: [cell(f.int(r.n), r.n), { text: f.pct(r.share), value: null, share: r.share }],
    })),
  };
  const summary = t('composition.summary', {
    list: joinList(
      rows.map((r) =>
        t('composition.item', { label: r.label, n: f.int(r.n), pct: f.pct(r.share) }),
      ),
      ctx,
    ),
  });
  const option = {
    animation: false,
    grid: { left: Math.max(80, ctx.labelWidth), right: 112, top: 8, bottom: 40 },
    xAxis: {
      type: 'value',
      name: t('composition.axis'),
      nameLocation: 'middle',
      nameGap: 28,
      axisLabel: { formatter: (v: number) => f.int(v), hideOverlap: true },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: rows.map((r) => r.label),
      axisTick: { show: false },
    },
    tooltip: {
      trigger: 'item',
      formatter: (p: { dataIndex: number }) => {
        const r = rows[p.dataIndex]!;
        return `<div style="margin-bottom:4px">${esc(r.label)}</div>${tipRow(t('composition.axis'), f.int(r.n))}${tipRow(t('composition.share'), f.pct(r.share))}`;
      },
    },
    series: [
      {
        type: 'bar',
        barMaxWidth: 28,
        emphasis: { disabled: true },
        data: rows.map((r) => ({
          value: r.n,
          itemStyle: fillStyle(CANCER_TOKEN[r.cancer], ctx),
        })),
        label: {
          show: true,
          position: 'right',
          distance: 8,
          color: ctx.palette['ink-1'],
          fontSize: 13,
          fontFamily: ctx.palette.font,
          formatter: (p: { dataIndex: number }) =>
            `${f.int(rows[p.dataIndex]!.n)} (${f.pct(rows[p.dataIndex]!.share)})`,
        },
      },
    ],
  };
  return { option, table, summary, legend: [] };
}

/** Patients by year of advanced diagnosis: one column per year; the table splits each year by
 * cancer. */
export function enrolmentView(m: RwdOverview, t: RwdT, ctx: Ctx): RwdView {
  const f = ctx.labels.fmt;
  const years = m.byYear.map((y) => String(y.year));
  const table: TableModel = {
    columns: [
      { label: t('enrolment.year'), numeric: false },
      { label: ctx.labels.t('total'), numeric: true },
      ...CANCERS.map((c) => ({ label: cancerName(t, c), numeric: true })),
    ],
    rows: m.byYear.map((y) => ({
      head: String(y.year),
      cells: [cell(f.int(y.n), y.n), ...y.cancers.map((n) => cell(f.int(n), n))],
    })),
  };
  const summary = t('enrolment.summary', {
    list: joinList(
      m.byYear.map((y) => t('enrolment.item', { year: String(y.year), n: f.int(y.n) })),
      ctx,
    ),
  });
  const option = {
    animation: false,
    grid: { left: 56, right: 24, top: 28, bottom: 48 },
    xAxis: {
      type: 'category',
      data: years,
      name: t('enrolment.x'),
      nameLocation: 'middle',
      nameGap: 32,
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      name: t('enrolment.y'),
      nameTextStyle: { align: 'left' },
      axisLabel: { formatter: (v: number) => f.int(v) },
    },
    tooltip: {
      trigger: 'item',
      formatter: (p: { dataIndex: number }) => {
        const y = m.byYear[p.dataIndex]!;
        return `<div style="margin-bottom:4px">${esc(String(y.year))}</div>${tipRow(t('enrolment.y'), f.int(y.n))}`;
      },
    },
    series: [
      {
        type: 'bar',
        barMaxWidth: 40,
        emphasis: { disabled: true },
        itemStyle: { ...fillStyle('data-2', ctx), borderRadius: [3, 3, 0, 0] },
        data: m.byYear.map((y) => y.n),
        label: {
          show: !ctx.narrow,
          position: 'top',
          distance: 4,
          color: ctx.palette['ink-2'],
          fontSize: 12,
          fontFamily: ctx.palette.font,
          formatter: (p: { value: number }) => f.int(p.value),
        },
      },
    ],
  };
  return { option, table, summary, legend: [] };
}

/** rwOS by cancer: the analysis page's KM builder with the cohort's axes, events named recorded
 * deaths, and a summary of its own. */
export function kmView(m: RwdOverview, t: RwdT, ctx: Ctx): RwdView {
  const built = kmBuild(m.km, ctx, { band: false });
  const f = ctx.labels.fmt;
  const table = built.table
    ? {
        ...built.table,
        columns: built.table.columns.map((c, i) => (i === 2 ? { ...c, label: t('km.deaths') } : c)),
      }
    : { columns: [], rows: [] };
  const summary = t('km.summary', {
    list: joinList(
      // the cancers with patients in the group (a curve of no patient is not drawn)
      m.survival
        .filter((s) => s.n > 0)
        .map((s) =>
          ctx.labels.t('summary.kmCurve', {
            label: cancerName(t, s.cancer),
            n: f.int(s.n),
            events: f.int(s.events),
            median:
              s.median.t === null
                ? ctx.labels.t('km.medianNotReached')
                : ctx.labels.t('km.medianValue', { m: f.months(s.median.t) }),
          }),
        ),
      ctx,
    ),
  });
  if (built.state !== 'chart') return { option: null, table, summary, legend: [] };
  const o = built.option as { xAxis: Record<string, unknown>; yAxis: Record<string, unknown> };
  const option = {
    ...built.option,
    xAxis: { ...o.xAxis, interval: RISK_STEP_MONTHS, name: t('km.x') },
    yAxis: { ...o.yAxis, name: t('km.y') },
  };
  return {
    option,
    table,
    summary,
    legend: built.legend,
    notes: [...(built.notes ?? []), t('km.tail', { min: KM_MIN_AT_RISK })],
  };
}

/** The medians of rwOS, one row per cancer. */
export function survivalTable(m: RwdOverview, t: RwdT, ctx: Pick<Ctx, 'labels'>): TableModel {
  const f = ctx.labels.fmt;
  return {
    columns: [
      { label: t('survival.cancer'), numeric: false },
      { label: t('survival.patients'), numeric: true },
      { label: t('survival.deaths'), numeric: true },
      { label: t('survival.median'), numeric: true },
      { label: t('survival.interval'), numeric: true },
    ],
    rows: m.survival.map((s) => ({
      head: cancerName(t, s.cancer),
      // a cancer without patients in the group: no estimate (not "not reached")
      cells:
        s.n === 0
          ? [cell(f.int(0), 0), cell(f.int(0), 0), cell('–'), cell('–')]
          : [
              cell(f.int(s.n), s.n),
              cell(f.int(s.events), s.events),
              cell(f.months(s.median.t), s.median.t),
              rangeCell(
                f.monthsRange(s.median.lower, s.median.upper),
                s.median.lower,
                s.median.upper,
              ),
            ],
    })),
  };
}

/** The completeness matrix's shading: five steps of the share recorded, [0, 20), [20, 40), …,
 * [80, 100], of the share as shown (one decimal of a percent: 79.96% is shown 80.0% and is in the
 * top step); null where the variable does not apply. */
export const heatLevel = (s: number | null): number | null =>
  s === null ? null : Math.min(4, Math.floor(Math.round(s * 1000) / 200));

export interface HeatCell {
  text: string;
  /** No patient of this cancer in the group: nothing to measure (not "does not apply"). */
  empty?: boolean;
  /** For screen readers and the table view: the share, the patients and the variable. */
  label: string;
  share: number | null;
  level: number | null;
  recorded: number | null;
  of: number | null;
}

/** The completeness matrix: one row per variable, one cell per cancer. */
export function completenessView(m: RwdOverview, t: RwdT, ctx: Pick<Ctx, 'labels'>) {
  const f = ctx.labels.fmt;
  const rows = m.completeness.map((r) => ({
    key: r.key,
    head: t(`completeness.rows.${r.key}`),
    cells: r.cells.map((c, i): HeatCell => {
      if (!c)
        return {
          text: '–',
          label: t('completeness.notApplicable'),
          share: null,
          level: null,
          recorded: null,
          of: null,
        };
      if (c.of === 0)
        return {
          text: '–',
          label: `${cancerName(t, CANCERS[i]!)}: ${t('completeness.noPatients')}`,
          empty: true,
          share: null,
          level: null,
          recorded: 0,
          of: 0,
        };
      const s = share(c.recorded, c.of);
      const pct = f.pct(s);
      return {
        text: pct,
        label: `${cancerName(t, CANCERS[i]!)}: ${t('completeness.cell', { pct, n: f.int(c.recorded), of: f.int(c.of) })}`,
        share: s,
        level: heatLevel(s),
        recorded: c.recorded,
        of: c.of,
      };
    }),
  }));
  const table: TableModel = {
    columns: [
      { label: t('completeness.variable'), numeric: false },
      ...CANCERS.map((c) => ({ label: cancerName(t, c), numeric: true })),
    ],
    rows: rows.map((r) => ({
      head: r.head,
      cells: r.cells.map((c) =>
        c.empty
          ? cell(t('completeness.noPatients'))
          : c.share === null
            ? cell(t('completeness.notApplicable'))
            : {
                text: t('completeness.cell', {
                  pct: c.text,
                  n: f.int(c.recorded!),
                  of: f.int(c.of!),
                }),
                value: c.recorded,
                share: c.share,
              },
      ),
    })),
  };
  const summary = t('completeness.summary', {
    list: joinList(
      rows.map((r) =>
        t('completeness.item', {
          variable: r.head,
          cells: joinList(
            r.cells.filter((c) => c.share !== null).map((c) => c.label),
            { labels: ctx.labels } as Ctx,
          ),
        }),
      ),
      { labels: ctx.labels } as Ctx,
    ),
  });
  return { rows, table, summary, columns: CANCERS.map((c) => cancerName(t, c)) };
}
