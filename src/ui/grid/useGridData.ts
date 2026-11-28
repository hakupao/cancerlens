'use client';

/**
 * The tables of the data page: the specifications are loaded on demand (while the worker runs),
 * and the metadata and subject indexes are built once per data load.
 */
import { useEffect, useMemo, useState } from 'react';
import { useData } from '../data/store';
import type { PipelineResult } from '../../pipeline/index.ts';
import type { LineageSpecs } from '../inspector/lineage';
import type { ColumnSpecs } from './columns';
import type { GridData } from './dataset';

interface Loaded {
  specs: ColumnSpecs;
  lineage: LineageSpecs;
  build: (specs: ColumnSpecs, data: PipelineResult) => GridData;
}
let modules: Promise<Loaded> | null = null;
const load = () =>
  (modules ??= Promise.all([import('./specs'), import('./dataset')]).then(([s, d]) => ({
    specs: s.COLUMN_SPECS,
    lineage: s.LINEAGE_SPECS,
    build: d.buildGridData,
  })));

/** One build per data load (the store keeps the same result object for the page load). */
const built = new WeakMap<PipelineResult, GridData>();
function gridOf(m: Loaded, data: PipelineResult): GridData {
  let g = built.get(data);
  if (!g) {
    g = m.build(m.specs, data);
    built.set(data, g);
  }
  return g;
}

export interface GridLoad {
  grid: GridData | null;
  lineage: LineageSpecs | null;
  failed: boolean;
}

export function useGridData(): GridLoad {
  const data = useData((s) => s.data);
  const failed = useData((s) => s.status === 'error');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    load().then(
      (m) => alive && setLoaded(m),
      () => alive && setError(true),
    );
    return () => {
      alive = false;
    };
  }, []);
  const grid = useMemo(() => (loaded && data ? gridOf(loaded, data) : null), [loaded, data]);
  return { grid, lineage: loaded?.lineage ?? null, failed: failed || error };
}
