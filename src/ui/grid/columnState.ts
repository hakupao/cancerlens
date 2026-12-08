'use client';

/**
 * Column state of the data table: which columns are shown, in which order, at which width, and
 * which are pinned (the subject key), and which ADSL columns are joined (record-level ADaM
 * tables). The page and the grid read and change it only through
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
  /** Joined ADSL columns that are shown, by name (`ADSL.SEX`); a state without it has none. */
  joined?: string[];
}
export const NONE: StoredColumns = { order: null, hidden: [], widths: {} };

const useStore = create<{ tables: Record<string, StoredColumns> }>()(() => ({ tables: {} }));
const change = (key: string, f: (s: StoredColumns) => StoredColumns) =>
  useStore.setState((st) => {
    const cur = st.tables[key] ?? NONE;
    return { tables: { ...st.tables, [key]: f(cur) } };
  });

/** Columns the table shows by default right after another column, before the dataset's own
 * order puts them: ADRS's results after the parameter, so they are on the first screen (D58 ⑤).
 * Only the screen: the CSV keeps the dataset's order until a column is moved (`csvColumns`). */
const SHOWN_AFTER: Record<string, { after: string; move: string[] }> = {
  'adam|ADRS': { after: 'PARAM', move: ['AVALC', 'AVAL'] },
};

/** The table's default display order of its own columns. */
export function defaultOrder(meta: TableMeta): string[] {
  const names = meta.columns.map((c) => c.name);
  const rule = SHOWN_AFTER[`${meta.layer}|${meta.table}`];
  if (!rule || !names.includes(rule.after)) return names;
  const move = rule.move.filter((n) => names.includes(n));
  const rest = names.filter((n) => !move.includes(n));
  const at = rest.indexOf(rule.after) + 1;
  return [...rest.slice(0, at), ...move, ...rest.slice(at)];
}

/*
 * The rules, as pure functions of the stored state: every caller goes through them, so the
 * subject key can never be hidden or moved, whoever asks.
 */

/** The joined columns that are shown (names the table can join only). */
export const joinedColumns = (meta: TableMeta, s: StoredColumns): string[] =>
  (s.joined ?? []).filter((n) => meta.joinable.some((c) => c.name === n));

/** Shown column names in display order: the pinned key first, hidden ones left out, joined
 * columns where they were put. */
export function shownColumns(meta: TableMeta, s: StoredColumns): string[] {
  const pinned = meta.subjectKey;
  const order = s.order ?? defaultOrder(meta);
  const joined = joinedColumns(meta, s);
  const known = new Set([...meta.columns.map((c) => c.name), ...joined]);
  return [
    ...pinned,
    ...order.filter((n) => known.has(n) && !pinned.includes(n) && !s.hidden.includes(n)),
    ...joined.filter((n) => !order.includes(n)),
  ];
}

/**
 * Show or remove a joined column. A newly shown one goes after every shown column; a removed one
 * leaves no trace (place and width), so shown again it is last again.
 */
export function withJoined(
  meta: TableMeta,
  s: StoredColumns,
  name: string,
  show: boolean,
): StoredColumns {
  const cur = joinedColumns(meta, s);
  if (!meta.joinable.some((c) => c.name === name) || cur.includes(name) === show) return s;
  const base = (s.order ?? defaultOrder(meta)).filter((n) => n !== name);
  if (!show) {
    const widths = { ...s.widths };
    delete widths[name];
    return {
      ...s,
      joined: cur.filter((n) => n !== name),
      order: s.order ? base : null,
      widths,
    };
  }
  const shown = shownColumns(meta, s);
  const after = base.indexOf(shown[shown.length - 1]!);
  return {
    ...s,
    joined: [...cur, name],
    // the default order shows a new joined column last too: it stays the default (`csvColumns`)
    order: s.order ? [...base.slice(0, after + 1), name, ...base.slice(after + 1)] : null,
  };
}

/** Hide or show a column. The pinned key is never hidden; hiding a joined column removes it. */
export function withHidden(
  meta: TableMeta,
  s: StoredColumns,
  name: string,
  hide: boolean,
): StoredColumns {
  if (meta.joinable.some((c) => c.name === name)) return withJoined(meta, s, name, !hide);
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
  const hidden = (s.order ?? defaultOrder(meta)).filter((n) => s.hidden.includes(n));
  return { ...s, order: [...pinned, ...names, ...hidden] };
}

/** The shown columns in the order the CSV writes them: the dataset's own order (the pinned key
 * first, joined columns last) until a column has been moved, then the display order. */
export const csvColumns = (meta: TableMeta, s: StoredColumns): string[] =>
  shownColumns(meta, s.order ? s : { ...s, order: meta.columns.map((c) => c.name) });

/** Show every column of the table itself; joined columns stay as they are. */
export const withAllShown = (s: StoredColumns): StoredColumns => ({ ...s, hidden: [] });

/** Set a column's width, within the limits. */
export const withWidth = (s: StoredColumns, name: string, px: number): StoredColumns => ({
  ...s,
  widths: { ...s.widths, [name]: clampWidth(px) },
});

export interface ColumnState {
  /** Shown columns in display order: the pinned subject key first. */
  columns: ColumnMeta[];
  /** The same in the CSV's order (`csvColumns`). */
  csv: ColumnMeta[];
  /** Width of each shown column, px. */
  widths: number[];
  /** How many of the first columns are pinned. */
  pinned: number;
  /** Names of the pinned columns. */
  pinnedNames: string[];
  hidden: string[];
  /** Joined columns that are shown. */
  joined: string[];
  /** The width of a column (shown or not). */
  widthOf: (name: string) => number;
  setWidth: (name: string, px: number) => void;
  /** Move a shown, unpinned column to a display position (among the unpinned ones). */
  move: (name: string, to: number) => void;
  setHidden: (name: string, hidden: boolean) => void;
  /** Show or remove a joined column. */
  setJoined: (name: string, show: boolean) => void;
  /** Show every column of the table itself (joined columns stay as they are). */
  showAll: () => void;
  /** Default order, visibility and widths; no joined column. */
  reset: () => void;
}

/** The names of a table's shown joined columns, joined with `|` (a string, so it changes only
 * when they do). */
export const useColumnJoined = (key: string, meta: TableMeta): string =>
  useStore((s) => joinedColumns(meta, s.tables[key] ?? NONE).join('|'));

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
  const byName = useMemo(
    () => new Map([...meta.columns, ...meta.joinable].map((c) => [c.name, c])),
    [meta],
  );
  const columns = useMemo(
    () => shownColumns(meta, stored).map((n) => byName.get(n)!),
    [meta, stored, byName],
  );
  const widthOf = (name: string) => {
    const c = byName.get(name);
    return stored.widths[name] ?? (c ? defaultWidth(c) : MIN_WIDTH);
  };
  const csv = useMemo(
    () => csvColumns(meta, stored).map((n) => byName.get(n)!),
    [meta, stored, byName],
  );
  return {
    columns,
    csv,
    widths: columns.map((c) => widthOf(c.name)),
    pinned: pinnedNames.length,
    pinnedNames,
    hidden: stored.hidden,
    joined: joinedColumns(meta, stored),
    widthOf,
    setWidth: (name, px) => change(key, (s) => withWidth(s, name, px)),
    move: (name, to) => change(key, (s) => withMove(meta, s, name, to)),
    setHidden: (name, hide) => change(key, (s) => withHidden(meta, s, name, hide)),
    setJoined: (name, show) => change(key, (s) => withJoined(meta, s, name, show)),
    showAll: () => change(key, withAllShown),
    reset: () => change(key, () => ({ ...NONE })),
  };
}
