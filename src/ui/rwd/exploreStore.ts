'use client';

/**
 * The cohort search page's draft, in memory (loaded with that page only): the group being edited
 * with the trial's builder (`explore/draftUi.ts`), apart from the trial's explore page, whose
 * draft and saved groups it never touches. `draft` null means "the current group, not edited".
 * A draft equal to the current group follows it when it changes (another tab, the console). The
 * cohort has no saved groups in this version.
 */
import { create } from 'zustand';
import { canonicalize } from '../../engine/query/index.ts';
import { RWD_FIELDS, RWD_POPULATION } from '../../engine/rwd-fields.ts';
import { engineGroup, useRwdGroup, type RwdGroup } from '../data/rwd-group';
import { fromCondition, toCondition, type Draft } from '../explore/draft.ts';
import { draftUi, EMPTY_DRAFT_UI, type DraftUi, type DraftUiState } from '../explore/draftUi.ts';

export const useRwdExplore = create<DraftUiState>()(() => ({
  ...EMPTY_DRAFT_UI,
  fresh: new Set<string>(),
}));

export const RWD_UI: DraftUi = draftUi({
  use: (select) => useRwdExplore(select),
  get: () => useRwdExplore.getState(),
  set: (p) => useRwdExplore.setState(p),
});

/** The example: lung cancer with an EGFR-positive test. */
export const RWD_EXAMPLE: RwdGroup = {
  v: 1,
  where: {
    and: [
      { field: 'ADSL.CANCTYPE', op: 'in', value: ['NSCLC'] },
      { field: 'ADSL.EGFR', op: 'in', value: ['POSITIVE'] },
    ],
  },
};

/** A cohort group as a draft (its population is the cohort's one, never shown). */
export const draftOf = (g: RwdGroup): Draft => ({
  v: g.v,
  population: RWD_POPULATION,
  where: fromCondition(g.where),
});

/** The cohort group a draft stands for (valid or not). */
export const groupOf = (d: Draft): { v: unknown; where: unknown } => ({
  v: d.v,
  where: toCondition(d.where),
});

/** The canonical form of a cohort group (null when the engine rejects it). */
export function rwdKey(g: { v: unknown; where: unknown }): string | null {
  const r = canonicalize(engineGroup(g), RWD_FIELDS);
  return r.ok ? r.key : null;
}

const SHOWN = new WeakMap<RwdGroup, Draft>();
/** The draft as shown: the draft, or else the current group (made once per group object). */
export function shownRwdDraft(draft: Draft | null, group: RwdGroup): Draft {
  if (draft) return draft;
  let d = SHOWN.get(group);
  if (!d) SHOWN.set(group, (d = draftOf(group)));
  return d;
}

export const startRwdExample = () => RWD_UI.edit(draftOf(RWD_EXAMPLE));

/** Apply the draft: it becomes the cohort's current group. False when the engine rejects it. */
export function applyRwdDraft(): boolean {
  const d = useRwdExplore.getState().draft;
  const ok = d ? useRwdGroup.getState().setGroup(groupOf(d)) : false;
  if (ok) useRwdExplore.setState({ removed: null });
  return ok;
}

/** Every patient again, dropping the draft. */
export function resetRwd(): void {
  useRwdExplore.setState({ draft: null, removed: null });
  useRwdGroup.getState().resetGroup();
}

// a draft equal to the current group follows it when it changes
useRwdGroup.subscribe((s, prev) => {
  if (s.group === prev.group) return;
  const d = useRwdExplore.getState().draft;
  if (d && rwdKey(groupOf(d)) === rwdKey(prev.group))
    useRwdExplore.setState({ draft: null, removed: null });
});
