'use client';

/**
 * The cohort's search page (`/{lang}/rwd/explore/`, Step 44c; design §5.1): build the cohort's
 * group with the trial's condition builder (the cohort's fields, `rwd/fields.ts`), see its size as
 * it changes and apply it to the cohort's pages (`cl-rwd-group`, `data/rwd-group.ts`); then, for
 * the current group, the distributions (age by cancer, stage, marker status, testing by year,
 * ECOG), the treatment-line flow of one cancer and one patient's time line. Every number is
 * computed in the browser from the cohort's analysis datasets (`engine/analysis/rwd-explore.ts`).
 *
 * The views count the current group, the one applied: an unapplied draft changes the counts of
 * the builder only. Every tile keeps its height from the first paint (`EXPLORE_RESERVE`).
 */
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Ctx } from '../charts/build/types';
import { EChart } from '../charts/EChart';
import { makeFormat, type Locale } from '../charts/format';
import { makeLabels } from '../charts/labels';
import { textWidth } from '../charts/measure';
import { readPalette } from '../charts/tokens';
import { useMode } from '../charts/useMode';
import { useNarrow } from '../charts/useNarrow';
import { Changed } from '../components/Changed';
import { ScrollBox } from '../components/ScrollBox';
import { termEntries } from '../components/Term';
import { RWD_FIELDS } from '../../engine/rwd-fields.ts';
import { validate, evaluate, type EvaluateResult } from '../../engine/query/index.ts';
import {
  explore,
  FLOW_LINES,
  lineFlow,
  RECORDS_END_DAYS,
  type RwdExplore,
  type RwdFlow,
} from '../../engine/analysis/rwd-explore.ts';
import { CANCERS, INDEX_YEARS, type Cancer } from '../../engine/analysis/rwd-overview.ts';
import { RWD_SPEC } from '../../pipeline/rwd/design.ts';
import { engineGroup, startRwdGroup, useRwdGroup } from '../data/rwd-group';
import type { RwdHashes } from '../data/rwd-protocol';
import { preparedOf, useRwdSelection, type RwdSelection } from '../data/rwd-select';
import { startRwd } from '../data/rwd-start';
import { useRwd } from '../data/rwd-state';
import { Builder, type BuilderHost } from '../explore/Builder';
import { indexDraft } from '../explore/draft.ts';
import { placeErrors } from '../explore/errors.ts';
import { PageHead } from '../pages/PageHead';
import { DataTile, type DataTileState } from '../views/DataTile';
import type { Reserve } from '../views/reserve';
import {
  CohortTimeline,
  cohortPatient,
  firstPatient,
  TIMELINE_DRAWN_H,
  timelineTable,
} from './CohortTimeline';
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
import {
  applyRwdDraft,
  groupOf,
  resetRwd,
  RWD_UI,
  rwdKey,
  shownRwdDraft,
  startRwdExample,
  useRwdExplore,
} from './exploreStore';
import { RWD_FIELD_SET, useRwdNames } from './fields';
import { COHORT_GAP_DAYS } from '../timeline/model';
import { GroupLine } from './GroupLine';
import { cancerName, type RwdT, type RwdView } from './overviewBuild';
import { MARKERS } from '../../engine/analysis/rwd-explore.ts';

/** Reserved heights of the tiles' main parts (loading and drawn). */
export const EXPLORE_RESERVE = {
  age: { wide: AGE_HEIGHT + 40, mid: AGE_HEIGHT + 40, narrow: AGE_HEIGHT + 64 },
  stack: { wide: STACK_HEIGHT + 40, mid: STACK_HEIGHT + 40, narrow: STACK_HEIGHT + 88 },
  markers: { wide: MARKER_HEIGHT + 72, mid: MARKER_HEIGHT + 72, narrow: MARKER_HEIGHT + 96 },
  rate: { wide: RATE_HEIGHT + 40, mid: RATE_HEIGHT + 40, narrow: RATE_HEIGHT + 88 },
  flow: { wide: FLOW_HEIGHT + 80, mid: FLOW_HEIGHT + 120, narrow: FLOW_HEIGHT + 230 },
  timeline: {
    wide: TIMELINE_DRAWN_H + 40,
    mid: TIMELINE_DRAWN_H + 40,
    narrow: TIMELINE_DRAWN_H + 120,
  },
} satisfies Record<string, Reserve>;

/** The variables each view reads (ⓘ and the Inspector). */
const FIELDS = {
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

const LIVE_DELAY_MS = 600;

function useKit(t: RwdT) {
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

export function RwdExplorePage({ expected }: { expected: RwdHashes }) {
  const tr = useTranslations('rwd');
  const t = tr as unknown as RwdT;
  useEffect(() => {
    startRwdGroup();
    startRwd(expected);
  }, [expected]);
  useEffect(() => RWD_UI.leave, []);
  const selection = useRwdSelection();
  return (
    <>
      <PageHead pageKey="rwdExplore" />
      <div className="cl-rwd cl-rwdx">
        <GroupLine selection={selection} link={false} />
        <Search t={t} />
        <Views t={t} selection={selection} />
      </div>
    </>
  );
}

// ---------- the group builder ----------

function useHost(t: RwdT): BuilderHost {
  const names = useRwdNames();
  return useMemo(
    () => ({
      fields: RWD_FIELD_SET,
      names,
      ui: RWD_UI,
      populations: null,
      example: { hint: t('explore.builder.hint'), start: startRwdExample },
      emptyAll: t('explore.builder.emptyAll'),
      sectionName: (id: string) => t(`explore.builder.sections.${id}`),
    }),
    [names, t],
  );
}

function Search({ t }: { t: RwdT }) {
  const tx = useTranslations('explore');
  const group = useRwdGroup((s) => s.group);
  const anl = useRwd((s) => s.anl);
  const status = useRwd((s) => s.status);
  const stored = useRwdExplore((s) => s.draft);
  const draft = shownRwdDraft(stored, group);
  const json = useMemo(() => groupOf(draft), [draft]);
  const errors = useMemo(() => validate(engineGroup(json), RWD_FIELDS), [json]);
  const ix = useMemo(() => indexDraft(draft), [draft]);
  const placed = useMemo(
    () => placeErrors(errors, ix, (f) => RWD_FIELD_SET.pick(f)?.kind ?? null),
    [errors, ix],
  );
  const prepared = useMemo(() => (anl ? preparedOf(anl) : null), [anl]);
  const result: EvaluateResult | null = useMemo(
    () => (prepared && errors.length === 0 ? evaluate(prepared, engineGroup(json)) : null),
    [prepared, errors, json],
  );
  const suggest = useMemo(() => {
    const ids = prepared
      ? [
          ...new Set(
            (prepared.subjectColumns.get('ADSL.USUBJID') ?? []).filter(
              (x): x is string => typeof x === 'string',
            ),
          ),
        ].sort()
      : [];
    return (field: string): readonly string[] => (field === 'ADSL.USUBJID' ? ids : []);
  }, [prepared]);
  const host = useHost(t);
  const draftKey = errors.length ? null : rwdKey(json);
  const currentKey = useMemo(() => rwdKey(group), [group]);
  const uid = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const shell = document.querySelector<HTMLElement>('.cl-shell');
    const el = box.current;
    if (!shell || !el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() =>
      el.style.setProperty('--cl-header-h', `${shell.getBoundingClientRect().height}px`),
    );
    ro.observe(shell);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="cl-explore cl-rwdx__search" ref={box}>
      <section
        className="cl-panel cl-explore__builder"
        aria-labelledby={`${uid}-b`}
        data-testid="x-builder-panel"
      >
        <header className="cl-panel__head">
          <h2 className="cl-panel__title" id={`${uid}-b`}>
            {tx('builder.title')}
          </h2>
        </header>
        <p className="cl-panel__cap">{t('explore.builder.caption')}</p>
        {/* why some variables are not offered as conditions (they would bias the survival the
            overview draws for the group) */}
        <p className="cl-xnote cl-rwdx__notoffered" data-testid="rwdx-not-offered">
          {t('explore.builder.notOffered')}
        </p>
        <Builder
          draft={draft}
          placed={placed}
          counts={result?.ok ? result.nodes : null}
          suggest={suggest}
          pending={errors.length === 0 && !result && status !== 'error'}
          host={host}
        />
      </section>
      <CountCard
        t={t}
        result={result}
        valid={errors.length === 0}
        dirty={stored !== null && draftKey !== currentKey}
        isAll={currentKey === rwdKey({ v: 1, where: { and: [] } })}
        failed={status === 'error'}
      />
    </div>
  );
}

/** The count card: the patients of the draft of all the cohort, Apply, and the other actions
 * (as the trial's explore page, without saved groups). */
function CountCard({
  t,
  result,
  valid,
  dirty,
  isAll,
  failed,
}: {
  t: RwdT;
  result: EvaluateResult | null;
  valid: boolean;
  dirty: boolean;
  isAll: boolean;
  failed: boolean;
}) {
  const tc = useTranslations('explore.count');
  const format = useFormatter();
  const uid = useId();
  const ok = result?.ok ? result : null;
  const say = !valid ? tc('liveIncomplete') : ok ? tc('live', { m: ok.count, n: ok.base }) : '';
  const [live, setLive] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setLive(say), LIVE_DELAY_MS);
    return () => clearTimeout(id);
  }, [say]);
  const [done, setDone] = useState('');
  const stateRef = useRef<HTMLParagraphElement>(null);
  const focusState = () => requestAnimationFrame(() => stateRef.current?.focus());
  const waiting = valid && !ok;
  const state = !valid ? (
    <span data-testid="x-state-incomplete">
      <span className="cl-xnarrow">{tc('stateIncomplete')}</span>
    </span>
  ) : waiting ? null : dirty ? (
    <span data-testid="x-unapplied">
      <span className="cl-xwide">{t('explore.count.unapplied')}</span>
      <span className="cl-xnarrow">{tc('stateUnapplied')}</span>
    </span>
  ) : (
    <span data-testid="x-same">
      <span className="cl-xwide">{t('explore.count.same')}</span>
      <span className="cl-xnarrow">{tc('stateSame')}</span>
    </span>
  );
  return (
    <>
      <section
        className="cl-panel cl-explore__count"
        aria-labelledby={`${uid}-t`}
        data-testid="x-count-card"
      >
        <h2 className="cl-panel__title cl-xbar__title" id={`${uid}-t`}>
          {tc('title')}
        </h2>
        {!valid ? (
          <p key="incomplete" className="cl-xcount cl-xcount--off" data-testid="x-incomplete">
            <span className="cl-xwide">{tc('incomplete')}</span>
          </p>
        ) : waiting ? (
          <p
            key="wait"
            className="cl-xcount cl-xcount--off cl-xcount--wait"
            aria-busy={!failed || undefined}
          >
            <span data-testid="x-count-loading">{failed ? tc('failed') : tc('loading')}</span>
            <span className="cl-sr-only" aria-hidden="true">
              →
            </span>
          </p>
        ) : (
          <p key="counts" className="cl-xcount">
            <span className="cl-xcount__k cl-xcount__k--all">{t('explore.count.all')}</span>
            <span className="cl-xcount__v cl-xcount__v--all" data-testid="x-total">
              {format.number(ok!.base)}
            </span>
            <span className="cl-xcount__arrow" aria-hidden="true">
              →
            </span>
            <span className="cl-xcount__k cl-xcount__k--group">{tc('group')}</span>
            <span className="cl-xcount__v cl-xcount__v--now" data-testid="x-group-count">
              <Changed value={ok!.count}>{format.number(ok!.count)}</Changed>
            </span>
          </p>
        )}
        <p className="cl-xstate" data-testid="x-state" tabIndex={-1} ref={stateRef}>
          {state}
        </p>
        <div className="cl-xapply">
          <button
            type="button"
            className="cl-button"
            disabled={!valid || !dirty || !ok}
            aria-describedby={`${uid}-note`}
            onClick={() => {
              if (applyRwdDraft() && ok) setDone(t('explore.count.appliedLive', { m: ok.count }));
              focusState();
            }}
            data-testid="x-apply"
          >
            {tc('apply')}
          </button>
        </div>
        <p className="cl-sr-only" aria-live="polite" data-testid="x-live">
          {live}
        </p>
        <p className="cl-sr-only" role="status" data-testid="x-done">
          {done}
        </p>
      </section>
      <div className="cl-panel cl-explore__more" data-testid="x-count-more">
        <p className="cl-xnote" id={`${uid}-note`} data-testid="x-apply-note">
          {!valid
            ? tc('cannotApply')
            : dirty && ok
              ? t('explore.count.applyNote', { n: ok.count })
              : ''}
        </p>
        <div className="cl-xlinks">
          {dirty ? (
            <button
              type="button"
              className="cl-textbtn"
              onClick={() => {
                RWD_UI.discard();
                focusState();
              }}
              data-testid="x-discard"
            >
              {tc('discard')}
            </button>
          ) : null}
          <button
            type="button"
            className="cl-textbtn"
            disabled={isAll && !dirty}
            onClick={() => {
              resetRwd();
              setDone(t('explore.count.resetLive'));
              focusState();
            }}
            data-testid="x-reset"
          >
            {t('explore.count.reset')}
          </button>
          <button
            type="button"
            className="cl-textbtn"
            onClick={startRwdExample}
            data-testid="x-example"
          >
            {tc('example')}
          </button>
        </div>
        <p className="cl-xnote">{t('explore.count.exampleNote')}</p>
      </div>
    </>
  );
}

// ---------- the views of the current group ----------

function Views({ t, selection }: { t: RwdT; selection: RwdSelection | null }) {
  const tr = useTranslations('rwd');
  const anl = useRwd((s) => s.anl);
  const visits = useRwd((s) => s.visits);
  // the data failed, or the engine refused the current group (`rwd-select.ts`)
  const failed = useRwd((s) => s.status === 'error') || !!selection?.failed;
  const names = useRwdNames();
  const { ctx, make, markerWidth } = useKit(t);
  const terms = useMemo(() => termEntries({ term: tr.raw('term') }), [tr]);
  const subjects = selection?.subjects ?? null;
  const model = useMemo<RwdExplore | null>(
    () => (anl && selection && !selection.failed ? explore(anl, subjects) : null),
    [anl, selection, subjects],
  );
  const format = useFormatter();
  const views = useMemo(
    () =>
      model && ctx
        ? {
            age: ageView(model, t, ctx),
            stage: stackView('stage', model.stage, t, names, ctx),
            ecog: stackView('ecog', model.ecog, t, names, ctx),
            markers: markerView(model, t, names, { ...ctx, labelWidth: markerWidth }),
            rate: rateView(model, t, ctx, INDEX_YEARS),
          }
        : null,
    [model, ctx, t, names, markerWidth],
  );
  const population = selection
    ? selection.all
      ? t('population', { n: selection.base })
      : t('populationGroup', { n: selection.count, all: selection.base })
    : null;
  const state = (v: RwdView | null): DataTileState =>
    failed
      ? { state: 'error' }
      : !v || !model
        ? { state: 'loading' }
        : model.n === 0
          ? { state: 'empty', text: t('explore.empty'), table: null }
          : { state: 'ready', table: v.table, summary: v.summary, legend: v.legend };
  const common = {
    page: 'rwdExplore' as const,
    level: 2 as const,
    population,
    group: selection?.group,
    terms,
    switchInHead: false,
  };
  const chart = (v: RwdView | null, height: number) =>
    v?.option && ctx ? (
      <>
        <EChart
          option={v.option}
          mode={ctx.mode}
          palette={ctx.palette}
          height={height}
          label={v.summary}
        />
        {v.notes?.length ? (
          <ul className="cl-tile__notes" data-testid="tile-notes">
            {v.notes.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        ) : null}
      </>
    ) : null;
  const rows = model?.n ?? 0;
  return (
    <>
      <h2 className="cl-rwdx__head" data-testid="rwdx-dist-head">
        {t('explore.views.title')}
      </h2>
      <p className="cl-rwdx__note">{t('explore.views.note')}</p>
      <div className="cl-rwd__pair">
        <DataTile
          {...common}
          id="rwdx-age"
          title={t('explore.age.title')}
          caption={t('explore.age.caption')}
          method={t('explore.age.method')}
          fields={FIELDS.age}
          rows={rows}
          reserve={EXPLORE_RESERVE.age}
          view={state(views?.age ?? null)}
          body={chart(views?.age ?? null, AGE_HEIGHT)}
        />
        <DataTile
          {...common}
          id="rwdx-stage"
          title={t('explore.stage.title')}
          caption={t('explore.stage.caption')}
          method={t('explore.stage.method')}
          fields={FIELDS.stage}
          rows={rows}
          reserve={EXPLORE_RESERVE.stack}
          view={state(views?.stage ?? null)}
          body={chart(views?.stage ?? null, STACK_HEIGHT)}
        />
      </div>
      <div className="cl-rwd__pair">
        <DataTile
          {...common}
          id="rwdx-markers"
          title={t('explore.markers.title')}
          caption={t('explore.markers.caption')}
          method={t('explore.markers.method')}
          fields={FIELDS.markers}
          rows={rows}
          reserve={EXPLORE_RESERVE.markers}
          view={state(views?.markers ?? null)}
          body={chart(views?.markers ?? null, MARKER_HEIGHT)}
        />
        <DataTile
          {...common}
          id="rwdx-rate"
          title={t('explore.rate.title')}
          caption={t('explore.rate.caption')}
          method={t('explore.rate.method')}
          fields={FIELDS.rate}
          rows={rows}
          reserve={EXPLORE_RESERVE.rate}
          view={state(views?.rate ?? null)}
          body={chart(views?.rate ?? null, RATE_HEIGHT)}
        />
      </div>
      <div className="cl-rwd__pair">
        <DataTile
          {...common}
          id="rwdx-ecog"
          title={t('explore.ecog.title')}
          caption={t('explore.ecog.caption')}
          method={t('explore.ecog.method')}
          fields={FIELDS.ecog}
          rows={rows}
          reserve={EXPLORE_RESERVE.stack}
          view={state(views?.ecog ?? null)}
          body={chart(views?.ecog ?? null, STACK_HEIGHT)}
        />
        <div className="cl-rwdx__spacer" aria-hidden="true" />
      </div>
      <FlowTile t={t} selection={selection} ctx={ctx} make={make} common={common} failed={failed} />
      <TimelineTile
        t={t}
        selection={selection}
        common={common}
        failed={failed}
        visits={visits}
        format={(n) => format.number(n)}
      />
    </>
  );
}

type Common = Omit<
  Parameters<typeof DataTile>[0],
  'id' | 'title' | 'caption' | 'method' | 'fields' | 'rows' | 'body' | 'view'
>;

/** The treatment-line flow of one cancer, chosen with a switch (each cancer has its own regimen
 * classes: one flow of all four would mix them). */
function FlowTile({
  t,
  selection,
  ctx,
  make,
  common,
  failed,
}: {
  t: RwdT;
  selection: RwdSelection | null;
  ctx: Ctx | null;
  make: (m: Record<string, unknown>) => Ctx['labels'];
  common: Common;
  failed: boolean;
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
  const cancer = picked && picked.selection === selection ? picked.cancer : largest;
  const setCancer = (c: Cancer) => setPicked({ selection, cancer: c });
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
      id="rwdx-flow"
      title={t('explore.flow.title')}
      caption={t('explore.flow.caption')}
      method={t('explore.flow.method', { lines: FLOW_LINES, days: RECORDS_END_DAYS })}
      fields={FIELDS.flow}
      rows={flow?.group.count ?? 0}
      reserve={EXPLORE_RESERVE.flow}
      controls={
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
      }
      view={state}
      body={
        view?.option && ctx && flow ? (
          <>
            <FlowChart flow={flow} t={t} ctx={{ ...ctx, labels }} />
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
function FlowChart({ flow, t, ctx }: { flow: RwdFlow; t: RwdT; ctx: Ctx }) {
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
    <ScrollBox className="cl-tile__scroll" labelledBy="rwdx-flow-title">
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

/** One patient of the current group on a time line, chosen from the group. */
function TimelineTile({
  t,
  selection,
  common,
  failed,
  visits,
  format,
}: {
  t: RwdT;
  selection: RwdSelection | null;
  common: Common;
  failed: boolean;
  visits: ReturnType<typeof useRwd.getState>['visits'];
  format: (n: number) => string;
}) {
  const anl = useRwd((s) => s.anl);
  const uid = useId();
  // the group's patients, by their ADSL row
  const rows = useMemo(() => {
    if (!anl || !selection) return null;
    const out: number[] = [];
    anl.datasets.ADSL.forEach((r, i) => {
      if (!selection.subjects || selection.subjects.has(String(r['USUBJID']))) out.push(i);
    });
    return out;
  }, [anl, selection]);
  const start = useMemo(
    () => (anl && visits && rows ? firstPatient(anl, visits, rows) : -1),
    [anl, visits, rows],
  );
  // the patient chosen in this group (a new group starts again from its first patient)
  const [picked, setPicked] = useState<{ rows: number[]; i: number } | null>(null);
  const at = picked && rows && picked.rows === rows ? picked.i : start;
  const setChosen = (i: number) => rows && setPicked({ rows, i });
  const patient = useMemo(
    () => (anl && visits && at >= 0 ? cohortPatient(anl, visits, at) : null),
    [anl, visits, at],
  );
  const regimen = (c: string) => t(`regimen.${c}`);
  const table = useMemo(() => (patient ? timelineTable(patient, t, regimen) : null), [patient, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const pos = rows && at >= 0 ? rows.indexOf(at) : -1;
  const ids = anl ? anl.datasets.ADSL : [];
  const state: DataTileState = failed
    ? { state: 'error' }
    : !rows || !visits
      ? { state: 'loading' }
      : rows.length === 0 || !patient || !table
        ? { state: 'empty', text: t('explore.empty'), table: null }
        : {
            state: 'ready',
            table,
            summary: t('explore.timeline.summary', {
              id: patient.lane.usubjid,
              cancer: cancerName(t, patient.cancer as Cancer),
              lines: patient.lane.bars.length,
              visits: patient.visits.length,
              gaps: patient.gaps.length,
            }),
            legend: [],
          };
  const go = (k: number) => rows && rows[k] !== undefined && setChosen(rows[k]!);
  const nextGap = () => {
    if (!rows || !anl || !visits) return;
    const rest = [...rows.slice(pos + 1), ...rows.slice(0, pos + 1)];
    const i = firstPatient(anl, visits, rest);
    if (i >= 0) setChosen(i);
  };
  const controls: ReactNode = (
    <div className="cl-rwdx__pick" data-testid="rwdx-patient">
      <label htmlFor={`${uid}-p`}>{t('explore.timeline.patient')}</label>
      <select
        id={`${uid}-p`}
        className="cl-xin cl-xin--short"
        value={at >= 0 ? String(at) : ''}
        disabled={!rows || rows.length === 0}
        onChange={(e) => setChosen(Number(e.target.value))}
        data-testid="rwdx-patient-select"
      >
        {at < 0 ? <option value="" /> : null}
        {rows?.map((i) => (
          <option key={i} value={i}>
            {t('explore.timeline.option', {
              id: String(ids[i]!['USUBJID']),
              cancer: cancerName(t, ids[i]!['CANCTYPE'] as Cancer),
              lines: ids[i]!['NLOT'] as number,
            })}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="cl-tbtn"
        disabled={pos <= 0}
        onClick={() => go(pos - 1)}
        data-testid="rwdx-patient-prev"
      >
        {t('explore.timeline.prev')}
      </button>
      <button
        type="button"
        className="cl-tbtn"
        disabled={!rows || pos < 0 || pos >= rows.length - 1}
        onClick={() => go(pos + 1)}
        data-testid="rwdx-patient-next"
      >
        {t('explore.timeline.next')}
      </button>
      <button
        type="button"
        className="cl-tbtn"
        disabled={!rows || rows.length === 0}
        onClick={nextGap}
        data-testid="rwdx-patient-gap"
      >
        {t('explore.timeline.nextGap')}
      </button>
      {rows && pos >= 0 ? (
        <span className="cl-xnote" data-testid="rwdx-patient-pos">
          {t('explore.timeline.position', { i: format(pos + 1), n: format(rows.length) })}
        </span>
      ) : null}
    </div>
  );
  return (
    <DataTile
      {...common}
      id="rwdx-timeline"
      title={t('explore.timeline.title')}
      caption={t('explore.timeline.caption')}
      method={t('explore.timeline.method', { days: COHORT_GAP_DAYS })}
      fields={FIELDS.timeline}
      rows={patient ? patient.visits.length : 0}
      reserve={EXPLORE_RESERVE.timeline}
      controls={controls}
      view={state}
      body={
        patient ? (
          <>
            <CohortTimeline patient={patient} t={t} />
            {patient.before.length ? (
              <p className="cl-tile__note" data-testid="rwdx-before">
                {t('explore.timeline.before', {
                  n: patient.before.length,
                  date: patient.before[0]!.iso,
                })}
              </p>
            ) : null}
          </>
        ) : null
      }
    />
  );
}
