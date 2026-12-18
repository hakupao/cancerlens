'use client';

/**
 * A part of a page that is drawn after the rest once the data is there (Step 56b): the Analysis
 * page draws its sections one task after another, so no single task draws them all. A held part
 * reads no prepared data, so it shows what it shows while the data loads.
 */
import { createContext, useContext } from 'react';
import { useData } from './store';

export const Held = createContext(false);

/** The prepared data, or null while the part is held. */
export function usePrepared() {
  const prepared = useData((s) => s.prepared);
  return useContext(Held) ? null : prepared;
}

/** The data's status, the data and the prepared data as a part sees them: while it is held, as
 * while the data loads. */
export function useHeldData() {
  const held = useContext(Held);
  const status = useData((s) => s.status);
  const data = useData((s) => s.data);
  const prepared = useData((s) => s.prepared);
  return held && status === 'ready'
    ? { status: 'loading' as const, data: null, prepared: null }
    : { status, data, prepared };
}
