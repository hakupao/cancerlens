/**
 * Index the data once: subjects in subject-dataset order, the records of every other dataset
 * grouped by subject, the derived subject-level fields and the population masks. Each
 * evaluation then only reads columns.
 */
import type { Row } from '../../pipeline/adam/types.ts';
import { FIELDS, type DerivedDef, type Registry, type Value } from '../fields.ts';
import { catalogOf, type Catalog, type FieldInfo } from './catalog.ts';
import { evalNode, type Columns, type Table } from './mask.ts';
import type { Population } from './types.ts';
import { compileCondition } from './validate.ts';

/** Tables linked by the subject key: `AdamData` has this shape. */
export interface TableSet {
  datasets: Record<string, Row[]>;
}

export interface Prepared extends Columns {
  catalog: Catalog;
  /** Subject keys (USUBJID) in subject-dataset row order. */
  ids: string[];
  populations: Map<Population, Uint8Array>;
}

const cell = (v: unknown): Value =>
  typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)) ? v : null;

function rowsOf(data: TableSet, dataset: string): Row[] {
  const d = data.datasets;
  const rows = Object.prototype.hasOwnProperty.call(d, dataset) ? d[dataset] : undefined;
  return Array.isArray(rows) ? rows : [];
}

/** Compare two values of a derived field for max / min: by list order, else numerically. */
function above(f: FieldInfo, a: Value, b: Value): boolean {
  if (f.rank) return (f.rank.get(a) ?? -1) > (f.rank.get(b) ?? -1);
  return typeof a === 'number' && typeof b === 'number' && a > b;
}

function derive(def: DerivedDef, f: FieldInfo, data: Columns, cat: Catalog): Value[] {
  const from = def.from;
  const compiled = compileCondition(from.where, cat, from.dataset, `${def.id}.from.where`);
  if (!compiled.node)
    throw new Error(`field registry: ${def.id}: ${JSON.stringify(compiled.errors)}`);
  const out: Value[] = new Array<Value>(data.n).fill(null);
  const table = data.tables.get(from.dataset);
  if (!table) return out;
  const mask = evalNode(compiled.node, data, table);
  const col = table.columns.get(from.variable) ?? [];
  const map = from.map;
  for (let r = 0; r < table.size; r++) {
    const s = table.subject[r]!;
    if (!mask[r] || s < 0) continue;
    let v: Value = col[r] ?? null;
    if (v !== null && map)
      v = Object.prototype.hasOwnProperty.call(map, String(v)) ? (map[String(v)] ?? null) : null;
    if (v === null) continue;
    const cur = out[s] ?? null;
    if (cur === null) out[s] = v;
    else if (from.reduce === 'max' ? above(f, v, cur) : from.reduce === 'min' && above(f, cur, v))
      out[s] = v;
  }
  return out;
}

/** Build the index. `registry` defaults to spec/fields.json. Records whose subject is not in the
 * subject dataset are kept out of every count; a dataset that is absent is empty. */
export function prepare(data: TableSet, registry: Registry = FIELDS): Prepared {
  const cat = catalogOf(registry);
  const subjects = rowsOf(data, cat.subjectDataset);
  const ids = subjects.map((r) => {
    const k = r[cat.key];
    return typeof k === 'string' ? k : '';
  });
  const index = new Map<string, number>();
  ids.forEach((id, i) => {
    if (!index.has(id)) index.set(id, i);
  });

  const subjectColumns = new Map<string, Value[]>();
  const variables = new Map<string, Set<string>>();
  for (const d of cat.recordDatasets) variables.set(d, new Set());
  for (const f of cat.fields.values()) {
    if (f.variable === null) continue;
    if (f.table === null)
      subjectColumns.set(
        f.id,
        subjects.map((r) => cell(r[f.variable!])),
      );
    else variables.get(f.table)?.add(f.variable);
  }
  for (const d of registry.derived) variables.get(d.from.dataset)?.add(d.from.variable);

  const tables = new Map<string, Table>();
  for (const [dataset, vars] of variables) {
    const rows = rowsOf(data, dataset);
    const subject = new Int32Array(rows.length);
    rows.forEach((r, i) => {
      const k = r[cat.key];
      subject[i] = typeof k === 'string' ? (index.get(k) ?? -1) : -1;
    });
    const columns = new Map<string, Value[]>();
    for (const v of vars)
      columns.set(
        v,
        rows.map((r) => cell(r[v])),
      );
    tables.set(dataset, { size: rows.length, subject, columns });
  }

  const columns: Columns = { n: subjects.length, subjectColumns, tables };
  for (const d of registry.derived) {
    const f = cat.fields.get(d.id)!;
    subjectColumns.set(d.id, derive(d, f, columns, cat));
  }

  const populations = new Map<Population, Uint8Array>();
  // the registry's populations (the trial's four; another registry's own)
  for (const p of Object.keys(registry.populations) as Population[]) {
    const compiled = compileCondition(registry.populations[p], cat, null, `populations.${p}`);
    if (!compiled.node)
      throw new Error(`field registry: population ${p}: ${JSON.stringify(compiled.errors)}`);
    populations.set(p, evalNode(compiled.node, columns, null));
  }
  return { ...columns, catalog: cat, ids, populations };
}
