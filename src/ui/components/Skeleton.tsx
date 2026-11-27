'use client';

import { useData } from '../data/store';

/** Placeholder for a value that is still loading. Announced as busy, not read out. */
export function Skeleton({ width }: { width?: string }) {
  return <span className="cl-skeleton" style={width ? { width } : undefined} aria-hidden="true" />;
}

/** A value that is not there yet: a skeleton while the data loads, a dash once loading failed.
 * `failed` overrides the data store's status (for a component rendered from props). */
export function Pending({ width, failed }: { width?: string; failed?: boolean }) {
  const storeFailed = useData((s) => s.status === 'error');
  return (failed ?? storeFailed) ? (
    <span data-pending="failed">–</span>
  ) : (
    <Skeleton width={width} />
  );
}
