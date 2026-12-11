'use client';

/**
 * The overview's four tiles (rwOS by cancer, patients by cancer, by year of advanced diagnosis,
 * the completeness matrix) as components of their own, for the overview page and the dashboard's
 * cohort tiles (`CohortTile.tsx`, Step 44b), with the page's computation, texts and heights.
 */
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { EChart } from '../charts/EChart';
import { RiskTable } from '../charts/RiskTable';
import type { Ctx } from '../charts/build/types';
import { makeFormat, type Locale } from '../charts/format';
import { makeLabels } from '../charts/labels';
import { textWidth } from '../charts/measure';
import { readPalette } from '../charts/tokens';
import { useMode } from '../charts/useMode';
import { useNarrow } from '../charts/useNarrow';
import type { ECharts } from '../charts/runtime';
import { ScrollBox } from '../components/ScrollBox';
import type { CohortView } from '../builder/dashboard';
import { DataTile, type DataTileProps, type DataTileState } from '../views/DataTile';
import type { Reserve } from '../views/reserve';
import {
  CANCERS,
  COMPLETENESS_FIELDS,
  KM_MIN_AT_RISK,
  type RwdOverview,
} from '../../engine/analysis/rwd-overview.ts';
import {
  cancerName,
  completenessView,
  COMPOSITION_HEIGHT,
  compositionView,
  ENROLMENT_HEIGHT,
  enrolmentView,
  kmView,
  type RwdT,
  type RwdView,
} from './overviewBuild';
import { KM_HEIGHT } from '../charts/layout';

export { RWD_RESERVE } from './reserves';
import { RWD_RESERVE } from './reserves';

/** The variables each view reads (ⓘ and the Inspector). */
const FIELDS = {
  composition: ['ADSL.CANCTYPE'],
  enrolment: ['ADSL.INDEXYR', 'ADSL.CANCTYPE'],
  km: ['ADTTE.PARAMCD', 'ADTTE.AVAL', 'ADTTE.CNSR', 'ADTTE.CANCTYPE'],
  completeness: ['ADSL.CANCTYPE', ...new Set(Object.values(COMPLETENESS_FIELDS))],
};

/** The chart pieces in the language shown: the cancers' names as the values of CANCTYPE (the KM
 * builder names its curves by them), the number format, the theme's palette. */
export function useOverviewKit(t: RwdT) {
  const locale = useLocale() as Locale;
  const tc = useTranslations('chart');
  const mode = useMode();
  const narrow = useNarrow();
  const labels = useMemo(
    () =>
      makeLabels(
        {
          fields: {},
          values: { CANCTYPE: Object.fromEntries(CANCERS.map((c) => [c, cancerName(t, c)])) },
        },
        (k, v) => tc(k, v),
        makeFormat(locale, tc('nr')),
      ),
    [t, tc, locale],
  );
  const palette = useMemo(() => (mode ? readPalette() : null), [mode]);
  // the KM chart's label column (the risk table's names): the analysis page's measure
  const labelWidth = useMemo(() => {
    if (!palette) return 104;
    const widest = Math.max(
      ...CANCERS.map((c) => textWidth(cancerName(t, c), 14, 400, palette.font)),
    );
    return Math.max(104, Math.ceil(widest + 22 + 8 + 20));
  }, [palette, t]);
  const ctx = useMemo<Ctx | null>(
    () => (palette && mode ? { palette, labels, mode, width: 0, labelWidth, narrow } : null),
    [palette, labels, mode, labelWidth, narrow],
  );
  return { ctx, labels, mode, palette };
}

/** A chart and what follows it in a tile's body; on the dashboard (`board`), the chart in a plot
 * box of its own, so the grid cell measures what follows it and gives the chart the rest. */
export const plotted = (board: boolean, chart: ReactNode, after?: ReactNode) =>
  board ? (
    <div>
      <div className="cl-tile__plot">{chart}</div>
      {after}
    </div>
  ) : (
    <>
      {chart}
      {after}
    </>
  );

export type OverviewName = 'km' | 'composition' | 'enrolment' | 'completeness';
/** The dashboard's view of each tile (`builder/dashboard.ts`). */
export const OVERVIEW_VIEW = {
  km: 'rwSurvival',
  composition: 'rwCancers',
  enrolment: 'rwYears',
  completeness: 'rwCompleteness',
} as const satisfies Record<OverviewName, CohortView>;

type Common = Omit<
  DataTileProps,
  'id' | 'title' | 'caption' | 'method' | 'fields' | 'rows' | 'body' | 'view' | 'reserve'
>;

/**
 * One of the overview's four tiles, for the overview's current group: on the page, or as a
 * dashboard tile (`board`: its id, its reserved height in the one column of a narrow page, none
 * in a grid cell, and the chart's height there).
 */
export function OverviewTile({
  name,
  t,
  model,
  ctx,
  labels,
  failed,
  common,
  board,
}: {
  name: OverviewName;
  t: RwdT;
  model: RwdOverview | null;
  ctx: Ctx | null;
  labels: Ctx['labels'];
  failed: boolean;
  common: Common;
  board?: { id: string; reserve?: Reserve; height: number };
}) {
  const view = useMemo(
    () =>
      !model || !ctx || name === 'completeness'
        ? null
        : name === 'km'
          ? kmView(model, t, ctx)
          : name === 'composition'
            ? compositionView(model, t, ctx)
            : enrolmentView(model, t, ctx),
    [name, model, ctx, t],
  );
  const heat = useMemo(
    () => (model && name === 'completeness' ? completenessView(model, t, { labels }) : null),
    [model, name, t, labels],
  );
  const state = (v: RwdView | null): DataTileState =>
    failed
      ? { state: 'error' }
      : v
        ? { state: 'ready', table: v.table, summary: v.summary, legend: v.legend }
        : { state: 'loading' };
  const id = board?.id ?? `rwd-${name}`;
  const reserve = board ? board.reserve : RWD_RESERVE[name];
  if (name === 'km')
    return (
      <KmTile
        id={id}
        t={t}
        view={view}
        state={state(view)}
        ctx={ctx}
        model={model}
        common={{ ...common, reserve }}
        height={board?.height ?? KM_HEIGHT}
      />
    );
  if (name === 'completeness')
    return (
      <DataTile
        {...common}
        id={id}
        title={t('completeness.title')}
        caption={t('completeness.caption')}
        method={t('completeness.method')}
        fields={FIELDS.completeness}
        rows={model?.rows.adsl ?? 0}
        reserve={reserve}
        view={
          failed
            ? { state: 'error' }
            : heat
              ? { state: 'ready', table: heat.table, summary: heat.summary, legend: [] }
              : { state: 'loading' }
        }
        body={heat ? <Heat t={t} heat={heat} id={id} /> : null}
      />
    );
  const height = board?.height ?? (name === 'composition' ? COMPOSITION_HEIGHT : ENROLMENT_HEIGHT);
  return (
    <DataTile
      {...common}
      id={id}
      title={t(`${name}.title`)}
      caption={t(`${name}.caption`)}
      method={t(`${name}.method`)}
      fields={FIELDS[name]}
      rows={model?.rows.adsl ?? 0}
      reserve={reserve}
      view={state(view)}
      body={
        view?.option && ctx
          ? plotted(
              !!board,
              <EChart
                option={view.option}
                mode={ctx.mode}
                palette={ctx.palette}
                height={height}
                label={view.summary}
              />,
            )
          : null
      }
    />
  );
}

/** rwOS by cancer: the KM chart and its numbers at risk. */
function KmTile({
  id,
  t,
  view,
  state,
  ctx,
  model,
  common,
  height,
}: {
  id: string;
  t: RwdT;
  view: RwdView | null;
  state: DataTileState;
  ctx: Ctx | null;
  model: RwdOverview | null;
  common: Common & { reserve?: Reserve };
  height: number;
}) {
  const [chart, setChart] = useState<ECharts | null>(null);
  const [gen, setGen] = useState(0);
  const narrow = !!ctx?.narrow;
  const minWidth = narrow ? 300 : ctx ? Math.max(560, ctx.labelWidth * 2 + 340) : 560;
  // the plot's width: a new option at each width, so the chart is drawn again and the numbers at
  // risk are placed again under their months (as ViewTile does with its width)
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const node = box.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e!.contentRect.width)));
    ro.observe(node);
    return () => ro.disconnect();
  }, [view]);
  const option = useMemo(
    () => (view?.option && width > 0 ? { ...view.option } : null),
    [view, width],
  );
  return (
    <DataTile
      {...common}
      id={id}
      title={t('km.title')}
      caption={t('km.caption')}
      method={t('km.method', { min: KM_MIN_AT_RISK })}
      fields={FIELDS.km}
      rows={model?.rows.rwos ?? 0}
      view={state}
      body={
        view?.option && ctx && model ? (
          <ScrollBox className="cl-tile__scroll" labelledBy={`${id}-title`}>
            <div style={{ minWidth }} ref={box}>
              {/* the chart's room from the first frame (the option waits for the width) */}
              <div className="cl-tile__plot" style={{ minHeight: height }}>
                {option ? (
                  <EChart
                    option={option}
                    mode={ctx.mode}
                    palette={ctx.palette}
                    height={height}
                    label={view.summary}
                    onDrawn={(c) => {
                      setChart(c);
                      setGen((g) => g + 1);
                    }}
                  />
                ) : null}
              </div>
              <RiskTable result={model.km} ctx={ctx} chart={chart} gen={gen} />
              {view.notes?.length ? (
                <ul className="cl-tile__notes" data-testid="tile-notes">
                  {view.notes.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          </ScrollBox>
        ) : null
      }
    />
  );
}

/** The completeness matrix: variables × cancers, each cell its share recorded as text over a
 * shade of five steps; a cell that does not apply is hatched. */
function Heat({ t, heat, id }: { t: RwdT; heat: ReturnType<typeof completenessView>; id: string }) {
  return (
    <>
      <ScrollBox className="cl-table-wrap cl-rwd-heat__wrap" labelledBy={`${id}-title`}>
        <table className="cl-table cl-rwd-heat" data-testid="rwd-heat">
          <caption className="cl-sr-only">{t('completeness.title')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('completeness.variable')}</th>
              {heat.columns.map((c) => (
                <th key={c} scope="col" className="cl-num-cell">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {heat.rows.map((r) => (
              <tr key={r.key} data-row={r.key}>
                <th scope="row">{r.head}</th>
                {r.cells.map((c, i) => (
                  <td
                    key={i}
                    className="cl-num-cell cl-rwd-heat__cell"
                    data-level={c.empty ? 'empty' : (c.level ?? 'na')}
                    data-share={c.share === null ? undefined : String(c.share)}
                    data-value={c.recorded === null ? undefined : String(c.recorded)}
                    title={c.label}
                  >
                    <span aria-hidden="true">{c.text}</span>
                    <span className="cl-sr-only">{c.label}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollBox>
      <div className="cl-rwd-heat__scale" aria-hidden="true">
        <span>{t('completeness.scale')}</span>
        {['0–20%', '20–40%', '40–60%', '60–80%', '80–100%'].map((s, i) => (
          <span key={s} className="cl-rwd-heat__step">
            <span className="cl-rwd-heat__swatch" data-level={i} />
            {s}
          </span>
        ))}
        <span className="cl-rwd-heat__step">
          <span className="cl-rwd-heat__swatch" data-level="na" />
          {t('completeness.notApplicable')}
        </span>
      </div>
    </>
  );
}
