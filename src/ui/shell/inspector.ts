'use client';

import { create } from 'zustand';

/** Drawer height limits (px, and a share of the viewport) and its default share. */
export const INSPECTOR_MIN = 240;
export const INSPECTOR_MAX_SHARE = 0.7;
export const INSPECTOR_DEFAULT_SHARE = 0.4;
export const INSPECTOR_HEIGHT_KEY = 'cl-inspector-height';

interface InspectorState {
  open: boolean;
  /** Height in px; null = the default share of the viewport. */
  height: number | null;
  /** The element focus returns to when the drawer closes. */
  opener: HTMLElement | null;
  /** performance.now() of the last close (-Infinity = never; 0 would be the page's start). */
  closedAt: number;
  toggle: (opener?: HTMLElement | null) => void;
  close: () => void;
  /** Set the height; `persist` also stores it (at the end of a drag, not on every move). */
  setHeight: (px: number, persist?: boolean) => void;
  /** Bumped to move focus to the tab list of an open drawer. */
  focusTick: number;
  focusTabs: () => void;
}

const storedHeight = (): number | null => {
  try {
    const v = Number(localStorage.getItem(INSPECTOR_HEIGHT_KEY));
    return Number.isFinite(v) && v >= INSPECTOR_MIN ? v : null;
  } catch {
    return null;
  }
};

export const useInspector = create<InspectorState>()((set, get) => ({
  open: false,
  height: null,
  opener: null,
  closedAt: -Infinity,
  focusTick: 0,
  focusTabs: () => set({ focusTick: get().focusTick + 1 }),
  toggle: (opener) => {
    if (get().open) get().close();
    else set({ open: true, opener: opener ?? null, height: get().height ?? storedHeight() });
  },
  close: () => {
    const { opener } = get();
    set({ open: false, opener: null, closedAt: performance.now() });
    opener?.focus();
  },
  setHeight: (px, persist = false) => {
    set({ height: px });
    if (!persist) return;
    try {
      localStorage.setItem(INSPECTOR_HEIGHT_KEY, String(Math.round(px)));
    } catch {
      // storage unavailable
    }
  },
}));
