/**
 * Saved groups: named groups kept in localStorage under `cl-saved-groups`, for the explore page
 * only (pure but for the storage passed in). Nothing here throws.
 *
 * Stored value: `{ "version": 1, "groups": [{ "id", "name", "group" }, ...] }`.
 * - Reading: a value that is not JSON, has another version or another shape is discarded as a
 *   whole (the key is removed); an entry that is not valid on its own (a group the engine rejects,
 *   a missing or bad id or name, an id or a name used by an earlier entry, past the 50th) is
 *   dropped and the others kept, and the cleaned list is written back.
 * - Writing: every change reads the stored list again first, so a change made in another tab in
 *   the meantime is kept. A failed write (storage unavailable, quota exceeded) changes nothing.
 * - Names: surrounding white space removed, 1 to 80 characters (code points), unique without
 *   regard to case. A group already saved (same canonical form) is not saved a second time.
 */
import { canonicalize, validate, type Group } from '../../engine/query/index.ts';

export const SAVED_KEY = 'cl-saved-groups';
export const SAVED_VERSION = 1;
export const SAVED_MAX = 50;
export const NAME_MAX = 80;

export interface Saved {
  id: string;
  name: string;
  group: Group;
}

/** What reading found wrong: nothing, the whole value (discarded), or some entries (dropped). */
export type Problem = null | { kind: 'discarded' } | { kind: 'dropped'; count: number };

/** The storage the list lives in; any call may throw. */
export interface Store {
  get: () => string | null;
  set: (value: string) => void;
  remove: () => void;
}

/** `localStorage` under `cl-saved-groups`; the getter itself may throw (blocked storage). */
export const LOCAL_STORE: Store = {
  get: () => window.localStorage.getItem(SAVED_KEY),
  set: (v) => window.localStorage.setItem(SAVED_KEY, v),
  remove: () => window.localStorage.removeItem(SAVED_KEY),
};

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const exactKeys = (o: Obj, keys: string[]) =>
  Object.keys(o).length === keys.length &&
  keys.every((k) => Object.prototype.hasOwnProperty.call(o, k));

/** A name as stored: trimmed. */
export const cleanName = (name: string) => name.trim();
const fold = (name: string) => cleanName(name).toLowerCase();
const length = (s: string) => [...s].length;

export type NameProblem = 'nameEmpty' | 'nameLong' | 'nameTaken';

/** What is wrong with a name for a saved group (`exceptId`: the group being renamed). */
export function nameProblem(
  name: string,
  list: readonly Saved[],
  exceptId?: string,
): NameProblem | null {
  const n = cleanName(name);
  if (length(n) === 0) return 'nameEmpty';
  if (length(n) > NAME_MAX) return 'nameLong';
  const f = fold(n);
  if (list.some((s) => s.id !== exceptId && fold(s.name) === f)) return 'nameTaken';
  return null;
}

/** The canonical form of a group ('' when it is not valid). */
export function keyOf(group: unknown): string {
  const r = canonicalize(group);
  return r.ok ? r.key : '';
}

/** The stored list in a value, and what was wrong with it. Never throws. */
export function parseSaved(raw: string | null): { list: Saved[]; problem: Problem } {
  if (raw === null) return { list: [], problem: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { list: [], problem: { kind: 'discarded' } };
  }
  if (
    !isObj(parsed) ||
    !exactKeys(parsed, ['version', 'groups']) ||
    parsed['version'] !== SAVED_VERSION ||
    !Array.isArray(parsed['groups'])
  )
    return { list: [], problem: { kind: 'discarded' } };
  const list: Saved[] = [];
  let dropped = 0;
  for (const e of parsed['groups'] as unknown[]) {
    const ok =
      list.length < SAVED_MAX &&
      isObj(e) &&
      exactKeys(e, ['id', 'name', 'group']) &&
      typeof e['id'] === 'string' &&
      e['id'].length > 0 &&
      e['id'].length <= 64 &&
      typeof e['name'] === 'string' &&
      e['name'] === cleanName(e['name']) &&
      !list.some((s) => s.id === e['id']) &&
      nameProblem(e['name'], list) === null &&
      validate(e['group']).length === 0;
    if (ok)
      list.push({ id: e['id'] as string, name: e['name'] as string, group: e['group'] as Group });
    else dropped++;
  }
  return { list, problem: dropped ? { kind: 'dropped', count: dropped } : null };
}

export const serialize = (list: readonly Saved[]) =>
  JSON.stringify({ version: SAVED_VERSION, groups: list });

export type Failure = 'unavailable' | 'quota';

/** Read the list from the store. A discarded value is removed and a list with dropped entries
 * written back cleaned (both best effort). `failure`: the store could not be read at all. */
export function loadSaved(store: Store): {
  list: Saved[];
  problem: Problem;
  failure: Failure | null;
} {
  let raw: string | null;
  try {
    raw = store.get();
  } catch {
    return { list: [], problem: null, failure: 'unavailable' };
  }
  const r = parseSaved(raw);
  try {
    if (r.problem?.kind === 'discarded') store.remove();
    else if (r.problem?.kind === 'dropped') store.set(serialize(r.list));
  } catch {
    // the cleaned list stays in memory; the next successful write stores it
  }
  return { ...r, failure: null };
}

const isQuota = (e: unknown) =>
  e instanceof Error &&
  (e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    (e as { code?: unknown }).code === 22 ||
    (e as { code?: unknown }).code === 1014);

export type OpError = Failure | NameProblem | 'full' | 'missing' | 'invalid' | 'duplicate';

export type OpResult =
  | { ok: true; list: Saved[] }
  | {
      ok: false;
      list: Saved[];
      error: OpError;
      /** `duplicate`: the saved group it equals */ name?: string;
    };

/** Read, change, write. `change` returns the new list or an error. */
function write(
  store: Store,
  change: (list: Saved[]) => Saved[] | { error: OpError; name?: string },
): OpResult {
  const now = loadSaved(store);
  if (now.failure) return { ok: false, list: now.list, error: now.failure };
  const next = change(now.list);
  if (!Array.isArray(next)) return { ok: false, list: now.list, ...next };
  try {
    store.set(serialize(next));
  } catch (e) {
    return { ok: false, list: now.list, error: isQuota(e) ? 'quota' : 'unavailable' };
  }
  return { ok: true, list: next };
}

/** The saved group with the same canonical form as `group` (other than `exceptId`). */
export function sameAs(list: readonly Saved[], group: unknown, exceptId?: string): Saved | null {
  const k = keyOf(group);
  if (!k) return null;
  return list.find((s) => s.id !== exceptId && keyOf(s.group) === k) ?? null;
}

/** Save a group under a new name, at the end of the list. */
export function createSaved(store: Store, id: string, name: string, group: unknown): OpResult {
  return write(store, (list) => {
    if (validate(group).length > 0) return { error: 'invalid' };
    const bad = nameProblem(name, list);
    if (bad) return { error: bad };
    if (list.length >= SAVED_MAX) return { error: 'full' };
    const same = sameAs(list, group);
    if (same) return { error: 'duplicate', name: same.name };
    if (list.some((s) => s.id === id)) return { error: 'invalid' };
    return [...list, { id, name: cleanName(name), group: structuredClone(group) as Group }];
  });
}

/** Replace a saved group's conditions, keeping its name and place. */
export function updateSaved(store: Store, id: string, group: unknown): OpResult {
  return write(store, (list) => {
    if (validate(group).length > 0) return { error: 'invalid' };
    if (!list.some((s) => s.id === id)) return { error: 'missing' };
    const same = sameAs(list, group, id);
    if (same) return { error: 'duplicate', name: same.name };
    return list.map((s) => (s.id === id ? { ...s, group: structuredClone(group) as Group } : s));
  });
}

export function renameSaved(store: Store, id: string, name: string): OpResult {
  return write(store, (list) => {
    if (!list.some((s) => s.id === id)) return { error: 'missing' };
    const bad = nameProblem(name, list, id);
    if (bad) return { error: bad };
    return list.map((s) => (s.id === id ? { ...s, name: cleanName(name) } : s));
  });
}

export function removeSaved(store: Store, id: string): OpResult {
  return write(store, (list) =>
    list.some((s) => s.id === id) ? list.filter((s) => s.id !== id) : { error: 'missing' },
  );
}
