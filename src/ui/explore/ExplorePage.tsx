'use client';

/**
 * The explore page: build a group with conditions, see its size as it changes, apply it to the
 * whole site, save it under a name (README "Explore page"). Three things: the current group
 * (`cl-group`, what every page counts), the draft (in memory, `store.ts`) and the saved groups
 * (`cl-saved-groups`, `saved.ts`). Which saved group the draft is, and whether it has unapplied
 * changes, both follow from canonical forms; nothing else is stored.
 */
import { useFormatter, useTranslations } from 'next-intl';
import { Popover } from 'radix-ui';
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  canonicalize,
  evaluate,
  POPULATIONS,
  validate,
  type EvaluateResult,
  type Group,
  type Prepared,
} from '../../engine/query/index.ts';
import { InfoIcon } from '../components/icons';
import { Changed } from '../components/Changed';
import { IconButton } from '../components/IconButton';
import { useFieldNames } from '../components/useFieldNames';
import { DEFAULT_GROUP, GROUP_STORAGE_KEY, readStoredGroup, useGroup } from '../data/group';
import { useData } from '../data/store';
import { PageHead } from '../pages/PageHead';
import { Builder, type BuilderHost } from './Builder';
import { indexDraft, toGroup } from './draft.ts';
import { placeErrors } from './errors.ts';
import { PICK_FIELDS, pickField, TRIAL_FIELD_SET } from './fields.ts';
import { keyOf } from './saved.ts';
import { SavedPanel, type SavedHost } from './SavedPanel';
import {
  applyDraft,
  discardDraft,
  EXPLORE_SAVED,
  EXPLORE_UI,
  leaveExplore,
  resetAll,
  shownDraft,
  startFromExample,
  useExplore,
} from './store';

const canon = (g: unknown) => {
  const r = canonicalize(g);
  return r.ok ? r.key : null;
};
const DEFAULT_KEY = canon(DEFAULT_GROUP);
const kindOf = (f: string) => pickField(f)?.kind ?? null;
/** Quiet time before the count is read out (it changes with every tick and key). */
const LIVE_DELAY_MS = 600;

/** True once the stored current group has been read (so the page does not show the default
 * group first and then another). */
function useHydrated(): boolean {
  return useSyncExternalStore(
    (on) => useGroup.persist.onFinishHydration(on),
    () => useGroup.persist.hasHydrated(),
    () => false,
  );
}

/** Values of the open subject-level fields (identifiers) in the data, for the suggestions of
 * their inputs. */
function useSuggest() {
  const prepared = useData((s) => s.prepared);
  return useMemo(() => {
    const out = new Map<string, string[]>();
    if (prepared)
      for (const f of PICK_FIELDS)
        if (f.open && f.table === null) {
          const col = prepared.subjectColumns.get(f.id) ?? [];
          out.set(f.id, [...new Set(col.filter((x): x is string => typeof x === 'string'))].sort());
        }
    return (field: string): readonly string[] => out.get(field) ?? [];
  }, [prepared]);
}

/**
 * While the explore page is open it follows the current group written by another tab (the
 * `storage` event of `cl-group`): the store reads it again, the strip's badge follows, and the
 * draft follows if it had no changes of its own (store.ts). So Apply never overwrites, unseen, a
 * group chosen elsewhere. The other pages follow only after a reload; this code is only loaded
 * with this page.
 */
function useOtherTabGroup() {
  useEffect(() => {
    // written by another tab while this one was on another page (no event reached this page):
    // read it now. A stored value that is not valid is handled by the store (removed, the group
    // stays); no stored value at all is left alone, as it also means "never written" or storage
    // that cannot be written (the group then lasts for this page load only).
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(GROUP_STORAGE_KEY);
    } catch {
      // storage unavailable: nothing to follow
    }
    if (raw !== null) {
      const stored = readStoredGroup(raw);
      if (!stored || canon(stored) !== canon(useGroup.getState().group))
        void useGroup.persist.rehydrate();
    }
    const on = (e: StorageEvent) => {
      if (e.key !== GROUP_STORAGE_KEY && e.key !== null) return;
      if (e.newValue === null) useGroup.getState().resetGroup();
      else void useGroup.persist.rehydrate();
    };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, []);
}

export function ExplorePage() {
  const hydrated = useHydrated();
  return (
    <>
      <PageHead pageKey="explore" />
      {hydrated ? (
        <Explore />
      ) : (
        <div className="cl-explore" aria-busy="true" data-testid="x-loading" />
      )}
    </>
  );
}

function Explore() {
  const t = useTranslations('explore');
  const group = useGroup((s) => s.group);
  const prepared = useData((s) => s.prepared);
  const dataStatus = useData((s) => s.status);
  const stored = useExplore((s) => s.draft);
  const draft = shownDraft(stored, group);
  const json = useMemo(() => toGroup(draft), [draft]);
  const errors = useMemo(() => validate(json), [json]);
  const ix = useMemo(() => indexDraft(draft), [draft]);
  const placed = useMemo(() => placeErrors(errors, ix, kindOf), [errors, ix]);
  const result: EvaluateResult | null = useMemo(
    () => (prepared && errors.length === 0 ? evaluate(prepared, json) : null),
    [prepared, errors, json],
  );
  const draftKey = errors.length ? null : canon(json);
  const currentKey = useMemo(() => canon(group), [group]);
  const suggest = useSuggest();
  const host = useHost();
  const savedHost = useSavedHost();
  const uid = useId();
  useOtherTabGroup();
  useEffect(() => leaveExplore, []);
  const box = useRef<HTMLDivElement>(null);
  // below 1024 px the count card sticks under the header, whose height varies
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
    <div className="cl-explore" ref={box}>
      <section
        className="cl-panel cl-explore__builder"
        aria-labelledby={`${uid}-b`}
        data-testid="x-builder-panel"
      >
        <header className="cl-panel__head">
          <h2 className="cl-panel__title" id={`${uid}-b`}>
            {t('builder.title')}
          </h2>
          <Help />
        </header>
        <p className="cl-panel__cap">{t('builder.caption')}</p>
        <Builder
          draft={draft}
          placed={placed}
          counts={result?.ok ? result.nodes : null}
          suggest={suggest}
          pending={errors.length === 0 && !result && dataStatus === 'loading'}
          host={host}
        />
      </section>
      <CountCard
        result={result}
        valid={errors.length === 0}
        draftKey={draftKey}
        currentKey={currentKey}
        dirty={stored !== null && draftKey !== currentKey}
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

/** The trial's builder: its fields, names, store, populations and example. */
function useHost(): BuilderHost {
  const names = useFieldNames();
  const pops = useTranslations('chart.populations');
  const tb = useTranslations('explore.builder');
  return useMemo(
    () => ({
      fields: TRIAL_FIELD_SET,
      names,
      ui: EXPLORE_UI,
      populations: { list: POPULATIONS, name: (p: string) => pops(p) },
      example: { hint: tb('emptyHint'), start: startFromExample },
    }),
    [names, pops, tb],
  );
}

const countGroup = (prepared: Prepared, group: Group) => {
  const r = evaluate(prepared, group);
  return r.ok ? r.count : null;
};

/** The trial's saved groups: its list, store and words, always open. */
function useSavedHost(): SavedHost<Group> {
  const t = useTranslations('explore.saved');
  return useMemo(
    () => ({ ui: EXPLORE_SAVED, count: countGroup, patients: (n) => t('patients', { n }) }),
    [t],
  );
}

/** ⓘ: what the counts are (DESIGN §6C). */
function Help() {
  const t = useTranslations('explore');
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <IconButton label={t('count.help')} title={t('count.help')} data-testid="x-help">
          <InfoIcon />
        </IconButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="cl-method"
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          data-testid="x-help-popover"
        >
          <h3 className="cl-method__title">{t('count.help')}</h3>
          <p>{t('builder.nodeCountHelp')}</p>
          <p>{t('count.helpPopulation')}</p>
          <p>{t('count.helpLive')}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** The count card: on wide screens a panel at the top of the right column; below 1024 px a
 * compact bar (this group M of N, the state, Apply) that sticks under the header. What follows it
 * (the note of Apply, the other actions, the example) is a block of its own that scrolls with
 * the page. */
function CountCard({
  result,
  valid,
  draftKey,
  currentKey,
  dirty,
}: {
  result: EvaluateResult | null;
  valid: boolean;
  draftKey: string | null;
  currentKey: string | null;
  dirty: boolean;
}) {
  const t = useTranslations('explore.count');
  const pops = useTranslations('chart.populations');
  const short = useTranslations('chart.populationsShort');
  const format = useFormatter();
  const saved = useExplore((s) => s.saved);
  const status = useData((s) => s.status);
  const uid = useId();
  const ok = result?.ok ? result : null;
  const savedAs = draftKey ? saved.find((s) => keyOf(s.group) === draftKey) : undefined;
  const isDefault = currentKey === DEFAULT_KEY;
  // the sentence read out, once the editing stops for a moment
  const say = !valid ? t('liveIncomplete') : ok ? t('live', { m: ok.count, n: ok.base }) : '';
  const [live, setLive] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setLive(say), LIVE_DELAY_MS);
    return () => clearTimeout(id);
  }, [say]);
  const [done, setDone] = useState('');
  const stateRef = useRef<HTMLParagraphElement>(null);
  // after the render that changes the state
  const focusState = () => requestAnimationFrame(() => stateRef.current?.focus());
  // no count before the data is there (nor after it failed): never 0 or an old number
  const waiting = valid && !ok;
  const state = !valid ? (
    // wide screens say it once, in the count line above
    <span data-testid="x-state-incomplete">
      <span className="cl-xnarrow">{t('stateIncomplete')}</span>
    </span>
  ) : waiting ? null : dirty ? (
    <span data-testid="x-unapplied">
      <span className="cl-xwide">{t('unapplied')}</span>
      <span className="cl-xnarrow">{t('stateUnapplied')}</span>
    </span>
  ) : (
    <span data-testid="x-same">
      <span className="cl-xwide">{t('same')}</span>
      <span className="cl-xnarrow">{t('stateSame')}</span>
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
          {t('title')}
        </h2>
        {!valid ? (
          <p key="incomplete" className="cl-xcount cl-xcount--off" data-testid="x-incomplete">
            <span className="cl-xwide">{t('incomplete')}</span>
          </p>
        ) : waiting ? (
          <p
            key="wait"
            className="cl-xcount cl-xcount--off cl-xcount--wait"
            aria-busy={status === 'loading' || undefined}
          >
            <span data-testid="x-count-loading">
              {status === 'error' ? t('failed') : t('loading')}
            </span>
            {/* the counts' arrow, unseen: its font face (a subset of its own) loads now, not when
                the counts come, when a wider fallback arrow wrapped the line for a frame (T-3) */}
            <span className="cl-sr-only" aria-hidden="true">
              →
            </span>
          </p>
        ) : (
          // its own key: the counts are new nodes, not the loading line's moved across the bar
          // (a layout shift, T-3)
          <p key="counts" className="cl-xcount">
            {/* the population by name: its N is not the strip's "All" when it is not ITT */}
            <span className="cl-xcount__k cl-xcount__k--all" title={pops(ok!.population)}>
              <span className="cl-xwide">{t(`pop.${ok!.population}`)}</span>
              {/* the narrow bar has room for the short name only (its full name is the title) */}
              <span className="cl-xnarrow">{short(ok!.population)}</span>
            </span>
            <span className="cl-xcount__v cl-xcount__v--all" data-testid="x-total">
              {format.number(ok!.base)}
            </span>
            <span className="cl-xcount__arrow" aria-hidden="true">
              →
            </span>
            <span className="cl-xcount__k cl-xcount__k--group">{t('group')}</span>
            <span className="cl-xcount__v cl-xcount__v--now" data-testid="x-group-count">
              <Changed value={ok!.count}>{format.number(ok!.count)}</Changed>
            </span>
          </p>
        )}
        {/* takes the focus after Apply, Discard and Restore, whose buttons go away or turn off:
            the keyboard stays here and screen readers read the new state */}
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
              if (applyDraft() && ok) setDone(t('appliedLive', { m: ok.count }));
              focusState();
            }}
            data-testid="x-apply"
          >
            {t('apply')}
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
          {!valid ? t('cannotApply') : dirty && ok ? t('applyNote', { n: ok.count }) : ''}
        </p>
        {savedAs ? (
          <p className="cl-xstate__saved" data-testid="x-saved-as">
            {t('savedAs', { name: savedAs.name })}
          </p>
        ) : null}
        <div className="cl-xlinks">
          {dirty ? (
            <button
              type="button"
              className="cl-textbtn"
              onClick={() => {
                discardDraft();
                focusState();
              }}
              data-testid="x-discard"
            >
              {t('discard')}
            </button>
          ) : null}
          <button
            type="button"
            className="cl-textbtn"
            disabled={isDefault && !dirty}
            onClick={() => {
              resetAll();
              setDone(t('resetLive'));
              focusState();
            }}
            data-testid="x-reset"
          >
            {t('reset')}
          </button>
          <button
            type="button"
            className="cl-textbtn"
            onClick={startFromExample}
            data-testid="x-example"
          >
            {t('example')}
          </button>
        </div>
        <p className="cl-xnote">{t('exampleNote')}</p>
      </div>
    </>
  );
}
