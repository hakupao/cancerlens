'use client';

/**
 * The views of the site: every chart tile registers itself here with its name and its request.
 * The Inspector reads this registry: the original and the current request, the result and the
 * timing of each stage.
 *
 * A view stores its request **without** `group`. The group is the site's one current group, put
 * in by `compose` when the request runs; an edited request cannot carry a group of its own
 * (`stripGroup`), so every view on every page counts the same patients. Two views of the analysis
 * page say otherwise in their definition (`scope`): the CONSORT diagram describes the whole study,
 * and the Kaplan-Meier curves and the comparison of a subgroup chosen on the forest plot run with
 * the current group and that subgroup. The Inspector shows that group.
 *
 * Edits live in memory only: a reload restores the original requests.
 */
import { create } from 'zustand';
import type { RunResult } from '../../engine/aggregate/index.ts';
import type { Group } from '../../engine/query/index.ts';
import type { ViewKind } from '../charts/build/index.ts';
import type { PageKey } from '../shell/pages.ts';

/** A request without its group. */
export type Body = Record<string, unknown>;

export interface ViewDef {
  id: string;
  page: PageKey;
  kind: ViewKind;
  /** The view's name in the language shown (tile title). */
  title: string;
  original: Body;
  /** The group this view runs with when it is not the site's current group: the whole study
   * (`study`, the CONSORT diagram), the current group and a subgroup (`subgroup`), or the current
   * group's conditions in the safety population (`safety`, the adverse event views). */
  scope?: { group: Group; kind: 'study' | 'subgroup' | 'safety' } | null;
  /** Further requests the view runs with the same group, shown read-only in the Inspector. */
  related?: Body[];
  /** A view drawn from the data in the browser, with no engine request (the response section's
   * waterfall, spider and swimmer, like the data page's Timeline): the Inspector says so and shows
   * the current group, the variables read and the rows drawn, and nothing to edit or run.
   * `group`: the group it is drawn for when it is not the trial's current group (the cohort's
   * views, which count the cohort's own group); `cohort`: a view of the cohort's data, wherever
   * it is shown (its pages, the dashboard), whose variables are the cohort's. */
  data?: { fields: string[]; rows: number; group?: unknown; cohort?: true };
}

/** Milliseconds per stage of the last run of a view. */
export interface ViewTiming {
  validate: number;
  compute: number;
  convert: number | null;
  draw: number | null;
}
export interface ViewRun {
  request: Record<string, unknown>;
  result: RunResult;
  timing: ViewTiming;
}

export type InspectorTab = 'request' | 'result' | 'performance' | 'lineage';

interface ViewsState {
  defs: Record<string, ViewDef>;
  /** Registration order (the order of the tiles on the page). */
  order: string[];
  edits: Record<string, Body>;
  runs: Record<string, ViewRun>;
  selected: string | null;
  tab: InspectorTab;
  register: (def: ViewDef) => void;
  unregister: (id: string) => void;
  /** Replace a view's original request (a page control such as PFS / OS); clears its edit. */
  setOriginal: (id: string, body: Body) => void;
  edit: (id: string, body: Body) => void;
  restore: (id: string) => void;
  select: (id: string | null) => void;
  setTab: (tab: InspectorTab) => void;
  setRun: (id: string, run: ViewRun) => void;
  setRender: (id: string, convert: number, draw: number | null) => void;
}

/** The request without a `group` key, and whether it had one. */
export function stripGroup(body: Body): { body: Body; hadGroup: boolean } {
  const hadGroup = Object.prototype.hasOwnProperty.call(body, 'group');
  if (!hadGroup) return { body, hadGroup };
  const rest: Body = {};
  for (const k of Object.keys(body)) if (k !== 'group') rest[k] = body[k];
  return { body: rest, hadGroup };
}

/** The request that runs: the body with the site's current group, keys in protocol order
 * (v, type, group, then the rest as written). */
export function compose(body: Body, group: Group): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if ('v' in body) out['v'] = body['v'];
  if ('type' in body) out['type'] = body['type'];
  out['group'] = group;
  for (const k of Object.keys(body))
    if (k !== 'v' && k !== 'type' && k !== 'group') out[k] = body[k];
  return out;
}

export const useViews = create<ViewsState>()((set) => ({
  defs: {},
  order: [],
  edits: {},
  runs: {},
  selected: null,
  tab: 'request',
  register: (def) =>
    set((s) => ({
      defs: { ...s.defs, [def.id]: def },
      order: s.order.includes(def.id) ? s.order : [...s.order, def.id],
    })),
  unregister: (id) =>
    set((s) => {
      const defs = { ...s.defs };
      delete defs[id];
      const runs = { ...s.runs };
      delete runs[id];
      return { defs, runs, order: s.order.filter((x) => x !== id) };
    }),
  setOriginal: (id, body) =>
    set((s) => {
      const def = s.defs[id];
      if (!def) return {};
      const edits = { ...s.edits };
      delete edits[id];
      return { defs: { ...s.defs, [id]: { ...def, original: stripGroup(body).body } }, edits };
    }),
  edit: (id, body) => set((s) => ({ edits: { ...s.edits, [id]: stripGroup(body).body } })),
  restore: (id) =>
    set((s) => {
      const edits = { ...s.edits };
      delete edits[id];
      return { edits };
    }),
  select: (id) => set({ selected: id }),
  setTab: (tab) => set({ tab }),
  setRun: (id, run) => set((s) => ({ runs: { ...s.runs, [id]: run } })),
  setRender: (id, convert, draw) =>
    set((s) => {
      const run = s.runs[id];
      if (!run) return {};
      return { runs: { ...s.runs, [id]: { ...run, timing: { ...run.timing, convert, draw } } } };
    }),
}));

/** The views of one page, in registration order. */
export function viewsOf(s: Pick<ViewsState, 'defs' | 'order'>, page: PageKey): ViewDef[] {
  return s.order.map((id) => s.defs[id]).filter((d): d is ViewDef => !!d && d.page === page);
}
