/**
 * Saved groups, for any page that keeps them: named groups in one localStorage key, with the
 * page's own check and canonical form of a group (`savedGroups`). Two lists exist, each under its
 * own key and never read by the other's page: the trial's (`saved.ts`) and the cohort's
 * (`rwd/exploreStore.ts`). Pure but for the storage passed in; nothing here throws.
 *
 * Stored value: `{ "version": 1, "groups": [{ "id", "name", "group" }, ...] }`.
 * - Reading: a value that is not JSON, has another version or another shape is discarded as a
 *   whole (the key is removed); an entry that is not valid on its own (a group the check rejects,
 *   a missing or bad id or name, an id or a name used by an earlier entry, past the 50th) is
 *   dropped and the others kept, and the cleaned list is written back.
 * - Writing: every change reads the stored list again first, so a change made in another tab in
 *   the meantime is kept. A failed write (storage unavailable, quota exceeded) changes nothing.
 * - Names: surrounding white space removed, 1 to 80 characters (code points), unique without
 *   regard to case. A group already saved (same canonical form) is not saved a second time.
 */
import {
  exactKeys,
  isObj,
  loadList,
  localStore,
  parseList,
  serializeList,
  writeList,
  type Failure,
  type ListSpec,
  type Problem,
  type Store,
} from '../storage/list.ts';

export type { Failure, Problem, Store };

export const SAVED_VERSION = 1;
export const SAVED_MAX = 50;
export const NAME_MAX = 80;

export interface SavedGroup<G> {
  id: string;
  name: string;
  group: G;
}

/** A name as stored: trimmed. */
export const cleanName = (name: string) => name.trim();
const fold = (name: string) => cleanName(name).toLowerCase();
const length = (s: string) => [...s].length;

export type NameProblem = 'nameEmpty' | 'nameLong' | 'nameTaken';

/** What is wrong with a name for a saved group (`exceptId`: the group being renamed). */
export function nameProblem(
  name: string,
  list: readonly { id: string; name: string }[],
  exceptId?: string,
): NameProblem | null {
  const n = cleanName(name);
  if (length(n) === 0) return 'nameEmpty';
  if (length(n) > NAME_MAX) return 'nameLong';
  const f = fold(n);
  if (list.some((s) => s.id !== exceptId && fold(s.name) === f)) return 'nameTaken';
  return null;
}

export type OpError = Failure | NameProblem | 'full' | 'missing' | 'invalid' | 'duplicate';

export type OpResult<G> =
  | { ok: true; list: SavedGroup<G>[] }
  | {
      ok: false;
      list: SavedGroup<G>[];
      error: OpError;
      /** `duplicate`: the saved group it equals */ name?: string;
    };

/** What a page's groups are. */
export interface SavedKind<G> {
  /** The localStorage key of the list. */
  key: string;
  valid: (group: unknown) => group is G;
  /** The canonical form of a group ('' when it is not valid). */
  keyOf: (group: unknown) => string;
}

export type SavedList<G> = ReturnType<typeof savedGroups<G>>;

export function savedGroups<G>({ key, valid, keyOf }: SavedKind<G>) {
  type Item = SavedGroup<G>;
  const spec: ListSpec<Item> = {
    version: SAVED_VERSION,
    items: 'groups',
    max: SAVED_MAX,
    entry: (e, list) =>
      isObj(e) &&
      exactKeys(e, ['id', 'name', 'group']) &&
      typeof e['id'] === 'string' &&
      e['id'].length > 0 &&
      e['id'].length <= 64 &&
      typeof e['name'] === 'string' &&
      e['name'] === cleanName(e['name']) &&
      !list.some((s) => s.id === e['id']) &&
      nameProblem(e['name'], list) === null &&
      valid(e['group'])
        ? { id: e['id'], name: e['name'], group: e['group'] }
        : null,
  };

  /** Read, change, write. `change` returns the new list or an error. */
  const write = (
    store: Store,
    change: (list: Item[]) => Item[] | { error: OpError; name?: string },
  ): OpResult<G> => writeList<Item, OpError, { name: string }>(spec, store, change) as OpResult<G>;

  /** The saved group with the same canonical form as `group` (other than `exceptId`). */
  const sameAs = (list: readonly Item[], group: unknown, exceptId?: string): Item | null => {
    const k = keyOf(group);
    if (!k) return null;
    return list.find((s) => s.id !== exceptId && keyOf(s.group) === k) ?? null;
  };

  return {
    key,
    keyOf,
    sameAs,
    /** `localStorage` under the key; the getter itself may throw (blocked storage). */
    local: localStore(key),
    /** The stored list in a value, and what was wrong with it. Never throws. */
    parse: (raw: string | null): { list: Item[]; problem: Problem } => parseList(spec, raw),
    serialize: (list: readonly Item[]) => serializeList(spec, list),
    /** Read the list from the store. A discarded value is removed and a list with dropped entries
     * written back cleaned (both best effort). `failure`: the store could not be read at all. */
    load: (store: Store) => loadList(spec, store),
    /** Save a group under a new name, at the end of the list. */
    create: (store: Store, id: string, name: string, group: unknown): OpResult<G> =>
      write(store, (list) => {
        if (!valid(group)) return { error: 'invalid' };
        const bad = nameProblem(name, list);
        if (bad) return { error: bad };
        if (list.length >= SAVED_MAX) return { error: 'full' };
        const same = sameAs(list, group);
        if (same) return { error: 'duplicate', name: same.name };
        if (list.some((s) => s.id === id)) return { error: 'invalid' };
        return [...list, { id, name: cleanName(name), group: structuredClone(group) }];
      }),
    /** Replace a saved group's conditions, keeping its name and place. */
    update: (store: Store, id: string, group: unknown): OpResult<G> =>
      write(store, (list) => {
        if (!valid(group)) return { error: 'invalid' };
        if (!list.some((s) => s.id === id)) return { error: 'missing' };
        const same = sameAs(list, group, id);
        if (same) return { error: 'duplicate', name: same.name };
        return list.map((s) => (s.id === id ? { ...s, group: structuredClone(group) } : s));
      }),
    rename: (store: Store, id: string, name: string): OpResult<G> =>
      write(store, (list) => {
        if (!list.some((s) => s.id === id)) return { error: 'missing' };
        const bad = nameProblem(name, list, id);
        if (bad) return { error: bad };
        return list.map((s) => (s.id === id ? { ...s, name: cleanName(name) } : s));
      }),
    remove: (store: Store, id: string): OpResult<G> =>
      write(store, (list) =>
        list.some((s) => s.id === id) ? list.filter((s) => s.id !== id) : { error: 'missing' },
      ),
  };
}
