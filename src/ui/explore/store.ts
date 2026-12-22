'use client';

/**
 * The explore page's state, in memory (this module is loaded with the explore page only):
 *
 * - **Draft**: the group being edited. `null` means "the current group, not edited": the page
 *   shows the current group and follows it. The first edit makes a draft. When the current group
 *   changes (Apply, a saved group used, the data page, the console), a draft that equalled the
 *   old current group (same canonical form) is dropped, so the page follows the new one; a draft
 *   with changes of its own is kept. The draft is not stored: a reload starts from the current
 *   group.
 * - **Saved groups**: the list read from localStorage (`saved.ts`, `savedUi.ts`), read again on
 *   every change and when another tab writes it (`storage` event), and the last notice about it.
 */
import { create } from 'zustand';
import { canonicalize, type Group } from '../../engine/query/index.ts';
import { useGroup } from '../data/group';
import { fromGroup, toGroup, type Draft } from './draft.ts';
import {
  draftUi,
  EMPTY_DRAFT_UI,
  type DraftUi,
  type DraftUiState,
  type Removed,
} from './draftUi.ts';
import { TRIAL_SAVED } from './saved.ts';
import { emptySavedUi, savedUi, type SavedUi, type SavedUiState } from './savedUi.ts';

const keyOf = (g: unknown) => {
  const r = canonicalize(g);
  return r.ok ? r.key : null;
};

/** The example the page offers: RAS wild-type and a left-sided primary, randomized patients. */
export const EXAMPLE_GROUP: Group = {
  v: 1,
  population: 'ITT',
  where: {
    and: [
      { field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] },
      { field: 'ADSL.PRIMSIDE', op: 'in', value: ['LEFT'] },
    ],
  },
};

type ExploreState = DraftUiState & SavedUiState<Group>;

export type { Removed };

export const useExplore = create<ExploreState>()(() => ({
  ...EMPTY_DRAFT_UI,
  fresh: new Set<string>(),
  ...emptySavedUi<Group>(),
}));

/** The builder's editing state and actions over this page's store (`draftUi.ts`). */
export const EXPLORE_UI: DraftUi = draftUi({
  use: (select) => useExplore(select),
  get: () => useExplore.getState(),
  set: (p) => useExplore.setState(p),
});

/** The current group as a draft, made once per group object (so its keys stay). */
const SHOWN = new WeakMap<Group, Draft>();
/** The draft as shown: the draft, or else the current group. */
export function shownDraft(draft: Draft | null, group: Group): Draft {
  if (draft) return draft;
  let d = SHOWN.get(group);
  if (!d) SHOWN.set(group, (d = fromGroup(group)));
  return d;
}

/** Replace the draft (an edit). `focus`: a node to focus after the render. */
export const editDraft = EXPLORE_UI.edit;
/** Add a node (an edit); the conditions it brings (`fresh`) wait before saying they are not
 * finished. */
export const addToDraft = EXPLORE_UI.add;
/** The reader filled in a condition or left it: its errors show from now on. */
export const touchNode = EXPLORE_UI.touch;
/** Remove a node (an edit), keeping a line in its place (`removed`). */
export const removeFromDraft = EXPLORE_UI.remove;
/** Leaving the page: the line of a condition removed does not wait for the next visit. */
export const leaveExplore = EXPLORE_UI.leave;
/** Put the condition just removed back where it was. */
export const undoRemove = EXPLORE_UI.undo;
/** Drop the draft: the page shows the current group again. */
export const discardDraft = EXPLORE_UI.discard;

/** Put the example in the draft (not applied). */
export function startFromExample(): void {
  editDraft(fromGroup(EXAMPLE_GROUP));
}

/** Apply the draft: it becomes the current group. False when the engine rejects it. */
export function applyDraft(): boolean {
  const d = useExplore.getState().draft;
  const ok = d ? useGroup.getState().setGroup(toGroup(d)) : false;
  // the line of a condition removed goes with the edit that is now applied (its Undo would
  // change the group back into a draft); an Apply refused keeps it
  if (ok) useExplore.setState({ removed: null });
  return ok;
}

/** Restore the default group, dropping the draft. */
export function resetAll(): void {
  useExplore.setState({ draft: null, removed: null });
  useGroup.getState().resetGroup();
}

// A draft equal to the current group follows it when it changes. The subscription lives as long
// as the page's code is loaded (the store is a module-level singleton).
useGroup.subscribe((s, prev) => {
  if (s.group === prev.group) return;
  const d = useExplore.getState().draft;
  if (d && keyOf(toGroup(d)) === keyOf(prev.group))
    useExplore.setState({ draft: null, removed: null });
});

/** The saved groups and their actions over this page's store (`savedUi.ts`). */
export const EXPLORE_SAVED: SavedUi<Group> = savedUi(
  TRIAL_SAVED,
  { use: (select) => useExplore(select), set: (p) => useExplore.setState(p) },
  (g) => useGroup.getState().setGroup(g),
);
