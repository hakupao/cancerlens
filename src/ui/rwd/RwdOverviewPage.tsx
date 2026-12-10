'use client';

/**
 * The real-world cohort's overview (`/{lang}/rwd/`, Step 44a; design §5.1): a note that the data
 * is observational and synthetic, the cohort in five figures, then rwOS by cancer with its
 * medians, the patients by cancer and by year of advanced diagnosis, and how complete the
 * records are (variables × cancers). Every number is computed in the browser from the cohort's
 * analysis datasets (`overview.ts`), for the cohort's own current group (`data/rwd-group.ts`).
 *
 * Mounting it starts the cohort worker (once per page load, `data/rwd-start.ts`), which also
 * gives the footer the cohort's fingerprints (F1). Every tile keeps its height from the first
 * paint (reserved heights measured on the drawn views), so nothing moves when the data arrives.
 */
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DataTable } from '../charts/DataTable';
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
import { IconButton } from '../components/IconButton';
import { InfoIcon } from '../components/icons';
import { Panel } from '../components/Panel';
import { Tooltip } from '../components/Tooltip';
import { ScrollBox } from '../components/ScrollBox';
import { Pending } from '../components/Skeleton';
import { termEntries } from '../components/Term';
import { startRwdGroup } from '../data/rwd-group';
import type { RwdHashes } from '../data/rwd-protocol';
import { useRwdSelection } from '../data/rwd-select';
import { startRwd } from '../data/rwd-start';
import { useRwd } from '../data/rwd-state';
import { PageHead } from '../pages/PageHead';
import { DataTile, type DataTileState } from '../views/DataTile';
import type { Reserve } from '../views/reserve';
import {
  CANCERS,
  COMPLETENESS_FIELDS,
  KM_MIN_AT_RISK,
  overview,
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
  kpis,
  survivalTable,
  type RwdT,
  type RwdView,
} from './overviewBuild';
import { KM_HEIGHT } from '../charts/layout';
import { GroupLine } from './GroupLine';

/** Reserved heights of the tiles' main parts, loading and drawn (measured on the drawn views in
 * the three languages at the bounds of each width, Step 44a). */
export const RWD_RESERVE = {
  km: { wide: 588, mid: 588, tablet: 588, narrow: 743 },
  composition: {
    wide: COMPOSITION_HEIGHT + 12,
    mid: COMPOSITION_HEIGHT + 12,
    narrow: COMPOSITION_HEIGHT + 12,
  },
  enrolment: {
    wide: ENROLMENT_HEIGHT + 12,
    mid: ENROLMENT_HEIGHT + 12,
    narrow: ENROLMENT_HEIGHT + 12,
  },
  completeness: { wide: 438, mid: 438, tablet: 438, stack: 485, narrow: 511 },
} satisfies Record<string, Reserve>;

/** The variables each view reads (ⓘ and the Inspector). */
const FIELDS = {
  composition: ['ADSL.CANCTYPE'],
  enrolment: ['ADSL.INDEXYR', 'ADSL.CANCTYPE'],
  km: ['ADTTE.PARAMCD', 'ADTTE.AVAL', 'ADTTE.CNSR', 'ADTTE.CANCTYPE'],
  completeness: ['ADSL.CANCTYPE', ...new Set(Object.values(COMPLETENESS_FIELDS))],
};

/** The chart pieces in the language shown: the cancers' names as the values of CANCTYPE (the KM
 * builder names its curves by them), the number format, the theme's palette. */
function useKit(t: RwdT) {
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

export function RwdOverviewPage({ expected }: { expected: RwdHashes }) {
  const tr = useTranslations('rwd');
  const t = tr as unknown as RwdT;
  useEffect(() => {
    startRwdGroup();
    startRwd(expected);
  }, [expected]);
  const status = useRwd((s) => s.status);
  const anl = useRwd((s) => s.anl);
  // the cohort's current group (built on the cohort's search page); the Inspector shows it
  const selection = useRwdSelection();
  const group = selection?.group;
  const model = useMemo(
    () => (anl && selection && !selection.failed ? overview(anl, selection.subjects) : null),
    [anl, selection],
  );
  const { ctx, labels } = useKit(t);
  const terms = useMemo(() => termEntries({ term: tr.raw('term') }), [tr]);
  // the data failed, or the engine refused the current group (`rwd-select.ts`)
  const failed = status === 'error' || !!selection?.failed;
  const population = selection
    ? selection.all
      ? t('population', { n: selection.base })
      : t('populationGroup', { n: selection.count, all: selection.base })
    : null;
  const views = useMemo(
    () =>
      model && ctx
        ? {
            composition: compositionView(model, t, ctx),
            enrolment: enrolmentView(model, t, ctx),
            km: kmView(model, t, ctx),
          }
        : null,
    [model, ctx, t],
  );
  const composition = views?.composition ?? null;
  const enrolment = views?.enrolment ?? null;
  const km = views?.km ?? null;
  const heat = useMemo(
    () => (model ? completenessView(model, t, { labels }) : null),
    [model, t, labels],
  );

  const state = (v: RwdView | null): DataTileState =>
    failed
      ? { state: 'error' }
      : v
        ? { state: 'ready', table: v.table, summary: v.summary, legend: v.legend }
        : { state: 'loading' };
  const common = {
    page: 'rwd' as const,
    level: 2 as const,
    population,
    group,
    terms,
    switchInHead: false,
  };

  return (
    <>
      <PageHead pageKey="rwd" />
      <div className="cl-rwd">
        <Banner t={t} />
        <GroupLine selection={selection} link />
        <Kpis t={t} model={model} labels={labels} failed={failed} />
        <div className="cl-rwd__pair cl-rwd__pair--km">
          <KmTile t={t} view={km} state={state(km)} ctx={ctx} model={model} common={common} />
          <SurvivalPanel t={t} model={model} labels={labels} failed={failed} />
        </div>
        <div className="cl-rwd__pair">
          <DataTile
            {...common}
            id="rwd-composition"
            title={t('composition.title')}
            caption={t('composition.caption')}
            method={t('composition.method')}
            fields={FIELDS.composition}
            rows={model?.rows.adsl ?? 0}
            reserve={RWD_RESERVE.composition}
            view={state(composition)}
            body={
              composition?.option && ctx ? (
                <EChart
                  option={composition.option}
                  mode={ctx.mode}
                  palette={ctx.palette}
                  height={COMPOSITION_HEIGHT}
                  label={composition.summary}
                />
              ) : null
            }
          />
          <DataTile
            {...common}
            id="rwd-enrolment"
            title={t('enrolment.title')}
            caption={t('enrolment.caption')}
            method={t('enrolment.method')}
            fields={FIELDS.enrolment}
            rows={model?.rows.adsl ?? 0}
            reserve={RWD_RESERVE.enrolment}
            view={state(enrolment)}
            body={
              enrolment?.option && ctx ? (
                <EChart
                  option={enrolment.option}
                  mode={ctx.mode}
                  palette={ctx.palette}
                  height={ENROLMENT_HEIGHT}
                  label={enrolment.summary}
                />
              ) : null
            }
          />
        </div>
        <DataTile
          {...common}
          id="rwd-completeness"
          title={t('completeness.title')}
          caption={t('completeness.caption')}
          method={t('completeness.method')}
          fields={FIELDS.completeness}
          rows={model?.rows.adsl ?? 0}
          reserve={RWD_RESERVE.completeness}
          view={
            failed
              ? { state: 'error' }
              : heat
                ? { state: 'ready', table: heat.table, summary: heat.summary, legend: [] }
                : { state: 'loading' }
          }
          body={heat ? <Heat t={t} heat={heat} /> : null}
        />
      </div>
    </>
  );
}

/** The note at the top: observational, synthetic. */
function Banner({ t }: { t: RwdT }) {
  return (
    <aside className="cl-rwd-banner" aria-labelledby="rwd-banner-title" data-testid="rwd-banner">
      <span className="cl-rwd-banner__hatch" aria-hidden="true" />
      <div>
        <h2 className="cl-rwd-banner__title" id="rwd-banner-title">
          {t('banner.title')}
        </h2>
        <p className="cl-rwd-banner__text">{t('banner.text')}</p>
      </div>
    </aside>
  );
}

/** A share's room while the data is generated: the note's own text with a share of the same
 * width, not shown (so the note wraps as it will and nothing moves when the share arrives). */
const GHOST_PCT = '00.0%';
const ghost = (text: string) => (
  <span className="cl-rwd-kpi__ghost" aria-hidden="true">
    {text}
  </span>
);

/** The cohort in five figures. */
function Kpis({
  t,
  model,
  labels,
  failed,
}: {
  t: RwdT;
  model: RwdOverview | null;
  labels: Ctx['labels'];
  failed: boolean;
}) {
  const k = model ? kpis(model, t, { labels }) : null;
  const card = (
    id: string,
    label: string,
    value: string | undefined,
    note: ReactNode,
    method?: { how: string; text: string },
  ) => (
    <div className="cl-rwd-kpi" data-testid={`rwd-kpi-${id}`}>
      <dt className="cl-rwd-kpi__label">
        {label}
        {method ? (
          <>
            <Tooltip label={method.text}>
              <IconButton
                label={method.how}
                className="cl-icon-btn cl-rwd-kpi__how"
                aria-describedby={`rwd-kpi-${id}-how`}
                data-testid="rwd-kpi-method"
              >
                <InfoIcon />
              </IconButton>
            </Tooltip>
            <span className="cl-sr-only" id={`rwd-kpi-${id}-how`}>
              {method.text}
            </span>
          </>
        ) : null}
      </dt>
      <dd className="cl-rwd-kpi__value" data-testid="rwd-kpi-value">
        {value ?? <Pending width="5ch" failed={failed} />}
      </dd>
      <dd className="cl-rwd-kpi__note">{note}</dd>
    </div>
  );
  return (
    <section className="cl-rwd-kpis" aria-label={t('kpi.label')}>
      <dl className="cl-rwd-kpis__list">
        {card('patients', t('kpi.patients'), k?.patients, t('kpi.patientsNote'))}
        {card('cancers', t('kpi.cancers'), k?.cancers, t('kpi.cancersNote'))}
        {card('followup', t('kpi.followUp'), k?.followUp, t('kpi.followUpNote'), {
          how: t('kpi.followUpHow'),
          text: t('kpi.followUpMethod'),
        })}
        {card(
          'deaths',
          t('kpi.deaths'),
          k?.deaths,
          k
            ? t('kpi.deathsNote', { pct: k.deathsShare })
            : ghost(t('kpi.deathsNote', { pct: GHOST_PCT })),
        )}
        {card(
          'twolines',
          t('kpi.twoLines'),
          k?.twoLines,
          k
            ? t('kpi.twoLinesNote', { pct: k.twoLinesShare })
            : ghost(t('kpi.twoLinesNote', { pct: GHOST_PCT })),
        )}
      </dl>
    </section>
  );
}

/** rwOS by cancer: the KM chart and its numbers at risk. */
function KmTile({
  t,
  view,
  state,
  ctx,
  model,
  common,
}: {
  t: RwdT;
  view: RwdView | null;
  state: DataTileState;
  ctx: Ctx | null;
  model: RwdOverview | null;
  common: Omit<
    Parameters<typeof DataTile>[0],
    'id' | 'title' | 'caption' | 'method' | 'fields' | 'rows' | 'body' | 'view'
  >;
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
      id="rwd-km"
      title={t('km.title')}
      caption={t('km.caption')}
      method={t('km.method', { min: KM_MIN_AT_RISK })}
      fields={FIELDS.km}
      rows={model?.rows.rwos ?? 0}
      reserve={RWD_RESERVE.km}
      view={state}
      body={
        view?.option && ctx && model ? (
          <ScrollBox className="cl-tile__scroll" labelledBy="rwd-km-title">
            <div style={{ minWidth }} ref={box}>
              <div className="cl-tile__plot">
                {option ? (
                  <EChart
                    option={option}
                    mode={ctx.mode}
                    palette={ctx.palette}
                    height={KM_HEIGHT}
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

/** The medians of rwOS, one row per cancer: a table from the first paint (skeletons in its
 * cells), so it keeps its height. */
function SurvivalPanel({
  t,
  model,
  labels,
  failed,
}: {
  t: RwdT;
  model: RwdOverview | null;
  labels: Ctx['labels'];
  failed: boolean;
}) {
  const table = model
    ? survivalTable(model, t, { labels })
    : {
        columns: [
          { label: t('survival.cancer'), numeric: false },
          { label: t('survival.patients'), numeric: true },
          { label: t('survival.deaths'), numeric: true },
          { label: t('survival.median'), numeric: true },
          { label: t('survival.interval'), numeric: true },
        ],
        rows: CANCERS.map((c) => ({ head: cancerName(t, c), cells: [] })),
      };
  return (
    <div className="cl-rwd-survival" data-testid="rwd-survival">
      <Panel id="rwd-survival" title={t('survival.title')} caption={t('survival.caption')}>
        {model ? (
          <DataTable table={table} caption={t('survival.title')} testId="rwd-survival-table" />
        ) : (
          <div className="cl-table-wrap cl-tile__table">
            <table className="cl-table">
              <thead>
                <tr>
                  {table.columns.map((c, i) => (
                    <th key={i} scope="col" className={c.numeric ? 'cl-num-cell' : undefined}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r) => (
                  <tr key={r.head}>
                    <th scope="row">{r.head}</th>
                    {table.columns.slice(1).map((_, j) => (
                      <td key={j} className="cl-num-cell">
                        <Pending width="4ch" failed={failed} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

/** The completeness matrix: variables × cancers, each cell its share recorded as text over a
 * shade of five steps; a cell that does not apply is hatched. */
function Heat({ t, heat }: { t: RwdT; heat: ReturnType<typeof completenessView> }) {
  return (
    <>
      <ScrollBox className="cl-table-wrap cl-rwd-heat__wrap" labelledBy="rwd-completeness-title">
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
