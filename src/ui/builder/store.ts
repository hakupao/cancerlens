'use client';

/**
 * The dashboard in memory, for the Charts and Dashboard pages: read from `cl-dashboard`
 * (`dashboard.ts`) on mount and again when another tab writes it (`storage` event); every
 * change reads the stored value first and writes it back. The last notice (a problem of reading,
 * a failed change) is kept for the page to show.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import {
  addSpec,
  arrange,
  DASHBOARD_KEY,
  DASHBOARD_STORE,
  dropHeld,
  loadDashboard,
  pinTile,
  placeTiles,
  presetDash,
  removeTile,
  replaceDash,
  restoreTile,
  serializeDashboard,
  undoChange,
  type Dash,
  type DashError,
  type DashResult,
  type Entry,
  type Place,
  type Problem,
  type Tile,
  type TileSpec,
} from './dashboard.ts';
import { DEFAULT_PRESET } from './presets.ts';

export type DashNotice =
  { kind: 'read'; problem: NonNullable<Problem> } | { kind: 'failed'; error: DashError };

interface DashState {
  dash: Dash;
  /** The tiles (`dash.tiles`), for the pages that only look for a chart. */
  list: Tile[];
  /** The dashboard is the reader's own (false: the default preset, not stored yet). */
  stored: boolean;
  /** The dashboard has been read (nothing is shown before). */
  loaded: boolean;
  /** The storage cannot be read at all. */
  unavailable: boolean;
  /** The stored dashboard is of a later version: shown read-only. */
  newer: boolean;
  notice: DashNotice | null;
  /** Counts the failed changes: the grid then takes the layout in memory again (it keeps its
   * own copy, which a refused drag has already changed; `DashboardGrid`). */
  gen: number;
}

const initial = presetDash(DEFAULT_PRESET);
export const useDashboard = create<DashState>()(() => ({
  dash: initial,
  list: initial.tiles,
  stored: false,
  loaded: false,
  unavailable: false,
  newer: false,
  notice: null,
  gen: 0,
}));

/** Read the stored dashboard (on mount, and when another tab writes it). `clean`: the dashboard
 * page removes what cannot be read and says so; every other page only reads. */
export function readDashboard(clean: boolean): void {
  const r = loadDashboard(DASHBOARD_STORE, clean);
  useDashboard.setState((s) => ({
    dash: r.dash,
    list: r.dash.tiles,
    stored: r.stored,
    loaded: true,
    unavailable: r.failure !== null,
    newer: !!r.newer,
    // a problem of reading replaces the last notice; otherwise the last one stays
    notice: clean && r.problem ? { kind: 'read', problem: r.problem } : s.notice,
  }));
}

function after(r: DashResult): DashResult {
  useDashboard.setState((s) => ({
    dash: r.dash,
    list: r.dash.tiles,
    stored: r.stored,
    loaded: true,
    newer: !!r.newer,
    ...(r.ok ? {} : { notice: { kind: 'failed', error: r.error }, gen: s.gen + 1 }),
  }));
  return r;
}

export function newTileId(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Add a chart or a fixed view (last, at the first free place). */
export const addToDashboard = (spec: TileSpec, id = newTileId()) =>
  after(addSpec(DASHBOARD_STORE, id, spec));

export const removeFromDashboard = (id: string) => after(removeTile(DASHBOARD_STORE, id));

/** Put a removed tile back at its index and place (when the stored value changed since). */
export const restoreToDashboard = (tile: Tile, at: number, place: Place) =>
  after(restoreTile(DASHBOARD_STORE, tile, at, place));

/** Keep the places the reader gave the tiles. */
export const placeOnDashboard = (given: readonly Entry[]) =>
  after(placeTiles(DASHBOARD_STORE, given));

/** Pin a tile to the top of the grid, or unpin it. */
export const pinOnDashboard = (id: string, on: boolean) => after(pinTile(DASHBOARD_STORE, id, on));

/** Replace the dashboard (a preset, a reset). */
export const replaceDashboard = (dash: Dash) => after(replaceDash(DASHBOARD_STORE, dash));

/** Remove the stored entries this version cannot show. */
export const dropHeldFromDashboard = () => after(dropHeld(DASHBOARD_STORE));

/** Undo a change by its stored values before and after. */
export const undoDashboard = (afterValue: string | null, before: string | null) =>
  after(undoChange(DASHBOARD_STORE, afterValue, before));

/** Read the dashboard on mount and whenever another tab writes it (`clean`: see readDashboard). */
export function useDashboardSync(clean: boolean): void {
  useEffect(() => {
    readDashboard(clean);
    const on = (e: StorageEvent) => {
      if (e.key === DASHBOARD_KEY || e.key === null) readDashboard(clean);
    };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, [clean]);
}

/** Drop the stored tiles `bad` says cannot be drawn with this data (the dashboard page, once the
 * data is there), writing the rest back and saying how many went. The default preset, not
 * stored, is never written here. */
export function pruneDashboard(bad: (t: Tile) => boolean): void {
  const r = loadDashboard(DASHBOARD_STORE);
  if (r.failure || !r.stored || r.newer) return;
  const tiles = r.dash.tiles.filter((t) => !bad(t));
  const dropped = r.dash.tiles.length - tiles.length;
  if (!dropped) return;
  const dash = { tiles, layout: arrange(tiles, r.dash.layout), held: r.dash.held };
  try {
    DASHBOARD_STORE.set(serializeDashboard(dash));
  } catch {
    // shown without them anyway; the next successful write stores the cleaned dashboard
  }
  useDashboard.setState((s) => {
    const before =
      s.notice?.kind === 'read' && s.notice.problem.kind === 'dropped' ? s.notice.problem.count : 0;
    return {
      dash,
      list: tiles,
      notice: { kind: 'read', problem: { kind: 'dropped', count: dropped + before } },
    };
  });
}
