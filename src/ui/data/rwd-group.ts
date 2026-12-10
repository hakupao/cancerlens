'use client';

/**
 * The cohort's current group (D78, design §5.3): its own localStorage key, `cl-rwd-group`, never
 * the trial's `cl-group`. A trial group names the trial's fields, which the cohort does not have,
 * so the two are never shared: neither store reads nor writes the other's key.
 *
 * A group is `{ v: 1, where }`: conditions on the cohort's fields (spec/rwd-fields.json), always
 * on every patient of the cohort (the registry's one population, `ALL`, is added only where the
 * engine is called, `engineGroup`). Stored as `{ state: { group }, version: 1 }`. A stored value
 * is read strictly: anything else (not JSON, another envelope or version, a group with any other
 * key, such as a trial group with its `population`, or one the engine rejects) is ignored and the
 * group is every patient. An ignored value is left in storage as it is: the store writes only
 * when the reader applies or restores a group (Step 44c), never when it reads. Applying or
 * restoring replaces such a value: the reader chose a new group.
 */
import { create } from 'zustand';
import { validate, type Condition } from '../../engine/query/index.ts';
import { RWD_FIELDS, RWD_POPULATION } from '../../engine/rwd-fields.ts';

export const RWD_GROUP_STORAGE_KEY = 'cl-rwd-group';
export const RWD_GROUP_STORAGE_VERSION = 1;

/** A cohort group: conditions on every patient of the cohort. */
export interface RwdGroup {
  v: 1;
  where: Condition;
}
/** Every patient of the cohort: no condition. */
export const RWD_ALL: RwdGroup = Object.freeze({
  v: 1,
  where: Object.freeze({ and: Object.freeze([]) as unknown as Condition[] }),
}) as RwdGroup;

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const onlyKeys = (o: Record<string, unknown>, keys: string[]) =>
  Object.keys(o).length === keys.length && keys.every((k) => k in o);

/** The group the engine evaluates: the cohort's one population and the conditions. Not typed as
 * the trial's `Group` (whose population is one of the trial's four): the engine reads any input
 * and checks the population against the registry it is given (spec/rwd-fields.json). */
export interface RwdEngineGroup {
  v: unknown;
  population: typeof RWD_POPULATION;
  where: unknown;
}
export const engineGroup = (g: { v: unknown; where: unknown }): RwdEngineGroup => ({
  v: g.v,
  population: RWD_POPULATION,
  where: g.where,
});

/** A cohort group the engine accepts, or null: exactly `{ v: 1, where }` (no population). */
export function asRwdGroup(g: unknown): RwdGroup | null {
  if (!isObj(g) || !onlyKeys(g, ['v', 'where']) || g.v !== 1) return null;
  const group = g as unknown as RwdGroup;
  return validate(engineGroup(group), RWD_FIELDS).length === 0 ? group : null;
}

/** Whether a group is every patient (no condition). */
export const isRwdAll = (g: RwdGroup): boolean => {
  const w = g.where as unknown;
  return isObj(w) && onlyKeys(w, ['and']) && Array.isArray(w.and) && w.and.length === 0;
};

/** The group of a stored value, or null when this version cannot read it (see the header). */
export function readRwdGroup(raw: string | null): RwdGroup | null {
  if (raw === null) return null;
  let p: unknown;
  try {
    p = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(p) || !onlyKeys(p, ['state', 'version'])) return null;
  if (p.version !== RWD_GROUP_STORAGE_VERSION) return null;
  const state = p.state;
  if (!isObj(state) || !onlyKeys(state, ['group'])) return null;
  const g = asRwdGroup(state.group);
  return g && isRwdAll(g) ? RWD_ALL : g;
}

/** The stored form of a group. */
export const storedRwdGroup = (g: RwdGroup): string =>
  JSON.stringify({ state: { group: g }, version: RWD_GROUP_STORAGE_VERSION });

function write(g: RwdGroup) {
  try {
    localStorage.setItem(RWD_GROUP_STORAGE_KEY, storedRwdGroup(g));
  } catch {
    // storage unavailable or full: the group lasts for this page load
  }
}

interface RwdGroupState {
  group: RwdGroup;
  /** Make a group current and store it. False (nothing changes) when the engine rejects it. */
  setGroup: (g: unknown) => boolean;
  /** Every patient again (stored). */
  resetGroup: () => void;
}

export const useRwdGroup = create<RwdGroupState>()((set) => ({
  group: RWD_ALL,
  setGroup: (g) => {
    const ok = asRwdGroup(g);
    if (!ok) return false;
    const group = isRwdAll(ok) ? RWD_ALL : ok;
    write(group);
    set({ group });
    return true;
  },
  resetGroup: () => {
    write(RWD_ALL);
    set({ group: RWD_ALL });
  },
}));

const readStored = () => {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(RWD_GROUP_STORAGE_KEY);
  } catch {
    // storage unavailable: every patient
  }
  return readRwdGroup(raw) ?? RWD_ALL;
};

let read = false;
/** Read the stored cohort group once per page load (after mount, so the exported HTML and the
 * first client render agree), follow another tab's writes (the `storage` event), and give the
 * console and the tests `cancerlens.rwdGroup` (`get`, `set`, `reset`). */
export function startRwdGroup(): void {
  if (read) return;
  read = true;
  useRwdGroup.setState({ group: readStored() });
  window.addEventListener('storage', (e) => {
    if (e.key === RWD_GROUP_STORAGE_KEY || e.key === null)
      useRwdGroup.setState({ group: readStored() });
  });
  const w = window as unknown as { cancerlens?: Record<string, unknown> };
  const { setGroup, resetGroup } = useRwdGroup.getState();
  w.cancerlens = {
    ...w.cancerlens,
    rwdGroup: { get: () => useRwdGroup.getState().group, set: setGroup, reset: resetGroup },
  };
}
