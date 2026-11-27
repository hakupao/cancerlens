import { evalNode, type OnNode, type Table } from './mask.ts';
import type { Prepared } from './prepare.ts';
import type { EvaluateResult, NodeCount } from './types.ts';
import { compileGroup } from './validate.ts';

/** Subjects and records of a record-level mask that belong to population subjects. */
function recordCounts(mask: Uint8Array, table: Table, keep: Uint8Array, n: number) {
  const seen = new Uint8Array(n);
  let subjects = 0;
  let records = 0;
  for (let r = 0; r < table.size; r++) {
    const s = table.subject[r]!;
    if (!mask[r] || s < 0 || !keep[s]) continue;
    records++;
    if (!seen[s]) {
      seen[s] = 1;
      subjects++;
    }
  }
  return { subjects, records };
}

/**
 * Evaluate a group: population ∩ condition, with the count of every node (that node alone ∩
 * population). An invalid group returns its errors and is not evaluated. Never throws.
 */
export function evaluate(prepared: Prepared, group: unknown): EvaluateResult {
  const { errors, group: g } = compileGroup(group, prepared.catalog);
  if (!g) return { ok: false, errors };
  const n = prepared.n;
  const pop = prepared.populations.get(g.population)!;
  const nodes = new Array<NodeCount>(g.size);
  const on: OnNode = (node, mask, table, inner) => {
    if (node.t === 'exists') {
      const hit = new Uint8Array(n);
      let subjects = 0;
      for (let s = 0; s < n; s++) {
        if (!mask[s] || !pop[s]) continue;
        hit[s] = 1;
        subjects++;
      }
      const t = prepared.tables.get(node.dataset);
      const records = t && inner ? recordCounts(inner, t, hit, n).records : 0;
      nodes[node.idx] = { path: node.path, subjects, records };
    } else if (table) {
      nodes[node.idx] = { path: node.path, ...recordCounts(mask, table, pop, n) };
    } else {
      let subjects = 0;
      for (let s = 0; s < n; s++) if (mask[s] && pop[s]) subjects++;
      nodes[node.idx] = { path: node.path, subjects };
    }
  };
  const root = evalNode(g.where, prepared, null, on);
  const subjects: string[] = [];
  let base = 0;
  for (let s = 0; s < n; s++) {
    if (!pop[s]) continue;
    base++;
    if (root[s]) subjects.push(prepared.ids[s]!);
  }
  return { ok: true, population: g.population, base, count: subjects.length, subjects, nodes };
}
