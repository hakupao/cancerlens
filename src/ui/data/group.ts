'use client';

/**
 * The current group: one for the whole site, kept in localStorage. What is read back must pass
 * the engine's `validate` and carry the current storage version; anything else is removed and
 * the group falls back to the default (all randomized patients, no condition).
 */
import { useMemo } from 'react';
import { create } from 'zustand';
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware';
import { canonicalize, evaluate, validate, type Group } from '../../engine/query/index.ts';
import { useData } from './store.ts';

export const GROUP_STORAGE_KEY = 'cl-group';
/** Version of the stored envelope; a different version is reset, not migrated. */
export const GROUP_STORAGE_VERSION = 1;
/** A deep-frozen copy: the store never shares an object a caller can still change. */
export function frozenCopy<T>(value: T): T {
  const freeze = (v: unknown): void => {
    if (typeof v !== 'object' || v === null || Object.isFrozen(v)) return;
    Object.freeze(v);
    for (const k of Object.keys(v)) freeze((v as Record<string, unknown>)[k]);
  };
  const copy = structuredClone(value);
  freeze(copy);
  return copy;
}

export const DEFAULT_GROUP: Group = frozenCopy<Group>({
  v: 1,
  population: 'ITT',
  where: { and: [] },
});

const canon = (g: unknown) => {
  const r = canonicalize(g);
  return r.ok ? r.key : null;
};
const DEFAULT_KEY = canon(DEFAULT_GROUP);
/** True when a group is not the default one (written another way counts as the default). */
export function isCustomGroup(group: Group): boolean {
  return canon(group) !== DEFAULT_KEY;
}

interface Persisted {
  group: Group;
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const onlyKeys = (o: Record<string, unknown>, keys: string[]) =>
  Object.keys(o).every((k) => keys.includes(k)) && keys.every((k) => k in o);

/** The group in a stored value, or null when the value must be discarded: not JSON, another
 * version, an unknown key, or a group the engine rejects. */
export function readStoredGroup(raw: string | null): Group | null {
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(parsed) || !onlyKeys(parsed, ['state', 'version'])) return null;
  if (parsed.version !== GROUP_STORAGE_VERSION) return null;
  const state = parsed.state;
  if (!isObj(state) || !onlyKeys(state, ['group'])) return null;
  if (validate(state.group).length > 0) return null;
  return frozenCopy(state.group as Group);
}

const storage: PersistStorage<Persisted> = {
  getItem: (name) => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(name);
    } catch {
      return null;
    }
    const group = readStoredGroup(raw);
    if (group) return { state: { group }, version: GROUP_STORAGE_VERSION };
    if (raw !== null) {
      try {
        localStorage.removeItem(name);
      } catch {
        // storage unavailable: nothing to clear
      }
    }
    return null;
  },
  setItem: (name, value: StorageValue<Persisted>) => {
    try {
      localStorage.setItem(name, JSON.stringify(value));
    } catch {
      // private mode or full storage: the group lasts for this page load only
    }
  },
  removeItem: (name) => {
    try {
      localStorage.removeItem(name);
    } catch {
      // storage unavailable
    }
  },
};

interface GroupState extends Persisted {
  /** Set the current group. Returns false (and changes nothing) when the engine rejects it. */
  setGroup: (group: unknown) => boolean;
  resetGroup: () => void;
}

export const useGroup = create<GroupState>()(
  persist(
    (set) => ({
      group: DEFAULT_GROUP,
      setGroup: (group) => {
        if (validate(group).length > 0) return false;
        let copy: Group;
        try {
          copy = frozenCopy(group as Group);
        } catch {
          return false; // not cloneable (a function, a DOM node, ...): not a group either
        }
        set({ group: copy });
        return true;
      },
      resetGroup: () => set({ group: DEFAULT_GROUP }),
    }),
    {
      name: GROUP_STORAGE_KEY,
      version: GROUP_STORAGE_VERSION,
      storage,
      partialize: (s) => ({ group: s.group }),
      // Read after mount (startGroup), so the static HTML and the first client render agree.
      skipHydration: true,
    },
  ),
);

/** `data-group="custom"` on <html> when the current group is not the default one. The head
 * script (`group/boot.ts`) writes it before the first paint from the stored value, so the pages
 * with the current-group notice keep its room until the notice is drawn (D59 ①). Written again
 * at the store's first read (a stale or invalid stored value loses it), at every change of the
 * group and after a language switch, which re-renders <html> without it (`restoreGroupMark`). */
function markGroup(): void {
  const html = document.documentElement;
  if (isCustomGroup(useGroup.getState().group)) html.setAttribute('data-group', 'custom');
  else html.removeAttribute('data-group');
}

let hydrated = false;
/** Read the stored group once per page load. */
export function startGroup(): void {
  if (hydrated) return;
  hydrated = true;
  useGroup.subscribe(markGroup);
  void useGroup.persist.rehydrate();
  markGroup();
}

/** The mark again after a language switch (the shell calls it); before the store's first read
 * the head script's mark stands. */
export function restoreGroupMark(): void {
  if (hydrated) markGroup();
}

/** Patients in the whole study (the default group) and in the current group, from the engine;
 * null while the data is loading. */
export function useGroupCounts(): { all: number; current: number } | null {
  const prepared = useData((s) => s.prepared);
  const group = useGroup((s) => s.group);
  return useMemo(() => {
    if (!prepared) return null;
    const all = evaluate(prepared, DEFAULT_GROUP);
    const cur = evaluate(prepared, group);
    if (!all.ok) return null;
    return { all: all.count, current: cur.ok ? cur.count : all.count };
  }, [prepared, group]);
}
