'use client';

/**
 * The search page's views of the current group (age, stage, ECOG, markers, testing by year, the
 * treatment-line flow of one cancer) as components of their own, for the search page and the
 * dashboard's cohort tiles (`CohortTile.tsx`, Step 44b), with the page's computation, texts and
 * heights.
 */
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Ctx } from '../charts/build/types';
import { EChart } from '../charts/EChart';
import { makeFormat, type Locale } from '../charts/format';
import { makeLabels } from '../charts/labels';
import { textWidth } from '../charts/measure';
import { readPalette } from '../charts/tokens';
import { useMode } from '../charts/useMode';
import { useNarrow } from '../charts/useNarrow';
import { ScrollBox } from '../components/ScrollBox';
import {
  FLOW_LINES,
  MARKERS,
  lineFlow,
  RECORDS_END_DAYS,
  type RwdExplore,
  type RwdFlow,
} from '../../engine/analysis/rwd-explore.ts';
import { CANCERS, INDEX_YEARS, type Cancer } from '../../engine/analysis/rwd-overview.ts';
import { RWD_SPEC } from '../../pipeline/rwd/design.ts';
import { type RwdSelection } from '../data/rwd-select';
import { useRwd } from '../data/rwd-state';
import { AddCohortView } from '../builder/AddToDashboard';
import type { CohortView } from '../builder/dashboard';
import { DataTile, type DataTileProps, type DataTileState } from '../views/DataTile';
import type { Reserve } from '../views/reserve';
import { TIMELINE_DRAWN_H } from './CohortTimeline';
import {
  AGE_HEIGHT,
  ageView,
  FLOW_HEIGHT,
  flowLabels,
  flowView,
  MARKER_HEIGHT,
  markerName,
  markerView,
  RATE_HEIGHT,
  rateView,
  STACK_HEIGHT,
  stackView,
} from './exploreBuild';
import { useRwdNames } from './fields';
import { plotted } from './overviewTiles';
import { EXPLORE_VIEWS_RESERVE } from './reserves';
import { cancerName, type RwdT, type RwdView } from './overviewBuild';

/** Reserved heights of the tiles' main parts (loading and drawn). */
export const EXPLORE_RESERVE = {
  ...EXPLORE_VIEWS_RESERVE,
  timeline: {
    wide: TIMELINE_DRAWN_H + 40,
    mid: TIMELINE_DRAWN_H + 40,
    narrow: TIMELINE_DRAWN_H + 120,
  },
} satisfies Record<string, Reserve>;

/** The variables each view reads (ⓘ and the Inspector). */
export const FIELDS = {
  age: ['ADSL.AGE', 'ADSL.CANCTYPE'],
  stage: ['ADSL.STAGEGR', 'ADSL.CANCTYPE'],
  ecog: ['ADSL.ECOG', 'ADSL.CANCTYPE'],
  markers: ['ADSL.CANCTYPE', ...MARKERS.map((m) => `ADSL.${m.variable}`)],
  rate: ['ADSL.INDEXYR', 'ADSL.CANCTYPE', 'ADSL.EGFR', 'ADSL.PDL1', 'ADSL.RECEPTOR', 'ADSL.HRR'],
  flow: ['ADLOT.LOT', 'ADLOT.REGCLASS', 'ADSL.DTHFL', 'ADSL.LSTRECDT', 'ADSL.DCUTDT'],
  timeline: [
    'ADSL.INDEXDT',
    'ADSL.DTHDT',
    'ADSL.LSTRECDT',
    'ADLOT.LOT',
    'ADLOT.LOTSDT',
    'ADLOT.LOTEDT',
    'ADLOT.REGCLASS',
    'visit_occurrence.visit_start_date',
  ],
};

/** Every regimen class of a cancer, in the specification's order. */
const CLASSES: Record<Cancer, string[]> = Object.fromEntries(
  CANCERS.map((c) => [c, RWD_SPEC.cancers[c].regimens.map((r) => r.class)]),
) as Record<Cancer, string[]>;

export function useExploreKit(t: RwdT) {
  const locale = useLocale() as Locale;
  const tc = useTranslations('chart');
  const mode = useMode();
  const narrow = useNarrow();
  const [stack, setStack] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const on = () => setStack(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const palette = useMemo(() => (mode ? readPalette() : null), [mode]);
  const labelWidth = useMemo(() => {
    if (!palette) return 96;
    const widest = Math.max(
      ...CANCERS.map((c) => textWidth(cancerName(t, c), 13, 400, palette.font)),
    );
    return Math.max(96, Math.ceil(widest + 20));
  }, [palette, t]);
  const markerWidth = useMemo(() => {
    if (!palette) return 150;
    const widest = Math.max(
      ...MARKERS.map((m) => textWidth(markerName(t, m.key, m.cancer), 13, 400, palette.font)),
    );
    return Math.max(150, Math.ceil(widest + 20));
  }, [palette, t]);
  const make = useCallback(
    (messages: Record<string, unknown>) =>
      makeLabels(messages, (k, v) => tc(k, v), makeFormat(locale, tc('nr'))),
    [tc, locale],
  );
  const labels = useMemo(() => make({}), [make]);
  const ctx = useMemo<Ctx | null>(
    () => (palette && mode ? { palette, labels, mode, width: 0, labelWidth, narrow, stack } : null),
    [palette, labels, mode, labelWidth, narrow, stack],
  );
  return { ctx, labels, make, markerWidth };
}

export type DistName = 'age' | 'stage' | 'ecog' | 'markers' | 'rate';
/** The dashboard's view of each distribution (`builder/dashboard.ts`). */
export const DIST_VIEW = {
  age: 'rwAge',
  stage: 'rwStage',
  ecog: 'rwEcog',
  markers: 'rwMarkers',
  rate: 'rwTesting',
} as const satisfies Record<DistName, CohortView>;
const DIST_HEIGHT: Record<DistName, number> = {
  age: AGE_HEIGHT,
  stage: STACK_HEIGHT,
  ecog: STACK_HEIGHT,
  markers: MARKER_HEIGHT,
  rate: RATE_HEIGHT,
};
const DIST_RESERVE: Record<DistName, Reserve> = {
  age: EXPLORE_RESERVE.age,
  stage: EXPLORE_RESERVE.stack,
  ecog: EXPLORE_RESERVE.stack,
  markers: EXPLORE_RESERVE.markers,
  rate: EXPLORE_RESERVE.rate,
};

/**
 * One of the distributions of the current group: on the page, or as a dashboard tile (`board`:
 * its id, its reserved height in the one column of a narrow page, none in a grid cell, and the
 * chart's height there).
 */
export function DistTile({
  name,
  t,
  model,
  kit,
  names,
  failed,
  common,
  board,
}: {
  name: DistName;
  t: RwdT;
  model: RwdExplore | null;
  kit: ReturnType<typeof useExploreKit>;
  names: ReturnType<typeof useRwdNames>;
  failed: boolean;
  common: Common;
  board?: { id: string; reserve?: Reserve; height: number };
}) {
  const { ctx, markerWidth } = kit;
  const v = useMemo<RwdView | null>(() => {
    if (!model || !ctx) return null;
    switch (name) {
      case 'age':
        return ageView(model, t, ctx);
      case 'stage':
      case 'ecog':
        return stackView(name, model[name], t, names, ctx);
      case 'markers':
        return markerView(model, t, names, { ...ctx, labelWidth: markerWidth });
      case 'rate':
        return rateView(model, t, ctx, INDEX_YEARS);
    }
  }, [name, model, ctx, t, names, markerWidth]);
  const state: DataTileState = failed
    ? { state: 'error' }
    : !v || !model
      ? { state: 'loading' }
      : model.n === 0
        ? { state: 'empty', text: t('explore.empty'), table: null }
        : { state: 'ready', table: v.table, summary: v.summary, legend: v.legend };
  const id = board?.id ?? `rwdx-${name}`;
  return (
    <DataTile
      {...common}
      id={id}
      title={t(`explore.${name}.title`)}
      caption={t(`explore.${name}.caption`)}
      method={t(`explore.${name}.method`)}
      fields={FIELDS[name]}
      rows={model?.n ?? 0}
      reserve={board ? board.reserve : DIST_RESERVE[name]}
      view={state}
      body={
        v?.option && ctx
          ? plotted(
              !!board,
              <EChart
                option={v.option}
                mode={ctx.mode}
                palette={ctx.palette}
                height={board?.height ?? DIST_HEIGHT[name]}
                label={v.summary}
              />,
              v.notes?.length ? (
                <ul className="cl-tile__notes" data-testid="tile-notes">
                  {v.notes.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              ) : null,
            )
          : null
      }
    />
  );
}

export type Common = Omit<
  DataTileProps,
  'id' | 'title' | 'caption' | 'method' | 'fields' | 'rows' | 'body' | 'view' | 'reserve'
>;

/** The treatment-line flow of one cancer, chosen with a switch (each cancer has its own regimen
 * classes: one flow of all four would mix them). As a dashboard tile (`board`), the cancer it was
 * added with, without the switch. */
export function FlowTile({
  t,
  selection,
  ctx,
  make,
  common,
  failed,
  board,
}: {
  t: RwdT;
  selection: RwdSelection | null;
  ctx: Ctx | null;
  make: (m: Record<string, unknown>) => Ctx['labels'];
  common: Common;
  failed: boolean;
  board?: { id: string; reserve?: Reserve; cancer: Cancer };
}) {
  const anl = useRwd((s) => s.anl);
  // the cancer shown: the reader's choice for this group, else the group's largest cancer (in
  // CANCERS order on a tie), so a group of one cancer opens on it
  const largest = useMemo<Cancer>(() => {
    if (!anl || !selection) return 'NSCLC';
    const n = new Map<string, number>();
    for (const r of anl.datasets.ADSL)
      if (!selection.subjects || selection.subjects.has(String(r['USUBJID'])))
        n.set(String(r['CANCTYPE']), (n.get(String(r['CANCTYPE'])) ?? 0) + 1);
    return CANCERS.reduce((a, c) => ((n.get(c) ?? 0) > (n.get(a) ?? 0) ? c : a), CANCERS[0]);
  }, [anl, selection]);
  const [picked, setPicked] = useState<{ selection: RwdSelection | null; cancer: Cancer } | null>(
    null,
  );
  const cancer = board
    ? board.cancer
    : picked && picked.selection === selection
      ? picked.cancer
      : largest;
  const setCancer = (c: Cancer) => setPicked({ selection, cancer: c });
  const id = board?.id ?? 'rwdx-flow';
  const flow = useMemo(
    () => (anl && selection ? lineFlow(anl, selection.subjects, cancer, CLASSES[cancer]) : null),
    [anl, selection, cancer],
  );
  const labels = useMemo(() => make(flowLabels(t, CLASSES[cancer])), [make, t, cancer]);
  const view = useMemo(
    () => (flow && ctx ? flowView(flow, t, { ...ctx, labels }) : null),
    [flow, ctx, t, labels],
  );
  const state: DataTileState = failed
    ? { state: 'error' }
    : !view || !flow
      ? { state: 'loading' }
      : flow.group.count === 0
        ? {
            state: 'empty',
            text: t('explore.flow.none', { cancer: cancerName(t, cancer) }),
            table: null,
          }
        : { state: 'ready', table: view.table, summary: view.summary, legend: [] };
  return (
    <DataTile
      {...common}
      id={id}
      title={
        board
          ? t('explore.flow.titleOf', { cancer: cancerName(t, cancer) })
          : t('explore.flow.title')
      }
      caption={t('explore.flow.caption')}
      method={t('explore.flow.method', { lines: FLOW_LINES, days: RECORDS_END_DAYS })}
      fields={FIELDS.flow}
      rows={flow?.group.count ?? 0}
      reserve={board ? board.reserve : EXPLORE_RESERVE.flow}
      actions={
        board ? (
          common.actions
        ) : (
          <AddCohortView spec={{ dataset: 'rwd', view: 'rwFlow', params: { cancer } }} />
        )
      }
      controls={
        board ? undefined : (
          <div
            className="cl-seg"
            role="group"
            aria-label={t('explore.flow.choose')}
            data-testid="rwdx-flow-cancer"
          >
            {CANCERS.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={c === cancer}
                onClick={() => setCancer(c)}
                data-cancer={c}
              >
                {cancerName(t, c)}
              </button>
            ))}
          </div>
        )
      }
      view={state}
      body={
        view?.option && ctx && flow ? (
          <>
            <FlowChart flow={flow} t={t} ctx={{ ...ctx, labels }} id={id} />
            <ul className="cl-tile__notes" data-testid="tile-notes">
              {view.notes?.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
              <li>{t('explore.flow.ends', { days: RECORDS_END_DAYS })}</li>
            </ul>
          </>
        ) : null
      }
    />
  );
}

/** The flow's smallest drawing width: below it (a phone, a narrow tablet) the chart keeps this
 * width and scrolls sideways in its tile, so it keeps its height (and the page does not move
 * when it is drawn) and its columns stay apart. */
const FLOW_MIN_WIDTH = 720;

/** The flow drawn at its box's width (the columns' headings are placed by it). */
function FlowChart({ flow, t, ctx, id }: { flow: RwdFlow; t: RwdT; ctx: Ctx; id: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const node = box.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e!.contentRect.width)));
    ro.observe(node);
    return () => ro.disconnect();
  }, []);
  const view = useMemo(
    () =>
      width > 0
        ? flowView(flow, t, { ...ctx, width: Math.max(width, FLOW_MIN_WIDTH), stack: false })
        : null,
    [flow, t, ctx, width],
  );
  return (
    <ScrollBox className="cl-tile__scroll" labelledBy={`${id}-title`}>
      <div style={{ minWidth: FLOW_MIN_WIDTH, height: FLOW_HEIGHT }} ref={box}>
        {view?.option ? (
          <EChart
            option={view.option}
            mode={ctx.mode}
            palette={ctx.palette}
            height={FLOW_HEIGHT}
            label={view.summary}
          />
        ) : null}
      </div>
    </ScrollBox>
  );
}
