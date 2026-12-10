'use client';

/**
 * The cohort's current group (D78, design §5.3): its own localStorage key, `cl-rwd-group`, never
 * the trial's `cl-group`. A trial group names the trial's fields, which the cohort does not have,
 * so the two are never shared: neither store reads nor writes the other's key.
 *
 * This version knows one group, every patient of the cohort (the group builder comes with the
 * cohort's search page). A stored value is read strictly: only that group, in this envelope, is
 * taken; anything else (a trial group, a later version's group) is ignored and the group is every
 * patient. An ignored value is left in storage as it is, so a later version's group survives a
 * visit from this one.
 */
import { create } from 'zustand';

export const RWD_GROUP_STORAGE_KEY = 'cl-rwd-group';
export const RWD_GROUP_STORAGE_VERSION = 1;

/** Every patient of the cohort: no condition. */
export interface RwdGroup {
  v: 1;
  where: { and: [] };
}
export const RWD_ALL: RwdGroup = Object.freeze({
  v: 1,
  where: Object.freeze({ and: Object.freeze([]) as unknown as [] }),
}) as RwdGroup;

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const onlyKeys = (o: Record<string, unknown>, keys: string[]) =>
  Object.keys(o).length === keys.length && keys.every((k) => k in o);

/** The group of a stored value, or null when this version cannot read it: not JSON, another
 * envelope or version, or any group but every patient. */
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
  const g = state.group;
  if (!isObj(g) || !onlyKeys(g, ['v', 'where']) || g.v !== 1) return null;
  const w = g.where;
  if (!isObj(w) || !onlyKeys(w, ['and']) || !Array.isArray(w.and) || w.and.length) return null;
  return RWD_ALL;
}

export const useRwdGroup = create<{ group: RwdGroup }>()(() => ({ group: RWD_ALL }));

let read = false;
/** Read the stored cohort group once per page load (after mount, so the exported HTML and the
 * first client render agree). */
export function startRwdGroup(): void {
  if (read) return;
  read = true;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(RWD_GROUP_STORAGE_KEY);
  } catch {
    // storage unavailable: every patient
  }
  useRwdGroup.setState({ group: readRwdGroup(raw) ?? RWD_ALL });
}
