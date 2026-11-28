'use client';

/**
 * Column state of the data table: which columns are shown, in which order, at which width, and
 * which are pinned (the subject key). The page and the grid read and change it only through
 * `useColumnState`; nothing else knows how it is stored. It is kept in memory: it lasts while the
 * page is open (across tables, pages and languages), a reload starts from the defaults, and
 * nothing is written to localStorage.
 */
import { useMemo } from 'react';
import { create } from 'zustand';
import type { ColumnMeta, TableMeta } from './columns';

/** Width limits of a column, px. */
export const MIN_WIDTH = 56;
export const MAX_WIDTH = 640;
export const WIDTH_STEP = 24;
export const clampWidth = (w: number) => Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, w)));

export interface StoredColumns {
  /** Column names in display order (null: the default order). */
  order: string[] | null;
  hidden: string[];
  widths: Record<string, number>;
}
export const NONE: StoredColumns = { order: null, hidden: [], widths: {} };

const useStore = create<{ tables: Record<string, StoredColumns> }>()(() => ({ tables: {} }));
const change = (key: string, f: (s: StoredColumns) => StoredColumns) =>
  useStore.setState((st) => {
    const cur = st.tables[key] ?? NONE;
    return { tables: { ...st.tables, [key]: f(cur) } };
  });

/*
 * The rules, as pure functions of the stored state: every caller goes through them, so the
 * subject key can never be hidden or moved, whoever asks.
 */

/** Shown column names in display order: the pinned key first, hidden ones left out. */
export function shownColumns(meta: TableMeta, s: StoredColumns): string[] {
  const pinned = meta.subjectKey;
  const order = s.order ?? meta.columns.map((c) => c.name);
  const known = new Set(meta.columns.map((c) => c.name));
  return [
    ...pinned,
    ...order.filter((n) => known.has(n) && !pinned.includes(n) && !s.hidden.includes(n)),
  ];
}

/** Hide or show a column. The pinned key is never hidden. */
export function withHidden(
  meta: TableMeta,
  s: StoredColumns,
  name: string,
  hide: boolean,
): StoredColumns {
  if (meta.subjectKey.includes(name) || !meta.columns.some((c) => c.name === name)) return s;
  const rest = s.hidden.filter((x) => x !== name);
  return { ...s, hidden: hide ? [...rest, name] : rest };
}

/** Move a shown, unpinned column to a display position among the unpinned ones; the pinned
 * key never moves and nothing moves before it. */
export function withMove(
  meta: TableMeta,
  s: StoredColumns,
  name: string,
  to: number,
): StoredColumns {
  const pinned = meta.subjectKey;
  const names = shownColumns(meta, s).filter((n) => !pinned.includes(n));
  const from = names.indexOf(name);
  const target = to - pinned.length;
  if (from < 0 || target < 0 || target >= names.length) return s;
  names.splice(from, 1);
  names.splice(target, 0, name);
  const hidden = (s.order ?? meta.columns.map((x) => x.name)).filter((n) => s.hidden.includes(n));
  return { ...s, order: [...pinned, ...names, ...hidden] };
}

/** Set a column's width, within the limits. */
export const withWidth = (s: StoredColumns, name: string, px: number): StoredColumns => ({
  ...s,
  widths: { ...s.widths, [name]: clampWidth(px) },
});

export interface ColumnState {
  /** Shown columns in display order: the pinned subject key first. */
  columns: ColumnMeta[];
  /** Width of each shown column, px. */
  widths: number[];
  /** How many of the first columns are pinned. */
  pinned: number;
  /** Names of the pinned columns. */
  pinnedNames: string[];
  hidden: string[];
  /** The width of a column (shown or not). */
  widthOf: (name: string) => number;
  setWidth: (name: string, px: number) => void;
  /** Move a shown, unpinned column to a display position (among the unpinned ones). */
  move: (name: string, to: number) => void;
  setHidden: (name: string, hidden: boolean) => void;
  showAll: () => void;
  /** Default order, visibility and widths. */
  reset: () => void;
}

/**
 * The column state of one table. `defaultWidth` gives a column's width before it is changed;
 * the pinned columns are the table's subject key and are never hidden or moved.
 */
export function useColumnState(
  key: string,
  meta: TableMeta,
  defaultWidth: (c: ColumnMeta) => number,
): ColumnState {
  const stored = useStore((s) => s.tables[key]) ?? NONE;
  const pinnedNames = meta.subjectKey;
  const byName = useMemo(() => new Map(meta.columns.map((c) => [c.name, c])), [meta]);
  const columns = useMemo(
    () => shownColumns(meta, stored).map((n) => byName.get(n)!),
    [meta, stored, byName],
  );
  const widthOf = (name: string) => {
    const c = byName.get(name);
    return stored.widths[name] ?? (c ? defaultWidth(c) : MIN_WIDTH);
  };
  return {
    columns,
    widths: columns.map((c) => widthOf(c.name)),
    pinned: pinnedNames.length,
    pinnedNames,
    hidden: stored.hidden,
    widthOf,
    setWidth: (name, px) => change(key, (s) => withWidth(s, name, px)),
    move: (name, to) => change(key, (s) => withMove(meta, s, name, to)),
    setHidden: (name, hide) => change(key, (s) => withHidden(meta, s, name, hide)),
    showAll: () => change(key, (s) => ({ ...s, hidden: [] })),
    reset: () => change(key, () => ({ ...NONE })),
  };
}
