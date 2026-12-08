'use client';

/** Whether the page is narrower than 600 px (a phone): the same query as the CSS of the narrow
 * layouts (the KM reading under its risk table, the response readings). */
import { useSyncExternalStore } from 'react';

export const NARROW_QUERY = '(max-width: 599px)';

const subscribe = (on: () => void) => {
  const q = window.matchMedia(NARROW_QUERY);
  q.addEventListener('change', on);
  return () => q.removeEventListener('change', on);
};

export const useNarrow = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => window.matchMedia(NARROW_QUERY).matches,
    () => false,
  );

/** Whether the page is narrower than 768 px: the stacked Sankey (a phone, and a small tablet
 * where its three columns and their names would scroll sideways); the reserved heights' `stack`
 * width. */
export const STACK_QUERY = '(max-width: 767px)';

const subscribeStack = (on: () => void) => {
  const q = window.matchMedia(STACK_QUERY);
  q.addEventListener('change', on);
  return () => q.removeEventListener('change', on);
};

export const useStack = (): boolean =>
  useSyncExternalStore(
    subscribeStack,
    () => window.matchMedia(STACK_QUERY).matches,
    () => false,
  );

/** Whether the page is narrower than 1024 px (a phone or a tablet): the reserved heights'
 * `tablet` and `narrow` widths. The butterfly plot keeps its narrow layout over all of it, so a
 * width has one layout and one reserved height. */
export const TABLET_QUERY = '(max-width: 1023px)';

const subscribeTablet = (on: () => void) => {
  const q = window.matchMedia(TABLET_QUERY);
  q.addEventListener('change', on);
  return () => q.removeEventListener('change', on);
};

export const useTablet = (): boolean =>
  useSyncExternalStore(
    subscribeTablet,
    () => window.matchMedia(TABLET_QUERY).matches,
    () => false,
  );
