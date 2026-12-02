'use client';

/** Whether the page is narrower than 600 px (a phone): the same query as the CSS of the narrow
 * layouts (the KM reading under its risk table, the stacked Sankey, the response readings). */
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
