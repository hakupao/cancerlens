/**
 * The reader's one dashboard: its charts and their places on the grid, kept in localStorage
 * under `cl-dashboard` (pure but for the storage passed in; nothing here throws). Read again
 * before every write, so a change made in another tab in the meantime is kept.
 *
 * Stored value, version 2 (strict: no other key at the top, in a tile or in a layout entry):
 * `{ "version": 2, "tiles": [{ "id", "kind": "aggregate", "body", "draw": { "form",
 * "orientation" } }], "layout": [{ "id", "x", "y", "w", "h" }] }`
 * - `body`: an aggregate request without `group` that the builder can make (its address
 *   expresses it, `config.ts`); with the default group it passes the engine's validation, and
 *   `draw` is a form `formsFor` allows for it, with a direction it has (`normalizeDraw`).
 *   At most 24 tiles; the same chart (canonical request and drawing) once.
 * - `layout`: one place per tile on a grid of 6 columns (column, row, width in columns, height in
 *   rows; whole numbers), the one layout of the widest grid. Narrower pages derive theirs from it
 *   and never write it. A place that is not valid (out of the grid, under the tile's minimum
 *   size, over a place before it, or missing) is not dropped: its tile is placed again (the first
 *   free place, top to bottom, at its default size). The layout is kept compacted upwards, the
 *   way the grid draws it.
 * - `kind` says what a tile is: `aggregate` (above) or `view`, a fixed view of the Analysis page
 *   with a closed set of parameters, `{ "id", "kind": "view", "view", "params" }`:
 *   `km` and `forest` with `{ "ep": "PFS" | "OS" }`, `borbar` with `{ "cbor": boolean }`,
 *   `aebutterfly` with `{ "g3": boolean }` (strict: another view, another parameter or value drops
 *   the tile). The same view with the same parameters is kept once. A kind was added without a
 *   new version: the layout refers to tiles by id.
 * - Version 1 (`{ "version": 1, "tiles": [...] }`, the same tiles) is read as version 2 with
 *   its tiles placed in their stored order, two to a row; the next change writes version 2.
 *
 * No stored value means the reader has never changed the dashboard: the default preset is shown
 * (`presets.ts`), on every page, without being written; the first change writes it with the
 * change. A stored value without tiles is a dashboard the reader emptied. A whole value that
 * cannot be read is discarded (the default preset again); a tile that cannot be read is dropped.
 * Titles, captions and methods are not stored: they are written from the request in the
 * language shown (`texts.ts`).
 */
import { validateRequest } from '../../engine/aggregate/index.ts';
import { DEFAULT_GROUP } from '../data/group.ts';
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
export const DASHBOARD_VERSION = 2;
export const DASHBOARD_MAX = 24;
/** The columns of the grid, and the tallest tile in rows. */
export const GRID_COLS = 6;
export const GRID_MAX_H = 32;
/** No place lies further down than every tile at its tallest, one under the other. */
const Y_MAX = DASHBOARD_MAX * GRID_MAX_H;

export interface AggTile {
  id: string;
  kind: 'aggregate';
  body: Body;
  draw: Draw;
}
/** The fixed views of the Analysis page a tile can show, and their parameters. */
export type ViewParams = {
  km: { ep: 'PFS' | 'OS' };
  forest: { ep: 'PFS' | 'OS' };
  borbar: { cbor: boolean };
  aebutterfly: { g3: boolean };
};
export type FixedView = keyof ViewParams;
export const FIXED_VIEWS: readonly FixedView[] = ['km', 'forest', 'borbar', 'aebutterfly'];
export type ViewRef = {
  [V in FixedView]: { id: string; kind: 'view'; view: V; params: ViewParams[V] };
}[FixedView];
export type Tile = AggTile | ViewRef;
export interface Place {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Entry extends Place {
  id: string;
}
/** A dashboard: its tiles, and one place per tile in the same order. */
export interface Dash {
  tiles: Tile[];
  layout: Entry[];
}

export const DASHBOARD_STORE: Store = localStore(DASHBOARD_KEY);

// ---------- sizes ----------

export interface Size {
  w: number;
  h: number;
}
/** The smallest place a tile is drawn in readably, measured at the narrowest grid (a 1024 px
 * page, where a column is narrowest) in the three languages. A chart: half the grid's width
 * (about 480 px; a third, about 320 px, leaves the chart under 80 px once the title, caption and
 * controls have wrapped) and 11 rows (560 px), which leave it at least 220 px. The fixed views
 * keep the analysis page's own drawing: the KM curves need 560 px of width (4 columns) and 14
 * rows for the curves and the risk table; the forest plot and the butterfly plot draw their rows
 * at their own heights and need the whole width; the response bar is short (10 rows). */
const MIN_SIZE: Record<'aggregate' | FixedView, Size> = {
  aggregate: { w: 3, h: 11 },
  km: { w: 4, h: 14 },
  forest: { w: 6, h: 26 },
  borbar: { w: 3, h: 10 },
  aebutterfly: { w: 6, h: 17 },
};
export function minSize(tile: Tile): Size {
  return MIN_SIZE[tile.kind === 'view' ? tile.view : 'aggregate'];
}
/** The place a tile takes when it is added or placed again: half the grid's width. */
export function defaultSize(tile: Tile): Size {
  return minSize(tile);
}

// ---------- tiles ----------

/** Why a request and a drawing cannot be a tile (null: they can). */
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

/** The parameters of a fixed view as kept, or null when they are not exactly its own. */
export function viewParams(view: unknown, params: unknown): ViewParams[FixedView] | null {
  if (!isObj(params)) return null;
  if (view === 'km' || view === 'forest')
    return exactKeys(params, ['ep']) && (params['ep'] === 'PFS' || params['ep'] === 'OS')
      ? { ep: params['ep'] }
      : null;
  if (view === 'borbar')
    return exactKeys(params, ['cbor']) && typeof params['cbor'] === 'boolean'
      ? { cbor: params['cbor'] }
      : null;
  if (view === 'aebutterfly')
    return exactKeys(params, ['g3']) && typeof params['g3'] === 'boolean'
      ? { g3: params['g3'] }
      : null;
  return null;
}
const viewKey = (t: ViewRef) => `${t.view}|${JSON.stringify(t.params)}`;
/** The tile showing the same fixed view with the same parameters, if any. */
export function findView(list: readonly Tile[], view: ViewRef): Tile | null {
  return list.find((t) => t.kind === 'view' && viewKey(t) === viewKey(view)) ?? null;
}

/** The tile as kept, or null when it is not valid next to the tiles kept before it. */
function readTile(e: unknown, kept: readonly Tile[]): Tile | null {
  if (
    isObj(e) &&
    e['kind'] === 'view' &&
    exactKeys(e, ['id', 'kind', 'view', 'params']) &&
    typeof e['id'] === 'string' &&
    e['id'].length > 0 &&
    e['id'].length <= 64 &&
    !kept.some((t) => t.id === e['id'])
  ) {
    const params = viewParams(e['view'], e['params']);
    if (!params) return null;
    const tile = { id: e['id'], kind: 'view', view: e['view'], params } as ViewRef;
    return findView(kept, tile) ? null : tile;
  }
  if (
    !isObj(e) ||
    !exactKeys(e, ['id', 'kind', 'body', 'draw']) ||
    typeof e['id'] !== 'string' ||
    e['id'].length === 0 ||
    e['id'].length > 64 ||
    e['kind'] !== 'aggregate' ||
    kept.some((t) => t.id === e['id']) ||
    tileProblem(e['body'], e['draw']) !== null
  )
    return null;
  const tile: AggTile = {
    id: e['id'] as string,
    kind: 'aggregate',
    body: e['body'] as Body,
    draw: e['draw'] as Draw,
  };
  return find(kept, tile.body, tile.draw) ? null : tile;
}

/** The tile showing the same chart (canonical request and normalized drawing), if any. */
export function find(list: readonly Tile[], body: Body, draw: Draw): Tile | null {
  const k = sameChartKey(body, draw);
  if (!k) return null;
  return list.find((t) => t.kind === 'aggregate' && sameChartKey(t.body, t.draw) === k) ?? null;
}

// ---------- layout ----------

export const overlaps = (a: Place, b: Place) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const whole = (n: unknown, lo: number, hi: number): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi;

/** Whether a place is on the grid and at least the tile's minimum size. */
export function placeFits(tile: Tile, p: Place): boolean {
  const m = minSize(tile);
  return (
    whole(p.w, m.w, GRID_COLS) &&
    whole(p.h, m.h, GRID_MAX_H) &&
    whole(p.x, 0, GRID_COLS - p.w) &&
    whole(p.y, 0, Y_MAX)
  );
}

/** Each tile moved up as far as it goes, top to bottom and left to right: what the grid
 * (react-grid-layout's vertical compactor) draws from a layout without overlaps. */
export function compact(layout: readonly Entry[]): Entry[] {
  const order = layout
    .map((_, i) => i)
    .sort((a, b) => layout[a]!.y - layout[b]!.y || layout[a]!.x - layout[b]!.x || a - b);
  const done: Entry[] = [];
  const out: Entry[] = new Array(layout.length);
  for (const i of order) {
    const e = { ...layout[i]! };
    while (e.y > 0 && !done.some((d) => overlaps({ ...e, y: e.y - 1 }, d))) e.y--;
    done.push(e);
    out[i] = e;
  }
  return out;
}

/** The first free place of a size, top to bottom and left to right. */
function firstFree(placed: readonly Place[], size: Size): { x: number; y: number } {
  for (let y = 0; ; y++)
    for (let x = 0; x + size.w <= GRID_COLS; x++)
      if (!placed.some((p) => overlaps({ x, y, ...size }, p))) return { x, y };
}

/**
 * The layout of a list of tiles from the places given for them (stored, or from the grid): a
 * place that fits its tile and overlaps none taken before it is kept; every other tile is placed
 * at the first free place at its default size, in the list's order. The result is compacted and
 * in the tiles' order.
 */
export function arrange(tiles: readonly Tile[], given: readonly unknown[]): Entry[] {
  const kept = new Map<string, Entry>();
  for (const e of given) {
    if (!isObj(e) || !exactKeys(e, ['id', 'x', 'y', 'w', 'h'])) continue;
    const tile = tiles.find((t) => t.id === e['id']);
    if (!tile || kept.has(tile.id)) continue;
    const p = { x: e['x'], y: e['y'], w: e['w'], h: e['h'] } as Place;
    if (!placeFits(tile, p) || [...kept.values()].some((k) => overlaps(k, p))) continue;
    kept.set(tile.id, { id: tile.id, x: p.x, y: p.y, w: p.w, h: p.h });
  }
  const placed = compact([...kept.values()]);
  const at = new Map(placed.map((e) => [e.id, e]));
  for (const t of tiles) {
    if (at.has(t.id)) continue;
    const size = defaultSize(t);
    const e = { id: t.id, ...firstFree([...at.values()], size), ...size };
    at.set(t.id, e);
  }
  return compact(tiles.map((t) => at.get(t.id)!));
}

/** The layout with one tile put at a place (an undo): the tiles it would cover move down. */
function insertAt(layout: readonly Entry[], e: Entry): Entry[] {
  const fixed: Entry[] = [e];
  const order = [...layout].sort((a, b) => a.y - b.y || a.x - b.x);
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
      ? { id: p.id, kind: p.kind, body: structuredClone(p.body), draw: { ...p.draw } }
      : ({ id: p.id, kind: p.kind, view: p.view, params: { ...p.params } } as ViewRef),
  );
  const layout = PRESETS[id].map((p) => ({
    id: p.id,
    x: p.at[0],
    y: p.at[1],
    w: p.at[2],
    h: p.at[3],
  }));
  return { tiles, layout: arrange(tiles, layout) };
}

export interface Read {
  dash: Dash;
  /** Whether the dashboard is the reader's own (false: the default preset, not stored). */
  stored: boolean;
  problem: Problem;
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
  const v1 = parsed['version'] === 1 && exactKeys(parsed, ['version', 'tiles']);
  const v2 =
    parsed['version'] === DASHBOARD_VERSION &&
    exactKeys(parsed, ['version', 'tiles', 'layout']) &&
    Array.isArray(parsed['layout']);
  if (!v1 && !v2) return discarded;
  const tiles: Tile[] = [];
  let dropped = 0;
  for (const e of parsed['tiles'] as unknown[]) {
    let ok: Tile | null = null;
    try {
      ok = tiles.length < DASHBOARD_MAX ? readTile(e, tiles) : null;
    } catch {
      ok = null;
    }
    if (ok) tiles.push(ok);
    else dropped++;
  }
  const layout = arrange(tiles, v2 ? (parsed['layout'] as unknown[]) : []);
  return {
    dash: { tiles, layout },
    stored: true,
    problem: dropped ? { kind: 'dropped', count: dropped } : null,
  };
}

export const serializeDashboard = (dash: Dash) =>
  JSON.stringify({
    version: DASHBOARD_VERSION,
    tiles: dash.tiles,
    layout: dash.layout.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })),
  });

/** Read the dashboard from the store. `clean` (the dashboard page only): a discarded value is
 * removed and one with dropped tiles written back without them (both best effort); every other
 * page leaves the stored value as it is. `failure`: the store could not be read at all (the
 * default preset is shown). */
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
  if (clean)
    try {
      if (r.problem?.kind === 'discarded') {
        store.remove();
        raw = null;
      } else if (r.problem?.kind === 'dropped') {
        raw = serializeDashboard(r.dash);
        store.set(raw);
      }
    } catch {
      // the cleaned dashboard stays in memory; the next successful write stores it
    }
  return { ...r, failure: null, raw };
}

// ---------- writing ----------

export type DashError = Failure | 'full' | 'duplicate' | 'invalid' | 'missing' | 'changed';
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

/** Add a chart: last in the list, at the first free place at its default size. The drawing is
 * normalized first. */
export function addTile(store: Store, id: string, body: Body, draw: Draw): DashResult {
  return write(store, ({ tiles, layout }) => {
    const d = normalizeDraw(body, draw);
    if (tileProblem(body, d) !== null) return { error: 'invalid' };
    if (find(tiles, body, d)) return { error: 'duplicate' };
    if (tiles.length >= DASHBOARD_MAX) return { error: 'full' };
    if (tiles.some((t) => t.id === id)) return { error: 'invalid' };
    const tile: AggTile = { id, kind: 'aggregate', body: structuredClone(body), draw: d };
    const next = [...tiles, tile];
    return { tiles: next, layout: arrange(next, layout) };
  });
}

/** Put a removed tile back (an undo): at its index in the list (or last) and at its place, the
 * tiles there moving down. */
export function restoreTile(store: Store, tile: Tile, at: number, place: Place): DashResult {
  return write(store, ({ tiles, layout }) => {
    if (tile.kind === 'aggregate' && tileProblem(tile.body, tile.draw) !== null)
      return { error: 'invalid' };
    if (tile.kind === 'view' && !viewParams(tile.view, tile.params)) return { error: 'invalid' };
    if (tile.kind === 'aggregate' ? find(tiles, tile.body, tile.draw) : findView(tiles, tile))
      return { error: 'duplicate' };
    if (tiles.length >= DASHBOARD_MAX) return { error: 'full' };
    if (tiles.some((t) => t.id === tile.id)) return { error: 'invalid' };
    const copy = structuredClone(tile);
    const next = [...tiles.slice(0, at), copy, ...tiles.slice(at)];
    const e = { id: tile.id, ...place };
    const given = placeFits(copy, e) ? insertAt(layout, e) : layout;
    return { tiles: next, layout: arrange(next, given) };
  });
}

export function removeTile(store: Store, id: string): DashResult {
  return write(store, ({ tiles, layout }) =>
    tiles.some((t) => t.id === id)
      ? {
          tiles: tiles.filter((t) => t.id !== id),
          layout: compact(layout.filter((e) => e.id !== id)),
        }
      : { error: 'missing' },
  );
}

/** Keep the places the reader gave the tiles (a drag, a resize, a move by keyboard). A tile
 * another tab added meanwhile is placed after them; one it removed stays removed. */
export function placeTiles(store: Store, given: readonly Entry[]): DashResult {
  return write(store, ({ tiles }) => ({ tiles, layout: arrange(tiles, given) }));
}

/** Replace the whole dashboard (a preset, a reset). */
export function replaceDash(store: Store, dash: Dash): DashResult {
  return write(store, () => ({ tiles: dash.tiles, layout: arrange(dash.tiles, dash.layout) }));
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
