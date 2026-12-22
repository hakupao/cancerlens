/**
 * The saved groups as a page shows them (the list read, the last notice about it) and their
 * actions, over any store that holds them: the trial's explore page (`store.ts`) and the cohort's
 * search page (`rwd/exploreStore.ts`), each with its own list (`savedList.ts`), store and current
 * group, as the builder's editing state (`draftUi.ts`).
 */
import type { DraftUiState } from './draftUi.ts';
import type { OpError, OpResult, Problem, SavedGroup, SavedList } from './savedList.ts';

/** A message about the saved groups: a done action, a problem of reading, or a failed change. */
export type Notice =
  | { kind: 'done'; what: 'created' | 'updated' | 'renamed' | 'removed' | 'used'; name: string }
  | { kind: 'read'; problem: Exclude<Problem, null> }
  | { kind: 'failed'; error: OpError; name?: string };

export interface SavedUiState<G> {
  saved: SavedGroup<G>[];
  /** The list has been read (not in the exported HTML, nor in the first client render). */
  loaded: boolean;
  /** Storage could not be read at all. */
  unavailable: boolean;
  notice: Notice | null;
}

export const emptySavedUi = <G>(): SavedUiState<G> => ({
  saved: [],
  loaded: false,
  unavailable: false,
  notice: null,
});

type State<G> = SavedUiState<G> & Pick<DraftUiState, 'draft' | 'removed'>;

/** What the actions need of a page's store: zustand's hook and `setState`. */
export interface SavedUiStore<G> {
  use: <T>(select: (s: SavedUiState<G>) => T) => T;
  set: (p: Partial<State<G>> | ((s: State<G>) => Partial<State<G>>)) => void;
}

/** A new random id (`crypto.randomUUID` where it exists). */
function newId(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export type SavedUi<G> = ReturnType<typeof savedUi<G>>;

/** `makeCurrent`: make a group the page's current group; false when it is refused. */
export function savedUi<G>(
  list: SavedList<G>,
  store: SavedUiStore<G>,
  makeCurrent: (group: G) => boolean,
) {
  type Item = SavedGroup<G>;
  const after = (r: OpResult<G>, done: Notice): OpResult<G> => {
    store.set({
      saved: r.list,
      notice: r.ok ? done : { kind: 'failed', error: r.error, name: r.name },
    });
    return r;
  };
  return {
    /** The localStorage key of the list. */
    key: list.key,
    keyOf: list.keyOf,
    use: store.use,
    /** Read the saved list (on mount, and when another tab writes it). */
    read: (): void => {
      const r = list.load(list.local);
      store.set((s) => ({
        saved: r.list,
        loaded: true,
        unavailable: r.failure !== null,
        // a problem of reading replaces the last notice; otherwise the last notice stays
        notice: r.problem
          ? { kind: 'read', problem: r.problem }
          : s.notice?.kind === 'read'
            ? null
            : s.notice,
      }));
    },
    create: (name: string, group: unknown) =>
      after(list.create(list.local, newId(), name, group), {
        kind: 'done',
        what: 'created',
        name: name.trim(),
      }),
    update: (item: Item, group: unknown) =>
      after(list.update(list.local, item.id, group), {
        kind: 'done',
        what: 'updated',
        name: item.name,
      }),
    rename: (item: Item, name: string) =>
      after(list.rename(list.local, item.id, name), {
        kind: 'done',
        what: 'renamed',
        name: name.trim(),
      }),
    remove: (item: Item) =>
      after(list.remove(list.local, item.id), { kind: 'done', what: 'removed', name: item.name }),
    /** Use a saved group: it becomes the current group and the draft follows it. */
    apply: (item: Item): boolean => {
      if (!makeCurrent(item.group)) return false;
      store.set({
        draft: null,
        removed: null,
        notice: { kind: 'done', what: 'used', name: item.name },
      });
      return true;
    },
  };
}
