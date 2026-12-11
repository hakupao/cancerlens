'use client';

/**
 * The endpoints page's curves (rwOS and rwTTNT, the cumulative incidence of the next line against
 * death before it) and what a split does to the group in words, as components of their own, for
 * the endpoints page and the dashboard's cohort tiles (`CohortTile.tsx`, Step 44b), with the
 * page's computation, texts and heights.
 */
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { joinList } from '../charts/build/common';
import { EChart } from '../charts/EChart';
import { RiskTable } from '../charts/RiskTable';
import type { Ctx } from '../charts/build/types';
import { makeFormat, type Locale } from '../charts/format';
import { KM_HEIGHT } from '../charts/layout';
import { makeLabels } from '../charts/labels';
import { textWidth } from '../charts/measure';
import { readPalette } from '../charts/tokens';
import { useMode } from '../charts/useMode';
import { useNarrow } from '../charts/useNarrow';
import type { ECharts } from '../charts/runtime';
import { ScrollBox } from '../components/ScrollBox';
import { DataTile, type DataTileProps, type DataTileState } from '../views/DataTile';
import type { Reserve } from '../views/reserve';
import { KM_MIN_AT_RISK } from '../../engine/analysis/rwd-overview.ts';
import {
  SPLIT_MAX_LEVELS,
  type CauseKey,
  type RwdEndpoints,
} from '../../engine/analysis/rwd-endpoints.ts';
import {
  CIF_HEIGHT,
  cifView,
  kmEndpointView,
  levelName,
  type EndpointKind,
} from './endpointsBuild';
import { plotted } from './overviewTiles';
import { cancerName, type RwdT, type RwdView } from './overviewBuild';

export { ENDPOINTS_RESERVE } from './reserves';
import { ENDPOINTS_RESERVE } from './reserves';

/** The variables each view reads (ⓘ and the Inspector); the split field is added when chosen. */
const FIELDS = {
  rwos: ['ADTTE.PARAMCD', 'ADTTE.AVAL', 'ADTTE.CNSR'],
  rwttnt: ['ADTTE.PARAMCD', 'ADTTE.AVAL', 'ADTTE.CNSR'],
  cif: ['ADTTE.PARAMCD', 'ADTTE.AVAL', 'ADTTE.CNSR', 'ADTTE.EVNTDESC'],
};

/** The chart pieces in the language shown: the cohort's field and value names (a missing value
 * "not recorded"), the number format, the theme's palette, and the KM chart's label column as
 * wide as the widest name of the levels drawn. */
export function useEndpointsKit(t: RwdT, names: string[]) {
  const tr = useTranslations('rwd');
  const locale = useLocale() as Locale;
  const tc = useTranslations('chart');
  const mode = useMode();
  const narrow = useNarrow();
  const labels = useMemo(() => {
    const values = tr.raw('values') as Record<string, Record<string, string>>;
    const missing = t('explore.notRecorded');
    return makeLabels(
      {
        fields: tr.raw('fields'),
        values: Object.fromEntries(
          Object.entries(values).map(([k, v]) => [k, { ...v, _missing: missing }]),
        ),
      },
      (k, v) => tc(k, v),
      makeFormat(locale, tc('nr')),
    );
  }, [tr, t, tc, locale]);
  const palette = useMemo(() => (mode ? readPalette() : null), [mode]);
  const key = names.join('\u0000');
  const labelWidth = useMemo(() => {
    if (!palette) return 104;
    const widest = Math.max(
      0,
      ...key.split('\u0000').map((n) => textWidth(n, 14, 400, palette.font)),
    );
    return Math.max(104, Math.ceil(widest + 22 + 8 + 20));
  }, [palette, key]);
  const ctx = useMemo<Ctx | null>(
    () => (palette && mode ? { palette, labels, mode, width: 0, labelWidth, narrow } : null),
    [palette, labels, mode, labelWidth, narrow],
  );
  return { ctx, labels };
}

/** What a split does to the group, in sentences: not split (said from the first paint, without
 * waiting for the data), a marker's cancer, one level, too many levels, the levels and their
 * sizes. The page's split control and the dashboard's tiles say the same. */
export function splitLines(
  t: RwdT,
  by: string | null,
  model: RwdEndpoints | null,
  fieldName: (id: string) => string,
  ctx: Ctx | null,
): string[] {
  const lines: string[] = [];
  // not split: said from the first paint (it does not wait for the data, so nothing moves)
  if (!by) lines.push(t('endpoints.split.notSplit'));
  if (model && by) {
    const f = fieldName(by);
    if (model.scope) {
      lines.push(
        t('endpoints.split.scope', {
          field: f,
          cancer: cancerName(t, model.scope),
          n: ctx?.labels.fmt.int(model.n) ?? String(model.n),
        }),
      );
      if (model.outOfScope > 0)
        lines.push(
          t('endpoints.split.scopeOut', {
            out: ctx?.labels.fmt.int(model.outOfScope) ?? String(model.outOfScope),
          }),
        );
    }
    if (model.split.status === 'one-level') lines.push(t('endpoints.split.oneLevel', { field: f }));
    if (model.split.status === 'too-many')
      lines.push(
        t('endpoints.split.tooManyNow', {
          field: f,
          n: model.split.levels.length,
          max: SPLIT_MAX_LEVELS,
        }),
      );
    if (model.split.status === 'ok' && ctx)
      lines.push(
        t('endpoints.split.applied', {
          field: f,
          list: joinList(
            model.split.levels.map(
              (l) => `${levelName(by, l.key, ctx)} (${ctx.labels.fmt.int(l.n)})`,
            ),
            ctx,
          ),
        }),
      );
  }
  return lines;
}

/** The curves' names (the KM chart's label column is as wide as the widest). */
export function useLevelNames(model: RwdEndpoints | null, base: Ctx | null): string[] {
  return useMemo(
    () =>
      model && base
        ? model.rwos.curves.map((c) => levelName(model.rwos.by, c.missing ? null : c.key, base))
        : [],
    [model, base],
  );
}

type Common = Omit<
  DataTileProps,
  'id' | 'title' | 'caption' | 'method' | 'fields' | 'rows' | 'body' | 'view' | 'reserve'
>;

/** A view's state: the data failed or the group was refused, loading, no patient, or drawn. */
function stateOf(
  t: RwdT,
  model: RwdEndpoints | null,
  v: RwdView | null,
  failed: boolean,
): DataTileState {
  const emptyText =
    model?.scope && model.n === 0
      ? t('endpoints.emptyScope', { cancer: cancerName(t, model.scope) })
      : t('endpoints.empty');
  return failed
    ? { state: 'error' }
    : !v || !model
      ? { state: 'loading' }
      : model.n === 0
        ? { state: 'empty', text: emptyText, table: null }
        : { state: 'ready', table: v.table, summary: v.summary, legend: v.legend };
}

/** The split field a view names (ⓘ and the Inspector): when the curves are split by it. */
const splitOf = (model: RwdEndpoints | null) =>
  model?.split.status === 'ok' || model?.split.status === 'one-level' ? model.rwos.by : null;

/** rwOS or rwTTNT: the KM chart and its numbers at risk (as the overview's). On the page, or as a
 * dashboard tile (`board`: its id, its reserved height in the one column of a narrow page, none
 * in a grid cell, and the chart's height there). */
export function KmTile({
  kind,
  t,
  ctx,
  model,
  failed,
  common,
  board,
}: {
  kind: EndpointKind;
  t: RwdT;
  ctx: Ctx | null;
  model: RwdEndpoints | null;
  failed: boolean;
  common: Common;
  board?: { id: string; reserve?: Reserve; height: number; under?: ReactNode };
}) {
  const view = useMemo(
    () => (model && ctx ? kmEndpointView(model, kind, t, ctx) : null),
    [model, ctx, kind, t],
  );
  const state = stateOf(t, model, view, failed);
  const split = splitOf(model);
  const fields = split ? [...FIELDS[kind], split] : FIELDS[kind];
  const [chart, setChart] = useState<ECharts | null>(null);
  const [gen, setGen] = useState(0);
  const narrow = !!ctx?.narrow;
  const minWidth = narrow ? 300 : ctx ? Math.max(480, ctx.labelWidth * 2 + 300) : 480;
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
  const id = board?.id ?? `rwde-${kind}`;
  const km = model?.[kind];
  return (
    <DataTile
      {...common}
      id={id}
      title={t(`endpoints.${kind}.title`)}
      caption={t(`endpoints.${kind}.caption`)}
      method={t(`endpoints.${kind}.method`, { min: KM_MIN_AT_RISK })}
      fields={fields}
      rows={km ? km.curves.reduce((s, c) => s + c.n, 0) : 0}
      reserve={board ? board.reserve : ENDPOINTS_RESERVE.km}
      bodyTop={board?.under}
      view={state}
      body={
        view?.option && ctx && km ? (
          <ScrollBox className="cl-tile__scroll" labelledBy={`${id}-title`}>
            <div style={{ minWidth }} ref={box}>
              {/* the chart's room from the first frame (the option waits for the width) */}
              <div className="cl-tile__plot" style={{ minHeight: board?.height ?? KM_HEIGHT }}>
                {option ? (
                  <EChart
                    option={option}
                    mode={ctx.mode}
                    palette={ctx.palette}
                    height={board?.height ?? KM_HEIGHT}
                    label={view.summary}
                    onDrawn={(c) => {
                      setChart(c);
                      setGen((g) => g + 1);
                    }}
                  />
                ) : null}
              </div>
              <RiskTable result={km} ctx={ctx} chart={chart} gen={gen} />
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

/** The cumulative incidence of the next line against death before it; split into levels, the
 * event chosen with a switch (`setCause`; none on the dashboard, which keeps the event). */
export function CifTile({
  t,
  ctx,
  model,
  failed,
  cause,
  setCause,
  common,
  board,
}: {
  t: RwdT;
  ctx: Ctx | null;
  model: RwdEndpoints | null;
  failed: boolean;
  cause: CauseKey;
  setCause?: (c: CauseKey) => void;
  common: Common;
  board?: { id: string; reserve?: Reserve; height: number; under?: ReactNode };
}) {
  const view = useMemo(
    () => (model && ctx ? cifView(model, cause, t, ctx) : null),
    [model, ctx, cause, t],
  );
  const split = splitOf(model);
  const fieldName = (f: string) => ctx?.labels.field(f, undefined, 'text') ?? f;
  const shown = split && model?.split.status === 'ok';
  const id = board?.id ?? 'rwde-cif';
  return (
    <DataTile
      {...common}
      id={id}
      title={t('endpoints.cif.title')}
      caption={
        shown
          ? t('endpoints.cif.captionSplit', { field: fieldName(split) })
          : t('endpoints.cif.caption')
      }
      method={t('endpoints.cif.method', { min: KM_MIN_AT_RISK })}
      fields={split ? [...FIELDS.cif, split] : FIELDS.cif}
      rows={model?.cif.n ?? 0}
      reserve={board ? board.reserve : ENDPOINTS_RESERVE.cif}
      bodyTop={board?.under}
      controls={
        shown && setCause ? (
          <div
            className="cl-seg"
            role="group"
            aria-label={t('endpoints.cif.cause')}
            data-testid="rwde-cif-cause"
          >
            {(['nextLine', 'death'] as const).map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={c === cause}
                onClick={() => setCause(c)}
                data-cause={c}
              >
                {t(`endpoints.cif.causes.${c}`)}
              </button>
            ))}
          </div>
        ) : null
      }
      view={stateOf(t, model, view, failed)}
      body={
        view?.option && ctx
          ? plotted(
              !!board,
              <EChart
                option={view.option}
                mode={ctx.mode}
                palette={ctx.palette}
                height={board?.height ?? CIF_HEIGHT}
                label={view.summary}
              />,
              <ul className="cl-tile__notes" data-testid="tile-notes">
                {view.notes?.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
                <li>{t('endpoints.cif.versusKm')}</li>
                <li data-testid="rwde-gray">
                  {view.gray ?? t('endpoints.cif.grayNone')}
                  {view.confound ? <span data-testid="rwde-confound"> {view.confound}</span> : null}
                </li>
              </ul>,
            )
          : null
      }
    />
  );
}
