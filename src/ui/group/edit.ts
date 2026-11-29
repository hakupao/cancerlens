/**
 * Editing the current group (docs/request-protocol.md §1) one top-level condition at a time.
 * Pure: every function returns a new group and leaves its input alone.
 *
 * - The top-level conditions of a group are the children of its `where` when that is an `and`;
 *   a group whose `where` is anything else is one condition as a whole.
 * - Adding a condition appends it to the top-level `and` (or makes `{ and: [where, condition] }`
 *   of another `where`), so repeated filters never nest deeper than one level each.
 * - A column's own condition is a top-level condition every leaf of which is on that field
 *   (through and / or / not / exists). When there is exactly one, and the field appears nowhere
 *   else, a new filter of the column replaces it; otherwise the new one is appended and the field
 *   is said to be constrained elsewhere.
 * - Removing a top-level condition takes it out of the `and`; the last one leaves `{ and: [] }`.
 */
import type { Group } from '../../engine/query/index.ts';

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** The fields a condition reads (every leaf, at any depth). */
export function fieldsOf(node: unknown, out: Set<string> = new Set()): Set<string> {
  if (!isObj(node)) return out;
  if (typeof node['field'] === 'string') out.add(node['field']);
  for (const k of ['and', 'or'] as const) {
    const list = node[k];
    if (Array.isArray(list)) for (const c of list) fieldsOf(c, out);
  }
  if ('not' in node) fieldsOf(node['not'], out);
  if ('exists' in node) fieldsOf(node['where'], out);
  return out;
}

/** The top-level conditions: the children of an `and`, or null when `where` is not an `and`. */
export function topConditions(group: Group): readonly unknown[] | null {
  const w: unknown = group.where;
  return isObj(w) && Array.isArray(w['and']) ? (w['and'] as unknown[]) : null;
}

/** Where a new condition on `field` goes: in place of the column's own condition, or appended
 * (constrained: the field is used by another condition of the group). */
export type Placement =
  { mode: 'replace'; index: number } | { mode: 'append'; constrained: boolean };

export function placement(group: Group, field: string): Placement {
  const top = topConditions(group);
  if (!top) return { mode: 'append', constrained: fieldsOf(group.where).has(field) };
  const own: number[] = [];
  let elsewhere = false;
  top.forEach((c, i) => {
    const fs = fieldsOf(c);
    if (fs.size === 1 && fs.has(field)) own.push(i);
    else if (fs.has(field)) elsewhere = true;
  });
  if (own.length === 1 && !elsewhere) return { mode: 'replace', index: own[0]! };
  return { mode: 'append', constrained: own.length > 0 || elsewhere };
}

/** The group with a condition added at its placement. */
export function withCondition(group: Group, condition: unknown, at: Placement): Group {
  const top = topConditions(group);
  if (!top) return { ...group, where: { and: [group.where, condition] } as Group['where'] };
  const kids = [...top];
  if (at.mode === 'replace' && at.index >= 0 && at.index < kids.length) kids[at.index] = condition;
  else kids.push(condition);
  return { ...group, where: { and: kids } as Group['where'] };
}

/** The group without its top-level condition `index` (a group whose `where` is not an `and` is
 * returned as it is). */
export function withoutCondition(group: Group, index: number): Group {
  const top = topConditions(group);
  if (!top || index < 0 || index >= top.length) return group;
  return { ...group, where: { and: top.filter((_, i) => i !== index) } as Group['where'] };
}

/**
 * What a filter of `field` counts on and where its condition goes: the group itself, or, when the
 * new condition replaces the column's own one, the group without that condition (so every value
 * of the column can be chosen again).
 */
export function filterBase(group: Group, field: string): { base: Group; at: Placement } {
  const at = placement(group, field);
  return { base: at.mode === 'replace' ? withoutCondition(group, at.index) : group, at };
}
