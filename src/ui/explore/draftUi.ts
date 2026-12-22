/**
 * The editing state of a condition builder and its actions, over any store that holds it: the
 * trial's explore page (`store.ts`) and the cohort's search page (`rwd/exploreStore.ts`), each
 * with its saved groups (`savedUi.ts`). Each page keeps its own store, so the two drafts never mix.
 *
 * - `draft`: the group being edited; null means "the current group, not edited".
 * - `focusKey`: a node whose first input takes the focus after the next render.
 * - `fresh`: conditions added with the add buttons that the reader has not filled in or left yet
 *   (their "not finished" errors wait, `touch`).
 * - `removed`: where a condition was just removed; its block keeps a line in its place until the
 *   next edit, so the rows below do not move up under the pointer.
 */
import type { Draft } from './draft.ts';

export interface Removed {
  /** The block that held it and its place there. */
  block: string;
  at: number;
  /** The height of its row (px), which the line keeps. */
  height: number;
  /** The node removed and the draft before, for Undo. */
  key: string;
  before: Draft;
}

export interface DraftUiState {
  draft: Draft | null;
  focusKey: string | null;
  fresh: ReadonlySet<string>;
  removed: Removed | null;
}

/** What the actions need of a store: zustand's `getState` / `setState` and its hook. */
export interface DraftUiStore {
  use: <T>(select: (s: DraftUiState) => T) => T;
  get: () => DraftUiState;
  set: (p: Partial<DraftUiState> | ((s: DraftUiState) => Partial<DraftUiState>)) => void;
}

export interface DraftUi extends DraftUiStore {
  /** Replace the draft (an edit). `focus`: a node to focus after the render. */
  edit: (next: Draft, focus?: string | null) => void;
  /** Add a node (an edit); the conditions it brings (`fresh`) wait before saying they are not
   * finished. */
  add: (next: Draft, focus: string | null, fresh: readonly string[]) => void;
  /** The reader filled in a condition or left it: its errors show from now on. */
  touch: (key: string) => void;
  /** Remove a node (an edit), keeping a line in its place. */
  remove: (next: Draft, focus: string | null, place: Removed | null) => void;
  /** Put the condition just removed back where it was. */
  undo: () => void;
  /** The focus request was served. */
  focused: () => void;
  /** Drop the draft: the page shows the current group again. */
  discard: () => void;
  /** Leaving the page: the line of a condition removed does not wait for the next visit. */
  leave: () => void;
}

export const EMPTY_DRAFT_UI: DraftUiState = {
  draft: null,
  focusKey: null,
  fresh: new Set<string>(),
  removed: null,
};

export function draftUi(store: DraftUiStore): DraftUi {
  const edit = (next: Draft, focus: string | null = null) =>
    store.set({ draft: next, focusKey: focus, removed: null });
  return {
    ...store,
    edit,
    add: (next, focus, fresh) =>
      store.set((s) => ({
        draft: next,
        focusKey: focus,
        removed: null,
        fresh: fresh.length ? new Set([...s.fresh, ...fresh]) : s.fresh,
      })),
    touch: (key) => {
      if (!store.get().fresh.has(key)) return;
      store.set((s) => {
        const fresh = new Set(s.fresh);
        fresh.delete(key);
        return { fresh };
      });
    },
    remove: (next, focus, place) => store.set({ draft: next, focusKey: focus, removed: place }),
    undo: () => {
      const r = store.get().removed;
      if (r) edit(r.before, r.key);
    },
    focused: () => store.set({ focusKey: null }),
    discard: () => store.set({ draft: null, removed: null }),
    leave: () => store.set({ removed: null, focusKey: null }),
  };
}
