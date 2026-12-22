'use client';

/**
 * The cohort's search page (`/{lang}/rwd/explore/`, Step 44c; design §5.1): build the cohort's
 * group with the trial's condition builder (the cohort's fields, `rwd/fields.ts`), see its size as
 * it changes, apply it to the cohort's pages (`cl-rwd-group`, `data/rwd-group.ts`) and save it
 * under a name (`cl-rwd-saved-groups`, `exploreStore.ts`; folded to one row); then, for
 * the current group, the distributions (age by cancer, stage, marker status, testing by year,
 * ECOG), the treatment-line flow of one cancer and one patient's time line. Every number is
 * computed in the browser from the cohort's analysis datasets (`engine/analysis/rwd-explore.ts`).
 *
 * The views count the current group, the one applied: an unapplied draft changes the counts of
 * the builder only. Every tile keeps its height from the first paint (`EXPLORE_RESERVE`).
 */
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Changed } from '../components/Changed';
import { termEntries } from '../components/Term';
import { RWD_FIELDS } from '../../engine/rwd-fields.ts';
import {
  validate,
  evaluate,
  type EvaluateResult,
  type Prepared,
} from '../../engine/query/index.ts';
import type { RwdExplore } from '../../engine/analysis/rwd-explore.ts';
import { type Cancer } from '../../engine/analysis/rwd-overview.ts';
import { engineGroup, startRwdGroup, useRwdGroup, type RwdGroup } from '../data/rwd-group';
import type { RwdHashes } from '../data/rwd-protocol';
import { preparedOf, useRwdSelection, type RwdSelection } from '../data/rwd-select';
import { startRwd } from '../data/rwd-start';
import { useDashboardSync } from '../builder/store';
import { useRwd } from '../data/rwd-state';
import { Builder, type BuilderHost } from '../explore/Builder';
import { indexDraft } from '../explore/draft.ts';
import { placeErrors } from '../explore/errors.ts';
import { SavedPanel, type SavedHost } from '../explore/SavedPanel';
import { PageHead } from '../pages/PageHead';
import { AddCohortView } from '../builder/AddToDashboard';
import { DataTile, type DataTileState } from '../views/DataTile';
import { CohortTimeline, cohortPatient, firstPatient, timelineTable } from './CohortTimeline';
import {
  applyRwdDraft,
  groupOf,
  resetRwd,
  RWD_SAVED,
  RWD_UI,
  rwdKey,
  shownRwdDraft,
  startRwdExample,
  useRwdExplore,
} from './exploreStore';
import { RWD_FIELD_SET, useRwdNames } from './fields';
import { COHORT_GAP_DAYS } from '../timeline/model';
import { GroupLine } from './GroupLine';
import { exploreOf } from './models';
import { cancerName, type RwdT } from './overviewBuild';
import {
  DIST_VIEW,
  DistTile,
  EXPLORE_RESERVE,
  FIELDS,
  FlowTile,
  useExploreKit,
  type Common,
  type DistName,
} from './exploreTiles';

const LIVE_DELAY_MS = 600;

export function RwdExplorePage({ expected }: { expected: RwdHashes }) {
  const tr = useTranslations('rwd');
  const t = tr as unknown as RwdT;
  useEffect(() => {
    startRwdGroup();
    startRwd(expected);
  }, [expected]);
  // "Add to dashboard" knows what the dashboard has (read only; another tab's change followed)
  useDashboardSync(false);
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

const countGroup = (prepared: Prepared, group: RwdGroup) => {
  const r = evaluate(prepared, engineGroup(group));
  return r.ok ? r.count : null;
};

/** The cohort's saved groups: its own list and store, and "patients" as the cohort's pages say it
 * (the trial counts cases in Japanese and Chinese). Folded: the charts start at the same place
 * whatever is saved. */
function useSavedHost(t: RwdT): SavedHost<RwdGroup> {
  return useMemo(
    () => ({
      ui: RWD_SAVED,
      count: countGroup,
      patients: (n) => t('explore.saved.patients', { n }),
      // the name last: it is what a narrow row cuts
      fold: { savedAs: (name) => t('explore.saved.as', { name }) },
    }),
    [t],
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
  const savedHost = useSavedHost(t);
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
      <SavedPanel
        host={savedHost}
        draftGroup={json}
        draftKey={draftKey}
        currentKey={currentKey}
        prepared={prepared}
      />
    </div>
  );
}

/** The count card: the patients of the draft of all the cohort, Apply, and the other actions
 * (as the trial's explore page; the saved group the draft is, is said in the saved groups' row). */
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
  const kit = useExploreKit(t);
  const terms = useMemo(() => termEntries({ term: tr.raw('term') }), [tr]);
  const model = useMemo<RwdExplore | null>(
    () => (anl && selection && !selection.failed ? exploreOf(anl, selection) : null),
    [anl, selection],
  );
  const format = useFormatter();
  const population = selection
    ? selection.all
      ? t('population', { n: selection.base })
      : t('populationGroup', { n: selection.count, all: selection.base })
    : null;
  const common = {
    page: 'rwdExplore' as const,
    level: 2 as const,
    population,
    group: selection?.group,
    cohort: true,
    terms,
    switchInHead: false,
  };
  const dist = (name: DistName) => (
    <DistTile
      name={name}
      t={t}
      model={model}
      kit={kit}
      names={names}
      failed={failed}
      common={{
        ...common,
        switchInHead: true,
        actions: <AddCohortView spec={{ dataset: 'rwd', view: DIST_VIEW[name], params: {} }} />,
      }}
    />
  );
  return (
    <>
      <h2 className="cl-rwdx__head" data-testid="rwdx-dist-head">
        {t('explore.views.title')}
      </h2>
      <p className="cl-rwdx__note">{t('explore.views.note')}</p>
      <div className="cl-rwd__pair">
        {dist('age')}
        {dist('stage')}
      </div>
      <div className="cl-rwd__pair">
        {dist('markers')}
        {dist('rate')}
      </div>
      <div className="cl-rwd__pair">
        {dist('ecog')}
        <div className="cl-rwdx__spacer" aria-hidden="true" />
      </div>
      <FlowTile
        t={t}
        selection={selection}
        ctx={kit.ctx}
        make={kit.make}
        common={{ ...common, switchInHead: true }}
        failed={failed}
      />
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
