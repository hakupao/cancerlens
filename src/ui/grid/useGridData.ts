'use client';

/**
 * The tables of the data page: the specifications are loaded on demand (while the worker runs),
 * and the metadata and subject indexes are built once per data load: ADaM's with the data, SDTM's
 * and CDASH's once they are there (asked for with `requestLayers`, Step 56b).
 */
import { useEffect, useMemo, useState } from 'react';
import { useData, type DataState } from '../data/store';
import type { TrialData, TrialLayers } from '../data/protocol';
import type { LineageSpecs } from '../inspector/lineage';
import type { ColumnSpecs } from './columns';
import type { GridData } from './dataset';

interface Loaded {
  specs: ColumnSpecs;
  lineage: LineageSpecs;
  build: (specs: ColumnSpecs, data: TrialData) => GridData;
  withLayers: (base: GridData, data: TrialLayers) => GridData;
}
let modules: Promise<Loaded> | null = null;
const load = () =>
  (modules ??= Promise.all([import('./specs'), import('./dataset')]).then(([s, d]) => ({
    specs: s.COLUMN_SPECS,
    lineage: s.LINEAGE_SPECS,
    build: d.buildGridBase,
    withLayers: d.withLayers,
  })));

/** One build per data load (the store keeps the same result objects for the page load). */
const built = new WeakMap<object, GridData>();
function once(key: object, make: () => GridData): GridData {
  let g = built.get(key);
  if (!g) {
    g = make();
    built.set(key, g);
  }
  return g;
}

export interface GridLoad {
  grid: GridData | null;
  lineage: LineageSpecs | null;
  failed: boolean;
  /** SDTM and CDASH: asked for, there, or failed (the store's `layers.status`). */
  layers: DataState['layers']['status'];
}

export function useGridData(): GridLoad {
  const data = useData((s) => s.data);
  const layers = useData((s) => s.layers);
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
  const grid = useMemo(() => {
    if (!loaded || !data) return null;
    const base = once(data, () => loaded.build(loaded.specs, data));
    const more = layers.data;
    return more ? once(more, () => loaded.withLayers(base, more)) : base;
  }, [loaded, data, layers.data]);
  return { grid, lineage: loaded?.lineage ?? null, failed: failed || error, layers: layers.status };
}
