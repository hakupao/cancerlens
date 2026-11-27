/**
 * The evaluator's core: a compiled condition becomes a 0/1 mask over subjects (subject-level
 * nodes) or over the records of one dataset (nodes inside `exists`). Missing values never satisfy
 * a comparison; `not` is the complement of its child in the same universe.
 */
import type { Value } from '../fields.ts';
import type { Compiled } from './validate.ts';

/** One record-level dataset: which subject each record belongs to (-1: not in the subject
 * dataset) and its columns by variable. */
export interface Table {
  size: number;
  subject: Int32Array;
  columns: Map<string, Value[]>;
}

export interface Columns {
  /** Number of subjects. */
  n: number;
  /** Subject-level values by field id, in subject order. */
  subjectColumns: Map<string, Value[]>;
  tables: Map<string, Table>;
}

/** Called once per node after it is evaluated. `inner` is the record mask of an `exists`. */
export type OnNode = (
  node: Compiled,
  mask: Uint8Array,
  table: Table | null,
  inner: Uint8Array | null,
) => void;

const EMPTY: Value[] = [];

export function evalNode(node: Compiled, data: Columns, table: Table | null, on?: OnNode) {
  const size = table ? table.size : data.n;
  let out: Uint8Array;
  let inner: Uint8Array | null = null;
  switch (node.t) {
    case 'leaf': {
      const f = node.field;
      const col =
        (table ? table.columns.get(f.variable ?? '') : data.subjectColumns.get(f.id)) ?? EMPTY;
      out = new Uint8Array(size);
      for (let i = 0; i < size; i++) out[i] = node.test(col[i]) ? 1 : 0;
      break;
    }
    case 'and':
    case 'or': {
      out = new Uint8Array(size).fill(node.t === 'and' ? 1 : 0);
      for (const kid of node.kids) {
        const k = evalNode(kid, data, table, on);
        if (node.t === 'and') for (let i = 0; i < size; i++) out[i] = out[i]! & k[i]!;
        else for (let i = 0; i < size; i++) out[i] = out[i]! | k[i]!;
      }
      break;
    }
    case 'not': {
      const k = evalNode(node.kid, data, table, on);
      out = new Uint8Array(size);
      for (let i = 0; i < size; i++) out[i] = k[i] ? 0 : 1;
      break;
    }
    case 'exists': {
      const t = data.tables.get(node.dataset) ?? {
        size: 0,
        subject: new Int32Array(0),
        columns: new Map(),
      };
      inner = evalNode(node.where, data, t, on);
      const count = new Uint32Array(size);
      for (let r = 0; r < t.size; r++) {
        const s = t.subject[r]!;
        if (inner[r] && s >= 0) count[s] = count[s]! + 1;
      }
      out = new Uint8Array(size);
      for (let s = 0; s < size; s++) out[s] = count[s]! >= node.atLeast ? 1 : 0;
      on?.(node, out, null, inner);
      return out;
    }
  }
  on?.(node, out, table, inner);
  return out;
}
