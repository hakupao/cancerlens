'use client';

/**
 * The patients of the cohort's current group, for the cohort's pages: the analysis datasets
 * indexed once (`prepare` with the cohort's registry), the group evaluated by the engine, and
 * its size given to the strip (`rwd-state.ts` `groupCount`, which the shell reads without
 * loading any of this). Imported by the cohort's pages only.
 */
import { useEffect, useMemo } from 'react';
import { evaluate, prepare, type Prepared } from '../../engine/query/index.ts';
import { RWD_FIELDS } from '../../engine/rwd-fields.ts';
import type { RwdAnl } from '../../pipeline/rwd/analysis.ts';
import { engineGroup, isRwdAll, useRwdGroup, type RwdGroup } from './rwd-group';
import { useRwd } from './rwd-state';

const PREPARED = new WeakMap<RwdAnl, Prepared>();
/** The cohort's analysis datasets indexed for the engine (once per data). */
export function preparedOf(anl: RwdAnl): Prepared {
  let p = PREPARED.get(anl);
  if (!p) PREPARED.set(anl, (p = prepare(anl, RWD_FIELDS)));
  return p;
}

export interface RwdSelection {
  group: RwdGroup;
  /** Every patient of the cohort. */
  all: boolean;
  /** USUBJIDs of the group (null: every patient). */
  subjects: ReadonlySet<string> | null;
  /** Patients of the group and of the cohort. */
  count: number;
  base: number;
  /** The engine refused the group (it was checked when read, so this should not happen): the
   * pages say so instead of counting every patient. */
  failed: boolean;
}

function select(anl: RwdAnl, group: RwdGroup): RwdSelection {
  const base = anl.datasets.ADSL.length;
  if (isRwdAll(group))
    return { group, all: true, subjects: null, count: base, base, failed: false };
  const r = evaluate(preparedOf(anl), engineGroup(group));
  // a stored group is checked when it is read, so a refusal should not happen; if it does,
  // the pages show an error, never every patient under another group's name
  if (!r.ok) {
    console.warn('cohort group refused by the engine', r.errors);
    return { group, all: false, subjects: new Set(), count: 0, base, failed: true };
  }
  return {
    group,
    all: false,
    subjects: new Set(r.subjects),
    count: r.count,
    base,
    failed: false,
  };
}

const SELECTED = new WeakMap<RwdAnl, WeakMap<RwdGroup, RwdSelection>>();
/** The selection of a group in the data, evaluated once: every view that asks for the same group
 * (the dashboard's cohort tiles, each with its own hook) gets the same object, so the models
 * computed from it (`rwd/models.ts`) are computed once too. */
function selectionOf(anl: RwdAnl, group: RwdGroup): RwdSelection {
  let m = SELECTED.get(anl);
  if (!m) SELECTED.set(anl, (m = new WeakMap()));
  let s = m.get(group);
  if (!s) m.set(group, (s = select(anl, group)));
  return s;
}

/** The current group's patients once the data is there (null before). */
export function useRwdSelection(): RwdSelection | null {
  const anl = useRwd((s) => s.anl);
  const group = useRwdGroup((s) => s.group);
  const selection = useMemo<RwdSelection | null>(
    () => (anl ? selectionOf(anl, group) : null),
    [anl, group],
  );
  const count = selection && !selection.failed ? selection.count : null;
  useEffect(() => {
    useRwd.setState({ groupCount: count });
  }, [count]);
  return selection;
}
