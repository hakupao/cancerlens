/**
 * A versioned list kept in one localStorage key, `{ "version": n, "<items>": [...] }`: the
 * reading, checking and writing shared by the saved groups (`explore/savedList.ts`) and the
 * dashboard (`builder/dashboard.ts`). Pure but for the storage passed in; nothing here throws.
 *
 * - Reading: a value that is not JSON, has another version or another shape (other top-level
 *   keys) is discarded as a whole (the key is removed); an entry that is not valid on its own
 *   (the caller's check, which also sees the entries kept before it) or past the maximum is
 *   dropped and the others kept, and the cleaned list is written back.
 * - Writing: every change reads the stored list again first, so a change made in another tab in
 *   the meantime is kept. A failed write (storage unavailable, quota exceeded) changes nothing.
 */

/** The storage the list lives in; any call may throw. */
export interface Store {
  get: () => string | null;
  set: (value: string) => void;
  remove: () => void;
}

/** `localStorage` under one key; the getter itself may throw (blocked storage). */
export const localStore = (key: string): Store => ({
  get: () => window.localStorage.getItem(key),
  set: (v) => window.localStorage.setItem(key, v),
  remove: () => window.localStorage.removeItem(key),
});

/** What reading found wrong: nothing, the whole value (discarded), or some entries (dropped). */
export type Problem = null | { kind: 'discarded' } | { kind: 'dropped'; count: number };

export type Failure = 'unavailable' | 'quota';

export interface ListSpec<T> {
  version: number;
  /** The key of the list in the stored object (`groups`, `tiles`). */
  items: string;
  max: number;
  /** The entry as kept, or null when it is not valid next to the entries kept before it. */
  entry: (e: unknown, kept: readonly T[]) => T | null;
}

type Obj = Record<string, unknown>;
export const isObj = (x: unknown): x is Obj =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
export const exactKeys = (o: Obj, keys: string[]) =>
  Object.keys(o).length === keys.length &&
  keys.every((k) => Object.prototype.hasOwnProperty.call(o, k));

/** The stored list in a value, and what was wrong with it. Never throws. */
export function parseList<T>(
  spec: ListSpec<T>,
  raw: string | null,
): { list: T[]; problem: Problem } {
  if (raw === null) return { list: [], problem: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { list: [], problem: { kind: 'discarded' } };
  }
  if (
    !isObj(parsed) ||
    !exactKeys(parsed, ['version', spec.items]) ||
    parsed['version'] !== spec.version ||
    !Array.isArray(parsed[spec.items])
  )
    return { list: [], problem: { kind: 'discarded' } };
  const list: T[] = [];
  let dropped = 0;
  for (const e of parsed[spec.items] as unknown[]) {
    let ok: T | null = null;
    try {
      ok = list.length < spec.max ? spec.entry(e, list) : null;
    } catch {
      ok = null;
    }
    if (ok !== null) list.push(ok);
    else dropped++;
  }
  return { list, problem: dropped ? { kind: 'dropped', count: dropped } : null };
}

export const serializeList = <T>(spec: ListSpec<T>, list: readonly T[]) =>
  JSON.stringify({ version: spec.version, [spec.items]: list });

/** Read the list from the store. A discarded value is removed and a list with dropped entries
 * written back cleaned (both best effort). `failure`: the store could not be read at all. */
export function loadList<T>(
  spec: ListSpec<T>,
  store: Store,
  /** false: report what is wrong but leave the stored value as it is (a page that only shows
   * whether a chart is there; the page of the list itself cleans it and says so). */
  clean = true,
): { list: T[]; problem: Problem; failure: Failure | null } {
  let raw: string | null;
  try {
    raw = store.get();
  } catch {
    return { list: [], problem: null, failure: 'unavailable' };
  }
  const r = parseList(spec, raw);
  if (!clean) return { ...r, failure: null };
  try {
    if (r.problem?.kind === 'discarded') store.remove();
    else if (r.problem?.kind === 'dropped') store.set(serializeList(spec, r.list));
  } catch {
    // the cleaned list stays in memory; the next successful write stores it
  }
  return { ...r, failure: null };
}

export const isQuota = (e: unknown) =>
  e instanceof Error &&
  (e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    (e as { code?: unknown }).code === 22 ||
    (e as { code?: unknown }).code === 1014);

export type WriteResult<T, E extends string, X extends object = object> =
  { ok: true; list: T[] } | ({ ok: false; list: T[]; error: E | Failure } & Partial<X>);

/** Read, change, write. `change` returns the new list or an error (with any extra details). */
export function writeList<T, E extends string, X extends object = object>(
  spec: ListSpec<T>,
  store: Store,
  change: (list: T[]) => T[] | ({ error: E } & Partial<X>),
): WriteResult<T, E, X> {
  const now = loadList(spec, store);
  if (now.failure) return { ok: false, list: now.list, error: now.failure } as WriteResult<T, E, X>;
  const next = change(now.list);
  if (!Array.isArray(next)) return { ok: false, list: now.list, ...next } as WriteResult<T, E, X>;
  try {
    store.set(serializeList(spec, next));
  } catch (e) {
    return {
      ok: false,
      list: now.list,
      error: isQuota(e) ? 'quota' : 'unavailable',
    } as WriteResult<T, E, X>;
  }
  return { ok: true, list: next };
}
