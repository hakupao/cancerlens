/**
 * The reader's one dashboard: the charts added from the Charts page, kept in localStorage under
 * `cl-dashboard` (pure but for the storage passed in; nothing here throws). The list mechanics
 * (whole value discarded, single entries dropped, read again before every write) are those of
 * the saved groups (`storage/list.ts`).
 *
 * Stored value, version 1 (strict: no other key at the top or in a tile):
 * `{ "version": 1, "tiles": [{ "id", "kind": "aggregate", "body", "draw": { "form", "orientation" } }] }`
 * - `body`: an aggregate request without `group` that the builder can make (its address
 *   expresses it, `config.ts`); with the default group it passes the engine's validation, and
 *   `draw` is a form `formsFor` allows for it, with a direction it has (`normalizeDraw`).
 * - At most 24 tiles; the same chart (canonical request and drawing) once.
 * Titles, captions and methods are not stored: they are written from the request in the
 * language shown (`texts.ts`).
 */
import { validateRequest } from '../../engine/aggregate/index.ts';
import { DEFAULT_GROUP } from '../data/group.ts';
import {
  exactKeys,
  isObj,
  loadList,
  localStore,
  parseList,
  serializeList,
  writeList,
  type Failure,
  type ListSpec,
  type Problem,
  type Store,
} from '../storage/list.ts';
import { compose, type Body } from '../views/registry.ts';
import { expressible, FORMS, normalizeDraw, sameChartKey, type Draw } from './config.ts';

export type { Failure, Problem, Store };

export const DASHBOARD_KEY = 'cl-dashboard';
export const DASHBOARD_VERSION = 1;
export const DASHBOARD_MAX = 24;

export interface Tile {
  id: string;
  kind: 'aggregate';
  body: Body;
  draw: Draw;
}

export const DASHBOARD_STORE: Store = localStore(DASHBOARD_KEY);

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

const SPEC: ListSpec<Tile> = {
  version: DASHBOARD_VERSION,
  items: 'tiles',
  max: DASHBOARD_MAX,
  entry: (e, kept) => {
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
    const tile: Tile = {
      id: e['id'] as string,
      kind: 'aggregate',
      body: e['body'] as Body,
      draw: e['draw'] as Draw,
    };
    return find(kept, tile.body, tile.draw) ? null : tile;
  },
};

export const parseDashboard = (raw: string | null): { list: Tile[]; problem: Problem } =>
  parseList(SPEC, raw);
export const serializeDashboard = (list: readonly Tile[]) => serializeList(SPEC, list);
export const loadDashboard = (store: Store, clean = true) => loadList(SPEC, store, clean);

/** The tile showing the same chart (canonical request and normalized drawing), if any. */
export function find(list: readonly Tile[], body: Body, draw: Draw): Tile | null {
  const k = sameChartKey(body, draw);
  if (!k) return null;
  return list.find((t) => sameChartKey(t.body, t.draw) === k) ?? null;
}

export type DashError = Failure | 'full' | 'duplicate' | 'invalid' | 'missing';
export type DashResult = (
  { ok: true; list: Tile[] } | { ok: false; list: Tile[]; error: DashError }
) & {
  /** What the stored value had wrong before this change (the write keeps only good tiles). */
  problem: Problem;
};

const write = (
  store: Store,
  change: (list: Tile[]) => Tile[] | { error: DashError },
): DashResult => {
  const before = loadList(SPEC, store, false);
  const r = writeList<Tile, DashError>(SPEC, store, change);
  return { ...r, problem: before.failure ? null : before.problem } as DashResult;
};

/** Add a chart at the end (or at `at`, for an undo). The drawing is normalized first. */
export function addTile(store: Store, id: string, body: Body, draw: Draw, at?: number): DashResult {
  return write(store, (list) => {
    const d = normalizeDraw(body, draw);
    if (tileProblem(body, d) !== null) return { error: 'invalid' };
    if (find(list, body, d)) return { error: 'duplicate' };
    if (list.length >= DASHBOARD_MAX) return { error: 'full' };
    if (list.some((t) => t.id === id)) return { error: 'invalid' };
    const tile: Tile = { id, kind: 'aggregate', body: structuredClone(body), draw: d };
    // an index past the end (other tiles removed meanwhile) puts it last
    const i = at ?? list.length;
    return [...list.slice(0, i), tile, ...list.slice(i)];
  });
}

export function removeTile(store: Store, id: string): DashResult {
  return write(store, (list) =>
    list.some((t) => t.id === id) ? list.filter((t) => t.id !== id) : { error: 'missing' },
  );
}
