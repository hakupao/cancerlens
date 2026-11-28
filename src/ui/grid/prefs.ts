'use client';

/**
 * What a visitor changes on the data table besides the columns (./columnState.ts): the header
 * mode, and per table the sort, the grouping and the expanded groups. Kept in memory only (a module
 * store): it lasts while the page is open, across tables, pages and languages, and a reload
 * starts from the defaults. Nothing is written to localStorage.
 */
import { create } from 'zustand';
import type { Sort } from './model.ts';

export interface TablePrefs {
  sort: Sort | null;
  groupBy: string | null;
  expanded: string[];
}
const EMPTY: TablePrefs = {
  sort: null,
  groupBy: null,
  expanded: [],
};

interface PrefsState {
  headers: 'label' | 'name';
  tables: Record<string, TablePrefs>;
  setHeaders: (m: 'label' | 'name') => void;
  update: (key: string, f: (p: TablePrefs) => Partial<TablePrefs>) => void;
}

export const useGridPrefs = create<PrefsState>()((set) => ({
  headers: 'label',
  tables: {},
  setHeaders: (headers) => set({ headers }),
  update: (key, f) =>
    set((s) => {
      const cur = s.tables[key] ?? EMPTY;
      return { tables: { ...s.tables, [key]: { ...cur, ...f(cur) } } };
    }),
}));

export const prefsOf = (tables: Record<string, TablePrefs>, key: string): TablePrefs =>
  tables[key] ?? EMPTY;
