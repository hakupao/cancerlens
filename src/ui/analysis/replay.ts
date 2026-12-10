/**
 * The data of the analysis page's data-maturity replay (data-spec §5.0 replay; the frames come
 * from `data/replay.ts`, computed in a Web Worker). A frame is the published synthetic data cut
 * back to an earlier cut-off and run through the same SDTM and ADaM steps: ADSL of the patients
 * randomized by then and ADTTE. Each frame is indexed as the published data are (`prepare`) and
 * runs the analysis page's own `km` and `tte` requests with the current group, so the last frame
 * gives the numbers of the page's Kaplan-Meier and comparison tiles.
 *
 * The group's conditions are evaluated on each frame's own data: a patient randomized after a
 * cut-off is not in that frame, and a flag such as a death is the one known at the cut-off. A
 * group that reads data a frame does not hold (adverse events, responses, the genomic panel, …)
 * cannot be replayed (`outsideFields`): the engine would read those data as empty and count no
 * one, so the tile says so instead. Pure: no DOM.
 */
import type { KmResult, TteResult } from '../../engine/analysis/index.ts';
import { run } from '../../engine/aggregate/index.ts';
import type { Catalog, Group, Prepared } from '../../engine/query/index.ts';
import { prepare } from '../../engine/query/index.ts';
import type { Row } from '../../pipeline/adam/types.ts';
import { fieldsOf } from '../group/edit.ts';
import { kmBody, tteBody } from '../pages/requests.ts';
import { compose } from '../views/registry.ts';

/** The replay's cut-offs (spec/adam.json `replay.cutoffs`, checked by a unit test, so the page
 * does not load the specification); the last is the published cut-off. */
export const REPLAY_DATES = [
  '2023-06-05',
  '2023-09-05',
  '2023-12-05',
  '2024-03-05',
  '2024-06-05',
  '2024-09-05',
  '2024-12-05',
] as const;
export const REPLAY_LAST: string = REPLAY_DATES[REPLAY_DATES.length - 1]!;

export type ReplayEp = 'PFS' | 'OS';

/** The datasets a frame holds. */
export const FRAME_DATASETS: ReadonlySet<string> = new Set(['ADSL', 'ADTTE']);

/** A frame as the worker sends it (`pipeline/replay.ts` ReplayFrame). */
export interface FrameRows {
  cutoff: string;
  adsl: readonly Row[];
  adtte: readonly Row[];
}

const indexed = new WeakMap<FrameRows, Prepared>();
/** The frame indexed for the engine, once per frame. */
export function framePrepared(frame: FrameRows): Prepared {
  let p = indexed.get(frame);
  if (!p) {
    p = prepare({ datasets: { ADSL: [...frame.adsl], ADTTE: [...frame.adtte] } });
    indexed.set(frame, p);
  }
  return p;
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

function existsOf(node: unknown, out: Set<string>): Set<string> {
  if (!isObj(node)) return out;
  if (typeof node['exists'] === 'string') out.add(node['exists']);
  for (const k of ['and', 'or'] as const) {
    const list = node[k];
    if (Array.isArray(list)) for (const c of list) existsOf(c, out);
  }
  if ('not' in node) existsOf(node['not'], out);
  if ('where' in node) existsOf(node['where'], out);
  return out;
}

/** What a group reads that a frame does not hold: its fields (ids) whose values come from
 * another dataset than ADSL or ADTTE (a derived field: the dataset it is derived from), and the
 * datasets of its `exists` conditions; sorted, [] when the group can be replayed. */
export function outsideFields(group: Group, catalog: Catalog): string[] {
  const out = new Set<string>();
  for (const id of fieldsOf(group.where)) {
    const f = catalog.fields.get(id);
    const dataset = f?.derived ? f.derived.from.dataset : (f?.table ?? catalog.subjectDataset);
    if (!f || !FRAME_DATASETS.has(dataset)) out.add(id);
  }
  for (const d of existsOf(group.where, new Set())) if (!FRAME_DATASETS.has(d)) out.add(d);
  return [...out].sort();
}

export interface FrameRun {
  km: KmResult;
  tte: TteResult;
}

/** The page's Kaplan-Meier (by planned arm) and stratified comparison of one endpoint for the
 * group, on one frame. Throws if the engine rejects a request (it never should). */
export function frameRun(p: Prepared, group: Group, ep: ReplayEp): FrameRun {
  const km = run(p, compose(kmBody(ep), group));
  const tte = run(p, compose(tteBody(ep, true), group));
  if (!km.ok || km.type !== 'km') throw new Error(`replay: km ${JSON.stringify(km)}`);
  if (!tte.ok || tte.type !== 'tte') throw new Error(`replay: tte ${JSON.stringify(tte)}`);
  return { km: km as KmResult, tte: tte as TteResult };
}

/** The longest time of an endpoint in the published data (days): the curves' x axis is the same
 * in every frame, so a frame shows how far the follow-up had reached. */
export function lastTime(adtte: readonly Row[], ep: ReplayEp): number {
  let last = 0;
  for (const r of adtte) {
    const v = r['AVAL'];
    if (r['PARAMCD'] === ep && typeof v === 'number' && Number.isFinite(v))
      last = Math.max(last, v);
  }
  return last;
}

export interface TrendArm {
  key: string;
  n: number;
  events: number;
  /** Median (days); null when not reached. */
  median: number | null;
}

/** One cut-off of the trend: the comparison as it stood then. */
export interface TrendPoint {
  cutoff: string;
  /** Patients analysed (both arms). */
  n: number;
  events: number;
  /** The arms with patients, in the engine's order. */
  arms: TrendArm[];
  hr: { estimate: number; lower: number; upper: number } | null;
  p: number | null;
  /** Why there is no ratio (the comparison's or the Cox fit's status), or null. */
  status: string | null;
  strata: number | null;
}

/** The comparison of one frame as a point of the trend. */
export function trendPoint(cutoff: string, tte: TteResult): TrendPoint {
  const arms = tte.arms
    .filter((a) => !a.missing && a.n > 0)
    .map((a) => ({ key: String(a.key), n: a.n, events: a.events, median: a.median.t }));
  const h = tte.hr;
  const hr =
    h && h.estimate !== null && h.lower !== null && h.upper !== null
      ? { estimate: h.estimate, lower: h.lower, upper: h.upper }
      : null;
  const status =
    tte.status !== 'ok'
      ? tte.status
      : tte.cox && tte.cox.status !== 'ok'
        ? tte.cox.status
        : hr === null
          ? 'empty'
          : null;
  return {
    cutoff,
    n: arms.reduce((s, a) => s + a.n, 0),
    events: arms.reduce((s, a) => s + a.events, 0),
    arms,
    hr,
    p: tte.logRank?.p ?? null,
    status,
    strata: tte.strata,
  };
}

/** The place of a cut-off among REPLAY_DATES, or -1. */
export const dateIndex = (c: string): number => (REPLAY_DATES as readonly string[]).indexOf(c);

/** The order in which the other frames are fetched: nearest to the reader's first. */
export function fetchOrder(current: string): string[] {
  const i = Math.max(0, dateIndex(current));
  return REPLAY_DATES.map((c, j) => ({ c, d: Math.abs(j - i), j }))
    .filter((x) => x.j !== i)
    .sort((a, b) => a.d - b.d || b.j - a.j)
    .map((x) => x.c);
}
