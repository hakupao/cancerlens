/**
 * The reader's one dashboard: its tiles and their places on the grid, kept in localStorage under
 * `cl-dashboard` (pure but for the storage passed in; nothing here throws). Read again before
 * every write, so a change made in another tab in the meantime is kept.
 *
 * Stored value, version 3 (strict: no other key at the top, in a tile or in a layout entry):
 * `{ "version": 3, "tiles": [...], "layout": [{ "id", "x", "y", "w", "h" }], "held": [...] }`
 * - A tile is a **dataset and a view**: `{ "id", "dataset", "view", ... }`. `dataset` is the data
 *   the tile counts: `trial` (ORVANTA-301) or `rwd` (the OSKELAN-RW cohort, Step 44b, D85). `view`
 *   is what the tile shows; a trial tile:
 *   - `chart`, a chart of the builder: `{ "body", "draw": { "form", "orientation" } }`, a request
 *     without `group` that the builder can make (its address expresses it, `config.ts`); with the
 *     default group it passes the engine's validation, and `draw` is a form `formsFor` allows for
 *     it, with a direction it has (`normalizeDraw`).
 *   - a fixed view, `{ "params" }` with a closed set of parameters per view (`viewParams`): the
 *     Charts page's two examples (`age`, `enrolment`, no parameter) and the Analysis page's views
 *     (`ANALYSIS_VIEWS`). A chart equal to one of the Charts page's examples (the same canonical
 *     request and drawing) is that example, so it takes the example's title (triage 16.1).
 *   - `"pinned": true` (left out when not): the tile is pinned to the top of the grid (below).
 *   A cohort tile is always a fixed view of a cohort page, `{ "params" }` (`cohortParams`), counted
 *   for the cohort's own current group (`cl-rwd-group`), never the trial's: the overview's rwOS by
 *   cancer (`rwSurvival`), patients by cancer (`rwCancers`) and by year (`rwYears`), the
 *   completeness matrix (`rwCompleteness`); the search page's age, stage, ECOG, markers and testing
 *   by year (`rwAge`, `rwStage`, `rwEcog`, `rwMarkers`, `rwTesting`) and the treatment-line flow of
 *   one cancer (`rwFlow`); the endpoints page's rwOS or rwTTNT split by a field or not (`rwKm`) and
 *   the cumulative incidence (`rwCif`, the event of a split's switch; `nextLine` when not split).
 *   Its view names are not the trial's, so a view name says its dataset; a dataset with a view it
 *   does not have (a cohort `chart`) is a later version's kind (held, below).
 *   At most 24 tiles of both datasets together; the same chart, or the same view with the same
 *   parameters, once.
 * - `layout`: one place per tile on a grid of 6 columns (column, row, width in columns, height in
 *   rows; whole numbers), the one layout of the widest grid. Narrower pages derive theirs from it
 *   and never write it. A place that is not valid (out of the grid, under the tile's minimum
 *   size, over a place before it, or missing) is not dropped: its tile is placed again (the first
 *   free place, top to bottom, at its default size). The layout is kept compacted upwards, the
 *   way the grid draws it; a pinned tile is an obstacle that never moves with the others (the
 *   grid's static items), and the pinned tiles sit together from the top left.
 * - `held` (left out when empty): the entries this version cannot read as tiles of any kind it
 *   knows (another dataset, another view; from a later version or another kind of entry), kept as
 *   they were, never shown, at most 24. The Dashboard page says how many and offers to remove
 *   them. A tile of a kind this version knows that is not valid (a request the builder cannot
 *   make, another parameter, a duplicate) is dropped with one sentence, as before.
 * - Versions 1 (`{ "version": 1, "tiles" }`, Step 16) and 2 (`{ "version": 2, "tiles", "layout" }`,
 *   Step 18) are read as version 3: a tile `{ "id", "kind": "aggregate", "body", "draw" }` is a
 *   chart of the trial, `{ "id", "kind": "view", "view", "params" }` a fixed view of the trial;
 *   version 1's tiles are placed in their stored order, two to a row; version 2 keeps its places.
 *   The Dashboard page writes the result back as version 3; the other pages read it and write
 *   version 3 at their next change. Reading is idempotent (`dashboard.test.ts`, with values the
 *   old code wrote: `fixtures/`).
 * - The cohort's tiles came **without a new version** (Step 44b): Step 43 and Step 44b are
 *   published together, so no page that reads version 3 as trial-only was ever online; raising the
 *   version would have made this release's own pages read-only for the values it writes (so Step
 *   43 must never be published without this step). Step 43's code kept a cohort tile in `held`;
 *   such an entry is now read from `held` as a tile (placed at the first free place) when it is
 *   valid and there is room, and the Dashboard page writes the value back; one of a known kind
 *   that is not valid is dropped with the sentence; at 24 tiles it stays held.
 *
 * A value of a later version (`version` above 3) is read as far as this version can (its tiles of
 * kinds known here are shown, the rest counted as held) and is **read-only**: nothing here cleans,
 * writes or removes it, and every change is refused ('newer'). So a later version may raise the
 * version without this one deleting its data (a page of this version left open in a tab while the
 * site is updated). Versions 1 and 2 and the phase 1 code cannot do the same for version 3: a
 * phase 1 Dashboard page still open when the site changes reads version 3 as not readable and
 * removes it (a known limit of that update).
 *
 * No stored value means the reader has never changed the dashboard: the default preset is shown
 * (`presets.ts`), on every page, without being written; the first change writes it with the
 * change. A stored value without tiles is a dashboard the reader emptied. A whole value that
 * cannot be read is discarded (the default preset again). Titles, captions and methods are not
 * stored: they are written from the view and its request in the language shown.
 */
import { validateRequest } from '../../engine/aggregate/index.ts';
import { CIF_CHOICES, CUT_MAX, CUT_MIN, CUT_STEP, type CifChoice } from '../analysis/choices.ts';
import { LOLLIPOP_GENES, type Gene } from '../analysis/genomics.ts';
import { DEFAULT_GROUP } from '../data/group.ts';
import { AGE_BINS, ENROLMENT } from '../pages/requests.ts';
import {
  exactKeys,
  isObj,
  isQuota,
  localStore,
  type Failure,
  type Problem,
  type Store,
} from '../storage/list.ts';
import { compose, type Body } from '../views/registry.ts';
import { expressible, FORMS, normalizeDraw, sameChartKey, type Draw } from './config.ts';
import { DEFAULT_PRESET, PRESETS, type PresetId } from './presets.ts';

export type { Failure, Problem, Store };

export const DASHBOARD_KEY = 'cl-dashboard';
export const DASHBOARD_VERSION = 3;
export const DASHBOARD_MAX = 24;
/** The columns of the grid, and the tallest tile in rows. */
export const GRID_COLS = 6;
export const GRID_MAX_H = 32;
/** No place lies further down than every tile at its tallest, one under the other. */
const Y_MAX = DASHBOARD_MAX * GRID_MAX_H;

/** The data a tile counts: the trial, or the observational cohort (Step 44b, D85). */
export type Dataset = 'trial' | 'rwd';
export const DATASET = 'trial' as const;
export const RWD = 'rwd' as const;

type None = Record<string, never>;
/** The fixed views a tile can show, and their parameters. */
export type ViewParams = {
  // the Charts page's examples
  age: None;
  enrolment: None;
  // the Analysis page
  km: { ep: 'PFS' | 'OS' };
  tte: { ep: 'PFS' | 'OS' };
  forest: { ep: 'PFS' | 'OS' };
  response: None;
  borbar: { cbor: boolean };
  flow: None;
  aebutterfly: { g3: boolean };
  cif: { cif: CifChoice };
  cutpoint: { cut: number };
  oncoprint: None;
  lollipop: { gene: Gene };
};
export type FixedView = keyof ViewParams;
export const CHARTS_VIEWS = ['age', 'enrolment'] as const satisfies readonly FixedView[];
export const ANALYSIS_VIEWS = [
  'km',
  'tte',
  'forest',
  'response',
  'borbar',
  'flow',
  'aebutterfly',
  'cif',
  'cutpoint',
  'oncoprint',
  'lollipop',
] as const satisfies readonly FixedView[];
const FIXED: readonly string[] = [...CHARTS_VIEWS, ...ANALYSIS_VIEWS];

/** The cohort's cancers and the fields its curves can be split by: the engine's own lists
 * (`engine/analysis/rwd-overview.ts` `CANCERS`, `rwd-endpoints.ts` `SPLIT_FIELDS`), written out so
 * that the trial's pages, which read this module, carry none of the cohort's code (F1); a unit
 * test keeps them equal. */
export const RWD_CANCERS = ['NSCLC', 'BREAST', 'PROSTATE', 'RCC'] as const;
export type RwdCancer = (typeof RWD_CANCERS)[number];
export const RWD_SPLITS = [
  'ADSL.SRCSYS',
  'ADSL.SEX',
  'ADSL.CANCTYPE',
  'ADSL.HISTOL',
  'ADSL.STAGEGR',
  'ADSL.INDEXYR',
  'ADSL.ECOG',
  'ADSL.SMOKE',
  'ADSL.EGFR',
  'ADSL.ALK',
  'ADSL.PDL1',
  'ADSL.RECEPTOR',
  'ADSL.HORMONE',
  'ADSL.HRR',
  'ADSL.RISKGR',
] as const;
export type RwdSplit = (typeof RWD_SPLITS)[number];
export const RWD_CAUSES = ['nextLine', 'death'] as const;
export type RwdCause = (typeof RWD_CAUSES)[number];

/** The cohort's views a tile can show, and their parameters. */
export type CohortParams = {
  // the overview
  rwSurvival: None;
  rwCancers: None;
  rwYears: None;
  rwCompleteness: None;
  // the search page
  rwAge: None;
  rwStage: None;
  rwEcog: None;
  rwMarkers: None;
  rwTesting: None;
  rwFlow: { cancer: RwdCancer };
  // the endpoints page
  rwKm: { ep: 'rwos' | 'rwttnt'; by: RwdSplit | null };
  rwCif: { by: RwdSplit | null; cause: RwdCause };
};
export type CohortView = keyof CohortParams;
export const COHORT_VIEWS = [
  'rwSurvival',
  'rwCancers',
  'rwYears',
  'rwCompleteness',
  'rwAge',
  'rwStage',
  'rwEcog',
  'rwMarkers',
  'rwTesting',
  'rwFlow',
  'rwKm',
  'rwCif',
] as const satisfies readonly CohortView[];
const COHORT: readonly string[] = COHORT_VIEWS;

export interface ChartTile {
  id: string;
  dataset: typeof DATASET;
  view: 'chart';
  body: Body;
  draw: Draw;
  pinned?: true;
}
export type ViewRef = {
  [V in FixedView]: {
    id: string;
    dataset: typeof DATASET;
    view: V;
    params: ViewParams[V];
    pinned?: true;
  };
}[FixedView];
/** A tile of the cohort: one of its pages' views. */
export type CohortRef = {
  [V in CohortView]: {
    id: string;
    dataset: typeof RWD;
    view: V;
    params: CohortParams[V];
    pinned?: true;
  };
}[CohortView];
export type Tile = ChartTile | ViewRef | CohortRef;
/** What a cohort tile shows, without its id and pin. */
export type CohortSpec = {
  [V in CohortView]: { dataset: typeof RWD; view: V; params: CohortParams[V] };
}[CohortView];
/** What a tile shows, without its id and pin: what "Add to dashboard" adds (a trial chart or view
 * without `dataset`, a cohort view with it). */
export type TileSpec =
  | { view: 'chart'; body: Body; draw: Draw }
  | { [V in FixedView]: { view: V; params: ViewParams[V] } }[FixedView]
  | CohortSpec;
/** Whether a tile, or what it shows, is the cohort's. */
export const isCohort = <T extends { view: string }>(t: T): t is Extract<T, { view: CohortView }> =>
  COHORT.includes(t.view);
export interface Place {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Entry extends Place {
  id: string;
}
/** A dashboard: its tiles, one place per tile in the same order, and the entries kept unread. */
export interface Dash {
  tiles: Tile[];
  layout: Entry[];
  held: unknown[];
}

export const DASHBOARD_STORE: Store = localStore(DASHBOARD_KEY);

/** The Charts page's examples: a chart with these request and drawing is the example. */
export const EXAMPLES: Record<(typeof CHARTS_VIEWS)[number], { body: Body; draw: Draw }> = {
  age: { body: AGE_BINS, draw: { form: 'histogram', orientation: 'v' } },
  enrolment: { body: ENROLMENT, draw: { form: 'line', orientation: 'v' } },
};
const EXAMPLE_KEYS = new Map(
  CHARTS_VIEWS.map((v) => [sameChartKey(EXAMPLES[v].body, EXAMPLES[v].draw), v]),
);
/** The example a chart is, or null. */
export const exampleOf = (body: Body, draw: Draw) =>
  EXAMPLE_KEYS.get(sameChartKey(body, draw)) ?? null;

// ---------- sizes ----------

export interface Size {
  w: number;
  h: number;
}
/** The smallest place a tile is drawn in readably, measured at the narrowest grid (a 1024 px
 * page, where a column is narrowest) in the three languages (`e2e/dashboard.combo.ts`). A chart:
 * half the grid's width (about 480 px; a third, about 320 px, leaves the chart under 80 px once
 * the title, caption and controls have wrapped) and 11 rows (560 px), which leave it at least
 * 220 px. The fixed views keep the page's own drawing: the KM curves need 560 px of width (4
 * columns) and 14 rows for the curves and the risk table; the forest plot, the butterfly plot,
 * the subsequent therapy flow and the OncoPrint draw at their own widths or heights and need the
 * whole width; the response bars are short. */
const MIN_SIZE: Record<'chart' | FixedView | CohortView, Size> = {
  chart: { w: 3, h: 11 },
  age: { w: 3, h: 11 },
  enrolment: { w: 3, h: 11 },
  km: { w: 4, h: 14 },
  tte: { w: 3, h: 12 },
  forest: { w: 6, h: 26 },
  response: { w: 3, h: 18 },
  borbar: { w: 3, h: 10 },
  flow: { w: 6, h: 12 },
  aebutterfly: { w: 6, h: 17 },
  cif: { w: 3, h: 18 },
  cutpoint: { w: 4, h: 19 },
  oncoprint: { w: 6, h: 9 },
  lollipop: { w: 4, h: 13 },
  // the cohort (Step 44b), measured as the trial's views: at 1024 px in the three languages, the
  // KM curves and the cumulative incidence split into five levels (the most a split draws), no
  // tile scrolls inside, up or sideways (the flow keeps its 720 px)
  rwSurvival: { w: 5, h: 16 },
  rwCancers: { w: 3, h: 10 },
  rwYears: { w: 3, h: 12 },
  rwCompleteness: { w: 4, h: 14 },
  rwAge: { w: 3, h: 12 },
  rwStage: { w: 3, h: 11 },
  rwEcog: { w: 3, h: 12 },
  rwMarkers: { w: 3, h: 14 },
  rwTesting: { w: 3, h: 13 },
  rwFlow: { w: 6, h: 15 },
  rwKm: { w: 5, h: 17 },
  rwCif: { w: 3, h: 21 },
};
export function minSize(tile: { view: Tile['view'] }): Size {
  return MIN_SIZE[tile.view];
}
/** The place a tile takes when it is added or placed again. */
export function defaultSize(tile: { view: Tile['view'] }): Size {
  return minSize(tile);
}

// ---------- tiles ----------

/** Why a request and a drawing cannot be a chart tile (null: they can). */
export function tileProblem(body: unknown, draw: unknown): 'body' | 'draw' | null {
  if (!isObj(body) || !expressible(body)) return 'body';
  if (validateRequest(compose(body, DEFAULT_GROUP)).length) return 'body';
  if (
    !isObj(draw) ||
    !exactKeys(draw, ['form', 'orientation']) ||
    !(FORMS as readonly unknown[]).includes(draw['form']) ||
    (draw['orientation'] !== 'v' && draw['orientation'] !== 'h')
  )
    return 'draw';
  const d = draw as unknown as Draw;
  const n = normalizeDraw(body, d);
  return n.form === d.form && n.orientation === d.orientation ? null : 'draw';
}

const ep = (p: Record<string, unknown>) =>
  exactKeys(p, ['ep']) && (p['ep'] === 'PFS' || p['ep'] === 'OS')
    ? { ep: p['ep'] as 'PFS' | 'OS' }
    : null;
const flag = <K extends string>(p: Record<string, unknown>, k: K) =>
  exactKeys(p, [k]) && typeof p[k] === 'boolean' ? ({ [k]: p[k] } as Record<K, boolean>) : null;
const none = (p: Record<string, unknown>) => (exactKeys(p, []) ? {} : null);

const oneOf = <T>(list: readonly T[], v: unknown): v is T =>
  (list as readonly unknown[]).includes(v);

/** The parameters of a cohort view as kept, or null when they are not exactly its own. The
 * cumulative incidence not split has no event to choose: its `cause` is `nextLine`. */
export function cohortParams(view: unknown, params: unknown): CohortParams[CohortView] | null {
  if (!isObj(params)) return null;
  switch (view) {
    case 'rwSurvival':
    case 'rwCancers':
    case 'rwYears':
    case 'rwCompleteness':
    case 'rwAge':
    case 'rwStage':
    case 'rwEcog':
    case 'rwMarkers':
    case 'rwTesting':
      return none(params);
    case 'rwFlow':
      return exactKeys(params, ['cancer']) && oneOf(RWD_CANCERS, params['cancer'])
        ? { cancer: params['cancer'] }
        : null;
    case 'rwKm': {
      const { ep: e, by } = params;
      return exactKeys(params, ['ep', 'by']) &&
        (e === 'rwos' || e === 'rwttnt') &&
        (by === null || oneOf(RWD_SPLITS, by))
        ? { ep: e, by }
        : null;
    }
    case 'rwCif': {
      const { by, cause } = params;
      return exactKeys(params, ['by', 'cause']) &&
        (by === null || oneOf(RWD_SPLITS, by)) &&
        oneOf(RWD_CAUSES, cause) &&
        (by !== null || cause === 'nextLine')
        ? { by, cause }
        : null;
    }
    default:
      return null;
  }
}

/** The parameters of a fixed view as kept, or null when they are not exactly its own. */
export function viewParams(view: unknown, params: unknown): ViewParams[FixedView] | null {
  if (!isObj(params)) return null;
  switch (view) {
    case 'age':
    case 'enrolment':
    case 'response':
    case 'flow':
    case 'oncoprint':
      return none(params);
    case 'km':
    case 'tte':
    case 'forest':
      return ep(params);
    case 'borbar':
      return flag(params, 'cbor');
    case 'aebutterfly':
      return flag(params, 'g3');
    case 'cif':
      return exactKeys(params, ['cif']) &&
        (CIF_CHOICES as readonly unknown[]).includes(params['cif'])
        ? { cif: params['cif'] as CifChoice }
        : null;
    case 'cutpoint': {
      const c = params['cut'];
      return exactKeys(params, ['cut']) &&
        typeof c === 'number' &&
        Number.isInteger(c) &&
        c >= CUT_MIN &&
        c <= CUT_MAX &&
        (c - CUT_MIN) % CUT_STEP === 0
        ? { cut: c }
        : null;
    }
    case 'lollipop':
      return exactKeys(params, ['gene']) &&
        (LOLLIPOP_GENES as readonly unknown[]).includes(params['gene'])
        ? { gene: params['gene'] as Gene }
        : null;
    default:
      return null;
  }
}

const viewKey = (view: string, params: unknown) => `${view}|${JSON.stringify(params)}`;
/** The tile showing the same fixed view with the same parameters, if any (a view's name says its
 * dataset). */
export function findView(
  list: readonly Tile[],
  view: { view: FixedView | CohortView; params: unknown },
): Tile | null {
  const k = viewKey(view.view, view.params);
  return list.find((t) => t.view !== 'chart' && viewKey(t.view, t.params) === k) ?? null;
}

/** The tile showing the same chart (canonical request and normalized drawing), if any: a chart
 * tile, or the Charts page's example it is. */
export function find(list: readonly Tile[], body: Body, draw: Draw): Tile | null {
  const k = sameChartKey(body, draw);
  if (!k) return null;
  const ex = EXAMPLE_KEYS.get(k);
  return (
    list.find((t) =>
      t.view === 'chart' ? sameChartKey(t.body, t.draw) === k : ex !== undefined && t.view === ex,
    ) ?? null
  );
}

/** The tile already showing what a spec shows, if any. */
export const findSpec = (list: readonly Tile[], s: TileSpec) =>
  s.view === 'chart' ? find(list, s.body, s.draw) : findView(list, s);

const okId = (id: unknown): id is string =>
  typeof id === 'string' && id.length > 0 && id.length <= 64;

/** A tile of version 3 as kept; `held` when it is an entry of a kind this version does not know;
 * null when it is not valid next to the tiles kept before it (dropped). */
function readTile(e: unknown, kept: readonly Tile[]): Tile | 'held' | null {
  if (!isObj(e)) return null;
  const dataset = e['dataset'];
  const view = e['view'];
  // another dataset, or a view its dataset does not have here: from a later version, kept as it is
  if (typeof dataset === 'string' && dataset !== DATASET && dataset !== RWD) return 'held';
  if (
    typeof view === 'string' &&
    (dataset === RWD ? !COHORT.includes(view) : view !== 'chart' && !FIXED.includes(view))
  )
    return 'held';
  if (
    (dataset !== DATASET && dataset !== RWD) ||
    !okId(e['id']) ||
    kept.some((t) => t.id === e['id'])
  )
    return null;
  const pinned = 'pinned' in e;
  if (pinned && e['pinned'] !== true) return null;
  const pin = pinned ? { pinned: true as const } : {};
  const id = e['id'];
  if (dataset === RWD) {
    if (!exactKeys(e, ['id', 'dataset', 'view', 'params', ...(pinned ? ['pinned'] : [])]))
      return null;
    const params = cohortParams(view, e['params']);
    if (!params) return null;
    const tile = { id, dataset: RWD, view, params, ...pin } as CohortRef;
    return findView(kept, tile) ? null : tile;
  }
  if (view === 'chart') {
    if (!exactKeys(e, ['id', 'dataset', 'view', 'body', 'draw', ...(pinned ? ['pinned'] : [])]))
      return null;
    if (tileProblem(e['body'], e['draw']) !== null) return null;
    const body = e['body'] as Body;
    const draw = e['draw'] as unknown as Draw;
    if (find(kept, body, draw)) return null;
    const ex = exampleOf(body, draw);
    return ex
      ? { id, dataset: DATASET, view: ex, params: {}, ...pin }
      : { id, dataset: DATASET, view: 'chart', body, draw, ...pin };
  }
  if (!exactKeys(e, ['id', 'dataset', 'view', 'params', ...(pinned ? ['pinned'] : [])]))
    return null;
  const params = viewParams(view, e['params']);
  if (!params) return null;
  const tile = { id, dataset: DATASET, view, params, ...pin } as ViewRef;
  return findView(kept, tile) ? null : tile;
}

/** A tile of version 1 or 2 (`kind`) as version 3, or `held` for a kind this version does not
 * know; null when it is not even an entry (dropped). The result is then read as version 3. */
function migrateTile(e: unknown): unknown {
  if (!isObj(e)) return null;
  const kind = e['kind'];
  if (kind === 'aggregate' && exactKeys(e, ['id', 'kind', 'body', 'draw']))
    return { id: e['id'], dataset: DATASET, view: 'chart', body: e['body'], draw: e['draw'] };
  if (kind === 'view' && exactKeys(e, ['id', 'kind', 'view', 'params']))
    return { id: e['id'], dataset: DATASET, view: e['view'], params: e['params'] };
  if (typeof kind === 'string' && kind !== 'aggregate' && kind !== 'view') return 'held';
  return null;
}

// ---------- layout ----------

export const overlaps = (a: Place, b: Place) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const whole = (n: unknown, lo: number, hi: number): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi;

/** Whether a place is on the grid and at least the tile's minimum size. */
export function placeFits(tile: { view: Tile['view'] }, p: Place): boolean {
  const m = minSize(tile);
  return (
    whole(p.w, m.w, GRID_COLS) &&
    whole(p.h, m.h, GRID_MAX_H) &&
    whole(p.x, 0, GRID_COLS - p.w) &&
    whole(p.y, 0, Y_MAX)
  );
}

/** The ids of the pinned tiles. */
export const pinnedIds = (tiles: readonly Tile[]) =>
  new Set(tiles.filter((t) => t.pinned).map((t) => t.id));

const byRow = (a: Entry, b: Entry) => a.y - b.y || a.x - b.x;

/**
 * What the grid (react-grid-layout's vertical compactor) draws from a layout: the pinned tiles
 * (its static items) stay where they are; every other tile, top to bottom and left to right,
 * goes below any tile it overlaps and then up as far as it goes. A layout without overlaps and
 * pinned tiles is only moved up. The result has no overlap and no tile that could move up, so the
 * grid draws it as it is. (Pinned tiles that overlap each other, which no change of the reader's
 * makes, are moved down apart.)
 */
export function compact(
  layout: readonly Entry[],
  pinned: ReadonlySet<string> = new Set(),
): Entry[] {
  const order = layout.map((_, i) => i).sort((a, b) => byRow(layout[a]!, layout[b]!) || a - b);
  const out: Entry[] = new Array(layout.length);
  const done: Entry[] = [];
  const settle = (i: number, up: boolean) => {
    const e = { ...layout[i]! };
    let hit = done.find((d) => overlaps(e, d));
    while (hit) {
      e.y = hit.y + hit.h;
      hit = done.find((d) => overlaps(e, d));
    }
    if (up) while (e.y > 0 && !done.some((d) => overlaps({ ...e, y: e.y - 1 }, d))) e.y--;
    done.push(e);
    out[i] = e;
  };
  for (const i of order) if (pinned.has(layout[i]!.id)) settle(i, false);
  for (const i of order) if (!pinned.has(layout[i]!.id)) settle(i, true);
  return out;
}

/** The pinned tiles moved up among themselves (top to bottom, left to right), the others then
 * compacted around them: after a pinned tile is removed, the rest close up at the top. */
function packPinned(layout: readonly Entry[], pinned: ReadonlySet<string>): Entry[] {
  const order = layout.filter((e) => pinned.has(e.id)).sort(byRow);
  const done: Entry[] = [];
  for (const o of order) {
    const e = { ...o };
    while (e.y > 0 && !done.some((d) => overlaps({ ...e, y: e.y - 1 }, d))) e.y--;
    done.push(e);
  }
  const at = new Map(done.map((e) => [e.id, e]));
  return compact(
    layout.map((e) => at.get(e.id) ?? e),
    pinned,
  );
}

/** The first free place of a size, top to bottom and left to right. */
function firstFree(placed: readonly Place[], size: Size): { x: number; y: number } {
  for (let y = 0; ; y++)
    for (let x = 0; x + size.w <= GRID_COLS; x++)
      if (!placed.some((p) => overlaps({ x, y, ...size }, p))) return { x, y };
}

/**
 * The layout of a list of tiles from the places given for them (stored, or from the grid): a
 * place that fits its tile and overlaps none taken before it (the pinned tiles' first) is kept;
 * a pinned tile without one goes to the first free place among the pinned tiles (top left); every
 * other tile is placed at the first free place at its default size, in the list's order. The
 * result is compacted (the pinned tiles where they are) and in the tiles' order.
 */
export function arrange(tiles: readonly Tile[], given: readonly unknown[]): Entry[] {
  const pinned = pinnedIds(tiles);
  const kept = new Map<string, Entry>();
  const entries = given.filter(
    (e): e is Record<string, unknown> => isObj(e) && exactKeys(e, ['id', 'x', 'y', 'w', 'h']),
  );
  const keep = (first: boolean) => {
    for (const e of entries) {
      const tile = tiles.find((t) => t.id === e['id']);
      if (!tile || kept.has(tile.id) || pinned.has(tile.id) !== first) continue;
      const p = { x: e['x'], y: e['y'], w: e['w'], h: e['h'] } as Place;
      if (!placeFits(tile, p) || [...kept.values()].some((k) => overlaps(k, p))) continue;
      kept.set(tile.id, { id: tile.id, x: p.x, y: p.y, w: p.w, h: p.h });
    }
  };
  keep(true);
  for (const t of tiles)
    if (pinned.has(t.id) && !kept.has(t.id)) {
      const size = defaultSize(t);
      kept.set(t.id, { id: t.id, ...firstFree([...kept.values()], size), ...size });
    }
  keep(false);
  const placed = compact([...kept.values()], pinned);
  const at = new Map(placed.map((e) => [e.id, e]));
  for (const t of tiles) {
    if (at.has(t.id)) continue;
    const size = defaultSize(t);
    const e = { id: t.id, ...firstFree([...at.values()], size), ...size };
    at.set(t.id, e);
  }
  return compact(
    tiles.map((t) => at.get(t.id)!),
    pinned,
  );
}

/** The layout with one tile put at a place (an undo): the tiles it would cover move down. A
 * place over a pinned tile is not taken (null): the tile goes to the first free place. */
function insertAt(layout: readonly Entry[], e: Entry, pinned: ReadonlySet<string>): Entry[] | null {
  if (layout.some((o) => pinned.has(o.id) && overlaps(o, e))) return null;
  const fixed: Entry[] = [e, ...layout.filter((o) => pinned.has(o.id))];
  const order = layout.filter((o) => !pinned.has(o.id)).sort(byRow);
  for (const o of order) {
    const p = { ...o };
    let hit = fixed.filter((f) => overlaps(p, f));
    while (hit.length) {
      p.y = Math.max(...hit.map((f) => f.y + f.h));
      hit = fixed.filter((f) => overlaps(p, f));
    }
    fixed.push(p);
  }
  return fixed;
}

// ---------- reading ----------

/** A preset as a dashboard (a copy). */
export function presetDash(id: PresetId): Dash {
  const tiles: Tile[] = PRESETS[id].map((p) =>
    p.kind === 'aggregate'
      ? {
          id: p.id,
          dataset: DATASET,
          view: 'chart',
          body: structuredClone(p.body),
          draw: { ...p.draw },
        }
      : ({ id: p.id, dataset: DATASET, view: p.view, params: { ...p.params } } as ViewRef),
  );
  const layout = PRESETS[id].map((p) => ({
    id: p.id,
    x: p.at[0],
    y: p.at[1],
    w: p.at[2],
    h: p.at[3],
  }));
  return { tiles, layout: arrange(tiles, layout), held: [] };
}

export interface Read {
  dash: Dash;
  /** Whether the dashboard is the reader's own (false: the default preset, not stored). */
  stored: boolean;
  problem: Problem;
  /** The stored value is of an earlier version (read as version 3), or held entries this version
   * reads as tiles: written back by the Dashboard page. */
  migrated?: boolean;
  /** The stored value is of a later version: shown as far as this version can read it, never
   * written, cleaned or removed here (every change is refused, 'newer'). */
  newer?: boolean;
}

/** The dashboard in a stored value, and what was wrong with it. Never throws. */
export function parseDashboard(raw: string | null): Read {
  if (raw === null) return { dash: presetDash(DEFAULT_PRESET), stored: false, problem: null };
  const discarded: Read = {
    dash: presetDash(DEFAULT_PRESET),
    stored: false,
    problem: { kind: 'discarded' },
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return discarded;
  }
  if (!isObj(parsed) || !Array.isArray(parsed['tiles'])) return discarded;
  const version = parsed['version'];
  // a later version: its tiles read as version 3 where they can be, nothing dropped or said
  if (typeof version === 'number' && Number.isInteger(version) && version > DASHBOARD_VERSION) {
    const tiles: Tile[] = [];
    const held: unknown[] = [];
    for (const e of parsed['tiles'] as unknown[]) {
      let ok: Tile | 'held' | null = null;
      try {
        ok = readTile(e, tiles);
      } catch {
        ok = null;
      }
      if (ok && ok !== 'held' && tiles.length < DASHBOARD_MAX) tiles.push(ok);
      else held.push(e);
    }
    const given = Array.isArray(parsed['layout']) ? (parsed['layout'] as unknown[]) : [];
    return {
      dash: { tiles, layout: arrange(tiles, given), held },
      stored: true,
      problem: null,
      newer: true,
    };
  }
  const v1 = version === 1 && exactKeys(parsed, ['version', 'tiles']);
  const v2 =
    version === 2 &&
    exactKeys(parsed, ['version', 'tiles', 'layout']) &&
    Array.isArray(parsed['layout']);
  const hasHeld = 'held' in parsed;
  const v3 =
    version === DASHBOARD_VERSION &&
    exactKeys(parsed, ['version', 'tiles', 'layout', ...(hasHeld ? ['held'] : [])]) &&
    Array.isArray(parsed['layout']) &&
    (!hasHeld || Array.isArray(parsed['held']));
  if (!v1 && !v2 && !v3) return discarded;
  const tiles: Tile[] = [];
  const held: unknown[] =
    v3 && hasHeld ? (parsed['held'] as unknown[]).slice(0, DASHBOARD_MAX) : [];
  let dropped =
    v3 && hasHeld ? Math.max(0, (parsed['held'] as unknown[]).length - DASHBOARD_MAX) : 0;
  for (const e of parsed['tiles'] as unknown[]) {
    let ok: Tile | 'held' | null = null;
    try {
      const entry = v3 ? e : migrateTile(e);
      ok = entry === 'held' ? 'held' : readTile(entry, tiles);
    } catch {
      ok = null;
    }
    if (ok === 'held' && held.length < DASHBOARD_MAX) held.push(e);
    else if (ok !== null && ok !== 'held' && tiles.length < DASHBOARD_MAX) tiles.push(ok);
    else dropped++;
  }
  // an entry an earlier version kept unread that this one reads (Step 43's cohort tiles): a tile
  // now, after the others, when there is room; one of a known kind that is not valid is dropped
  let promoted = false;
  for (let i = 0; i < held.length && tiles.length < DASHBOARD_MAX;) {
    const e = held[i];
    let ok: Tile | 'held' | null = 'held';
    // only an entry of a dataset this version knows (another kind of entry stays as it is)
    if (isObj(e) && (e['dataset'] === DATASET || e['dataset'] === RWD))
      try {
        ok = readTile(e, tiles);
      } catch {
        ok = null;
      }
    if (ok === 'held') {
      i++;
      continue;
    }
    held.splice(i, 1);
    promoted = true;
    if (ok) tiles.push(ok);
    else dropped++;
  }
  const layout = arrange(tiles, v1 ? [] : (parsed['layout'] as unknown[]));
  return {
    dash: { tiles, layout, held },
    stored: true,
    problem: dropped ? { kind: 'dropped', count: dropped } : null,
    ...(v3 && !promoted ? {} : { migrated: true }),
  };
}

export const serializeDashboard = (dash: Dash) =>
  JSON.stringify({
    version: DASHBOARD_VERSION,
    tiles: dash.tiles,
    layout: dash.layout.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })),
    ...(dash.held.length ? { held: dash.held } : {}),
  });

/** Read the dashboard from the store. `clean` (the dashboard page only): a discarded value is
 * removed, and one with dropped tiles or of an earlier version written back as read (both best
 * effort); every other page leaves the stored value as it is. `failure`: the store could not be
 * read at all (the default preset is shown). */
export function loadDashboard(
  store: Store,
  clean = true,
): Read & { failure: Failure | null; raw: string | null } {
  let raw: string | null;
  try {
    raw = store.get();
  } catch {
    return {
      dash: presetDash(DEFAULT_PRESET),
      stored: false,
      problem: null,
      failure: 'unavailable',
      raw: null,
    };
  }
  const r = parseDashboard(raw);
  if (clean && !r.newer)
    try {
      if (r.problem?.kind === 'discarded') {
        store.remove();
        raw = null;
      } else if (r.problem?.kind === 'dropped' || r.migrated) {
        raw = serializeDashboard(r.dash);
        store.set(raw);
      }
    } catch {
      // the cleaned dashboard stays in memory; the next successful write stores it
    }
  return { ...r, failure: null, raw };
}

// ---------- writing ----------

export type DashError =
  Failure | 'full' | 'duplicate' | 'invalid' | 'missing' | 'changed' | 'newer';
export type DashResult = ({ ok: true } | { ok: false; error: DashError }) &
  Read & {
    /** The stored value before the change, and after it (for an undo; null: none stored). */
    before: string | null;
    after: string | null;
  };

const write = (store: Store, change: (dash: Dash) => Dash | { error: DashError }): DashResult => {
  let raw: string | null;
  try {
    raw = store.get();
  } catch {
    return {
      ok: false,
      error: 'unavailable',
      dash: presetDash(DEFAULT_PRESET),
      stored: false,
      problem: null,
      before: null,
      after: null,
    };
  }
  const now = parseDashboard(raw);
  // a value of a later version is never overwritten by this one
  if (now.newer) return { ok: false, error: 'newer', ...now, before: raw, after: raw };
  const next = change(now.dash);
  if ('error' in next) return { ok: false, error: next.error, ...now, before: raw, after: raw };
  const value = serializeDashboard(next);
  if (value === raw) return { ok: true, ...now, before: raw, after: raw };
  try {
    store.set(value);
  } catch (e) {
    return {
      ok: false,
      error: isQuota(e) ? 'quota' : 'unavailable',
      ...now,
      before: raw,
      after: raw,
    };
  }
  return { ok: true, dash: next, stored: true, problem: now.problem, before: raw, after: value };
};

/** A spec as a tile (a chart that is one of the Charts page's examples is the example), or
 * null when it is not valid. */
function tileOf(id: string, s: TileSpec): Tile | null {
  if (isCohort(s)) {
    const params = cohortParams(s.view, s.params);
    return params ? ({ id, dataset: RWD, view: s.view, params } as CohortRef) : null;
  }
  if (s.view === 'chart') {
    const d = normalizeDraw(s.body, s.draw);
    if (tileProblem(s.body, d) !== null) return null;
    const ex = exampleOf(s.body, d);
    return ex
      ? { id, dataset: DATASET, view: ex, params: {} }
      : { id, dataset: DATASET, view: 'chart', body: structuredClone(s.body), draw: d };
  }
  const params = viewParams(s.view, s.params);
  return params ? ({ id, dataset: DATASET, view: s.view, params } as ViewRef) : null;
}

/** Add a tile: last in the list, at the first free place at its default size. A chart's drawing
 * is normalized first. */
export function addSpec(store: Store, id: string, spec: TileSpec): DashResult {
  return write(store, (dash) => {
    const { tiles, layout } = dash;
    const tile = tileOf(id, spec);
    if (!tile) return { error: 'invalid' };
    if (findSpec(tiles, spec)) return { error: 'duplicate' };
    if (tiles.length >= DASHBOARD_MAX) return { error: 'full' };
    if (tiles.some((t) => t.id === id)) return { error: 'invalid' };
    const next = [...tiles, tile];
    return { ...dash, tiles: next, layout: arrange(next, layout) };
  });
}

/** Add a chart of the builder. */
export const addTile = (store: Store, id: string, body: Body, draw: Draw) =>
  addSpec(store, id, { view: 'chart', body, draw });

/** Put a removed tile back (an undo): at its index in the list (or last) and at its place, the
 * tiles there moving down (not over a pinned tile: then at the first free place). */
export function restoreTile(store: Store, tile: Tile, at: number, place: Place): DashResult {
  return write(store, (dash) => {
    const { tiles, layout } = dash;
    const check = tileOf(tile.id, tile);
    if (!check) return { error: 'invalid' };
    if (findSpec(tiles, tile)) return { error: 'duplicate' };
    if (tiles.length >= DASHBOARD_MAX) return { error: 'full' };
    if (tiles.some((t) => t.id === tile.id)) return { error: 'invalid' };
    const copy = structuredClone(tile);
    const next = [...tiles.slice(0, at), copy, ...tiles.slice(at)];
    const e = { id: tile.id, ...place };
    const given = placeFits(copy, e) ? (insertAt(layout, e, pinnedIds(tiles)) ?? layout) : layout;
    return { ...dash, tiles: next, layout: arrange(next, given) };
  });
}

export function removeTile(store: Store, id: string): DashResult {
  return write(store, (dash) => {
    if (!dash.tiles.some((t) => t.id === id)) return { error: 'missing' };
    const tiles = dash.tiles.filter((t) => t.id !== id);
    const layout = arrange(tiles, dash.layout);
    // a pinned tile removed: the other pinned tiles close up at the top
    const gone = dash.tiles.find((t) => t.id === id)!;
    return { ...dash, tiles, layout: gone.pinned ? packPinned(layout, pinnedIds(tiles)) : layout };
  });
}

/** Keep the places the reader gave the tiles (a drag, a resize, a move by keyboard). A tile
 * another tab added meanwhile is placed after them; one it removed stays removed. */
export function placeTiles(store: Store, given: readonly Entry[]): DashResult {
  return write(store, (dash) => ({ ...dash, layout: arrange(dash.tiles, given) }));
}

/**
 * Pin a tile to the top of the grid, or unpin it. A pinned tile goes to the first free place
 * among the pinned tiles (top to bottom, left to right) with its size; the other tiles it covers
 * move down. Unpinned, it stays where it is and moves with the others again.
 */
export function pinTile(store: Store, id: string, on: boolean): DashResult {
  return write(store, (dash) => {
    const tile = dash.tiles.find((t) => t.id === id);
    if (!tile) return { error: 'missing' };
    if (!!tile.pinned === on) return dash;
    const tiles = dash.tiles.map((t) => {
      if (t.id !== id) return t;
      const rest = { ...t };
      delete rest.pinned;
      return (on ? { ...rest, pinned: true } : rest) as Tile;
    });
    const pinned = pinnedIds(tiles);
    let layout = dash.layout;
    if (on) {
      const own = layout.find((e) => e.id === id)!;
      const others = layout.filter((e) => e.id !== id && pinned.has(e.id));
      const top = { id, ...firstFree(others, { w: own.w, h: own.h }), w: own.w, h: own.h };
      layout = layout.map((e) => (e.id === id ? top : e));
    }
    return { ...dash, tiles, layout: compact(layout, pinned) };
  });
}

/** Replace the tiles (a preset, a reset); the entries kept unread stay. */
export function replaceDash(store: Store, dash: Pick<Dash, 'tiles' | 'layout'>): DashResult {
  return write(store, (now) => ({
    tiles: dash.tiles,
    layout: arrange(dash.tiles, dash.layout),
    held: now.held,
  }));
}

/** Remove the entries kept unread (the reader chose to). */
export function dropHeld(store: Store): DashResult {
  return write(store, (dash) => (dash.held.length ? { ...dash, held: [] } : { error: 'missing' }));
}

/** Undo a change: put back the stored value from before it (none: remove it), but only if the
 * stored value is still the one the change wrote, so a later change in another tab is never
 * overwritten ('changed'). */
export function undoChange(store: Store, after: string | null, before: string | null): DashResult {
  let raw: string | null;
  try {
    raw = store.get();
  } catch {
    return { ...parseDashboard(null), ok: false, error: 'unavailable', before: null, after: null };
  }
  const now = parseDashboard(raw);
  if (raw !== after) return { ok: false, error: 'changed', ...now, before: raw, after: raw };
  try {
    if (before === null) store.remove();
    else store.set(before);
  } catch (e) {
    return {
      ok: false,
      error: isQuota(e) ? 'quota' : 'unavailable',
      ...now,
      before: raw,
      after: raw,
    };
  }
  return { ok: true, ...parseDashboard(before), problem: now.problem, before: raw, after: before };
}
