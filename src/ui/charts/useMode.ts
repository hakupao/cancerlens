'use client';

/**
 * The theme mode in effect (`<html data-theme>`), followed live: a change of choice, of the
 * system setting under "System", or a language switch that re-renders <html>. While the
 * attribute is briefly absent (a re-render), the last mode is kept.
 */
import { useSyncExternalStore } from 'react';
import type { ThemeMode } from './tokens';

let last: ThemeMode | null = null;
const read = (): ThemeMode | null => {
  const v = document.documentElement.getAttribute('data-theme');
  if (v === 'light' || v === 'dark') last = v;
  return last;
};
const subscribe = (notify: () => void) => {
  const mo = new MutationObserver(notify);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => mo.disconnect();
};

export function useMode(): ThemeMode | null {
  return useSyncExternalStore(subscribe, read, () => null);
}
