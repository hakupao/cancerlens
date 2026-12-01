'use client';

/**
 * The dashboard in memory, for the Charts and Dashboard pages: the list read from `cl-dashboard`
 * (`dashboard.ts`), read on mount and again when another tab writes it (`storage` event); every
 * change reads the stored list first and writes it back. The last notice (a problem of reading,
 * a failed change) is kept for the page to show.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import type { Body } from '../views/registry.ts';
import type { Draw } from './config.ts';
import {
  addTile,
  DASHBOARD_KEY,
  DASHBOARD_STORE,
  loadDashboard,
  removeTile,
  serializeDashboard,
  type DashError,
  type DashResult,
  type Problem,
  type Tile,
} from './dashboard.ts';

export type DashNotice =
  { kind: 'read'; problem: NonNullable<Problem> } | { kind: 'failed'; error: DashError };

interface DashState {
  list: Tile[];
  /** The list has been read (nothing is shown as empty before). */
  loaded: boolean;
  /** The storage cannot be read at all. */
  unavailable: boolean;
  notice: DashNotice | null;
}

export const useDashboard = create<DashState>()(() => ({
  list: [],
  loaded: false,
  unavailable: false,
  notice: null,
}));

/** Read the stored list (on mount, and when another tab writes it). `clean`: the dashboard page
 * removes what cannot be read and says so; every other page only reads. */
export function readDashboard(clean: boolean): void {
  const r = loadDashboard(DASHBOARD_STORE, clean);
  useDashboard.setState((s) => ({
    list: r.list,
    loaded: true,
    unavailable: r.failure !== null,
    // a problem of reading replaces the last notice; otherwise the last one stays
    notice: clean && r.problem ? { kind: 'read', problem: r.problem } : s.notice,
  }));
}

function after(r: DashResult): DashResult {
  useDashboard.setState({
    list: r.list,
    loaded: true,
    ...(r.ok ? {} : { notice: { kind: 'failed', error: r.error } }),
  });
  return r;
}

export function newTileId(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Add a chart (at the end, or at `at` with its old id, for an undo). */
export const addToDashboard = (body: Body, draw: Draw, at?: number, id = newTileId()) =>
  after(addTile(DASHBOARD_STORE, id, body, draw, at));

export const removeFromDashboard = (id: string) => after(removeTile(DASHBOARD_STORE, id));

export const clearDashboardNotice = () => useDashboard.setState({ notice: null });

/** Read the list on mount and whenever another tab writes it (`clean`: see readDashboard). */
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
 * data is there), writing the rest back and saying how many went. */
export function pruneDashboard(bad: (t: Tile) => boolean): void {
  const r = loadDashboard(DASHBOARD_STORE);
  if (r.failure) return;
  const keep = r.list.filter((t) => !bad(t));
  const dropped = r.list.length - keep.length;
  if (!dropped) return;
  try {
    DASHBOARD_STORE.set(serializeDashboard(keep));
  } catch {
    // shown without them anyway; the next successful write stores the cleaned list
  }
  useDashboard.setState((s) => {
    const before =
      s.notice?.kind === 'read' && s.notice.problem.kind === 'dropped' ? s.notice.problem.count : 0;
    return {
      list: keep,
      notice: { kind: 'read', problem: { kind: 'dropped', count: dropped + before } },
    };
  });
}
