/**
 * The masks behind a group and behind a record-level condition, for the layers above the query
 * (aggregation, the record tables). Same compiler and evaluator as `evaluate`: no second set of
 * semantics.
 */
import { evalNode } from './mask.ts';
import type { Prepared } from './prepare.ts';
import type { QueryError } from './types.ts';
import { compileCondition, type Compiled, type CompiledGroup } from './validate.ts';

/** Population ∩ condition of a compiled group, as a 0/1 mask over subjects (ADSL order). */
export function groupMask(
  prepared: Prepared,
  g: CompiledGroup,
): { mask: Uint8Array; base: number; count: number } {
  const pop = prepared.populations.get(g.population)!;
  const root = evalNode(g.where, prepared, null);
  const mask = new Uint8Array(prepared.n);
  let base = 0;
  let count = 0;
  for (let s = 0; s < prepared.n; s++) {
    if (!pop[s]) continue;
    base++;
    if (root[s]) {
      mask[s] = 1;
      count++;
    }
  }
  return { mask, base, count };
}

/** Indexes of the records of `dataset` that satisfy a compiled record-level condition (or every
 * record when `where` is null) and belong to a subject of the subject dataset, in dataset order. */
export function recordIndexes(prepared: Prepared, dataset: string, where: Compiled | null) {
  const t = prepared.tables.get(dataset);
  const out: number[] = [];
  if (!t) return out;
  const mask = where ? evalNode(where, prepared, t) : null;
  for (let r = 0; r < t.size; r++) if (t.subject[r]! >= 0 && (!mask || mask[r])) out.push(r);
  return out;
}

export type MatchResult = { ok: true; records: number[] } | { ok: false; errors: QueryError[] };

/**
 * The records of one record-level dataset that satisfy `where` (the grammar inside `exists`:
 * only that dataset's fields), as row indexes into the dataset in ascending order. Records whose
 * subject is not in the subject dataset are left out, as `exists` leaves them out. No population
 * is applied. Never throws.
 */
export function matchRecords(prepared: Prepared, dataset: unknown, where: unknown): MatchResult {
  if (typeof dataset !== 'string' || !prepared.catalog.recordDatasets.has(dataset))
    return {
      ok: false,
      errors: [
        {
          code: 'EXISTS_DATASET',
          path: 'dataset',
          message: `a dataset with several records per subject, got ${typeof dataset === 'string' ? JSON.stringify(dataset) : typeof dataset}`,
        },
      ],
    };
  const c = compileCondition(where, prepared.catalog, dataset, 'where');
  if (!c.node) return { ok: false, errors: c.errors };
  return { ok: true, records: recordIndexes(prepared, dataset, c.node) };
}
