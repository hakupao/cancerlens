import type { DerivedDef, FieldDef, Kind, Registry, Value } from '../fields.ts';

/** One searchable field, resolved from the registry. */
export interface FieldInfo {
  id: string;
  kind: Kind;
  /** The dataset whose records hold the value; null for a subject-level field (the subject
   * dataset itself, or a derived field). */
  table: string | null;
  /** Variable to read from the rows; null for a derived field (computed in prepare). */
  variable: string | null;
  /** JavaScript type of every value. */
  type: 'string' | 'number';
  /** category / ordinal with a closed list: the values in display order; else null. */
  values: readonly Value[] | null;
  /** Position of each value in `values` (ordinal comparison, canonical order). */
  rank: ReadonlyMap<Value, number> | null;
  /** flag: how "no" is written. */
  no: 'N' | null;
  derived: DerivedDef | null;
}

export interface Catalog {
  registry: Registry;
  subjectDataset: string;
  key: string;
  fields: ReadonlyMap<string, FieldInfo>;
  /** Datasets with several records per subject (everything but the subject dataset). */
  recordDatasets: ReadonlySet<string>;
}

function info(
  def: FieldDef | DerivedDef,
  table: string | null,
  variable: string | null,
): FieldInfo {
  const values = def.kind === 'category' || def.kind === 'ordinal' ? (def.values ?? null) : null;
  const numeric = def.kind === 'number' || def.kind === 'date';
  const first = values?.[0];
  return {
    id: def.id,
    kind: def.kind,
    table,
    variable,
    type: numeric || typeof first === 'number' ? 'number' : 'string',
    values,
    rank: values ? new Map(values.map((v, i) => [v, i])) : null,
    no: def.kind === 'flag' ? (def.no ?? null) : null,
    derived: 'from' in def ? def : null,
  };
}

const CACHE = new WeakMap<Registry, Catalog>();

/** Index a registry once (cached per registry object). */
export function catalogOf(registry: Registry): Catalog {
  const hit = CACHE.get(registry);
  if (hit) return hit;
  const subjectDataset = registry.subjects.dataset;
  const fields = new Map<string, FieldInfo>();
  for (const f of registry.fields) {
    const table = f.dataset === subjectDataset ? null : f.dataset;
    fields.set(f.id, info(f, table, f.variable));
  }
  for (const d of registry.derived) fields.set(d.id, info(d, null, null));
  const catalog: Catalog = {
    registry,
    subjectDataset,
    key: registry.subjects.key,
    fields,
    recordDatasets: new Set(registry.datasets.filter((d) => d !== subjectDataset)),
  };
  CACHE.set(registry, catalog);
  return catalog;
}
