/**
 * The explore page's draft: a group (docs/request-protocol.md §1) being edited, as a tree that
 * mirrors the JSON node for node and gives every node a stable key (never written to the JSON).
 * Pure: every edit returns a new draft and leaves its input alone.
 *
 * - **Lossless.** `fromGroup` keeps every node as written (leaf values, list order, an explicit
 *   `atLeast`), so `toGroup(fromGroup(g))` is `g` again for any valid group, and so is its
 *   canonical form. Anything that is not a node shape the builder knows is kept verbatim as a
 *   `raw` node (only a stored or hand-made group can hold one).
 * - **One validator.** A draft may be incomplete (no field chosen, an empty list, a number not
 *   yet typed); it is written to JSON as it is, and the engine's `validate` says what is wrong.
 *   `errors.ts` puts each error at its input.
 * - **Limits** count exactly as `validate` does: the root is depth 1, every child one deeper
 *   (the `where` of an `exists` too), at most 12 levels and 500 nodes. An edit that would cross
 *   them is not offered (`canAdd`, `canWrap`).
 */
import { LIMITS, OPS, type Group, type Op, type Population } from '../../engine/query/index.ts';
import type { FieldLookup, PickField } from './fieldset.ts';

export type Connective = 'and' | 'or';

/** A node of the draft. A leaf whose `field` is null has no field chosen yet; `value` undefined
 * means the leaf has no `value` key. `atLeast` undefined: the `exists` has no `atLeast` key. */
export type DNode =
  | { key: string; t: Connective; kids: DNode[] }
  | { key: string; t: 'not'; kid: DNode }
  | { key: string; t: 'exists'; dataset: string; atLeast: unknown; where: DNode }
  | { key: string; t: 'leaf'; field: string | null; op: string | null; value: unknown }
  | { key: string; t: 'raw'; raw: unknown };

export interface Draft {
  v: unknown;
  population: unknown;
  where: DNode;
}

let counter = 0;
/** A key unique in this page load. */
export const newKey = () => `n${(counter += 1).toString(36)}`;

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const has = (o: Obj, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const keysAre = (o: Obj, required: string[], optional: string[] = []) =>
  required.every((k) => has(o, k)) &&
  Object.keys(o).every((k) => required.includes(k) || optional.includes(k));

/** A condition as a draft node; shapes the builder does not know become `raw`. */
export function fromCondition(x: unknown): DNode {
  const key = newKey();
  if (isObj(x)) {
    for (const k of ['and', 'or'] as const)
      if (keysAre(x, [k]) && Array.isArray(x[k]))
        return { key, t: k, kids: (x[k] as unknown[]).map(fromCondition) };
    if (keysAre(x, ['not'])) return { key, t: 'not', kid: fromCondition(x['not']) };
    if (keysAre(x, ['exists', 'where'], ['atLeast']) && typeof x['exists'] === 'string')
      return {
        key,
        t: 'exists',
        dataset: x['exists'],
        atLeast: has(x, 'atLeast') ? x['atLeast'] : undefined,
        where: fromCondition(x['where']),
      };
    if (
      keysAre(x, ['field', 'op'], ['value']) &&
      typeof x['field'] === 'string' &&
      typeof x['op'] === 'string' &&
      (!has(x, 'value') || x['value'] !== undefined)
    )
      return { key, t: 'leaf', field: x['field'], op: x['op'], value: x['value'] };
  }
  return { key, t: 'raw', raw: x };
}

/** A group as a draft. */
export function fromGroup(group: Group): Draft {
  return { v: group.v, population: group.population, where: fromCondition(group.where) };
}

/** The JSON of a draft node. */
export function toCondition(n: DNode): unknown {
  switch (n.t) {
    case 'and':
      return { and: n.kids.map(toCondition) };
    case 'or':
      return { or: n.kids.map(toCondition) };
    case 'not':
      return { not: toCondition(n.kid) };
    case 'exists':
      return n.atLeast === undefined
        ? { exists: n.dataset, where: toCondition(n.where) }
        : { exists: n.dataset, atLeast: n.atLeast, where: toCondition(n.where) };
    case 'leaf': {
      // no field chosen yet: a node without `field`, which the engine reports (NODE_SHAPE)
      const o: Obj = n.field === null ? {} : { field: n.field };
      if (n.op !== null) o['op'] = n.op;
      if (n.value !== undefined) o['value'] = n.value;
      return o;
    }
    case 'raw':
      return n.raw;
  }
}

/** The group a draft stands for (valid or not: see `validate`). */
export function toGroup(d: Draft): unknown {
  return { v: d.v, population: d.population, where: toCondition(d.where) };
}

/** The children of a node, in document order. */
export function kidsOf(n: DNode): DNode[] {
  return n.t === 'and' || n.t === 'or'
    ? n.kids
    : n.t === 'not'
      ? [n.kid]
      : n.t === 'exists'
        ? [n.where]
        : [];
}

/** Path of every node (as the engine writes it: `where.and[1].not`) and the node of every path. */
export interface PathIndex {
  pathOf: Map<string, string>;
  keyOf: Map<string, string>;
  /** The node of every key. */
  node: Map<string, DNode>;
  /** The parent of every key but the root's. */
  parent: Map<string, DNode>;
  /** Depth of every node (root 1). */
  depth: Map<string, number>;
  /** The record dataset a node is inside (the `exists` above it), or null. */
  scope: Map<string, string | null>;
  /** Number of nodes. */
  size: number;
}

export function indexDraft(d: Draft): PathIndex {
  const ix: PathIndex = {
    pathOf: new Map(),
    keyOf: new Map(),
    node: new Map(),
    parent: new Map(),
    depth: new Map(),
    scope: new Map(),
    size: 0,
  };
  const walk = (n: DNode, path: string, depth: number, scope: string | null, up: DNode | null) => {
    ix.pathOf.set(n.key, path);
    ix.keyOf.set(path, n.key);
    ix.node.set(n.key, n);
    if (up) ix.parent.set(n.key, up);
    ix.depth.set(n.key, depth);
    ix.scope.set(n.key, scope);
    ix.size++;
    if (n.t === 'and' || n.t === 'or')
      n.kids.forEach((k, i) => walk(k, `${path}.${n.t}[${i}]`, depth + 1, scope, n));
    else if (n.t === 'not') walk(n.kid, `${path}.not`, depth + 1, scope, n);
    else if (n.t === 'exists') walk(n.where, `${path}.where`, depth + 1, n.dataset, n);
  };
  walk(d.where, 'where', 1, null, null);
  return ix;
}

/** Levels of a subtree (a leaf: 1). */
export function height(n: DNode): number {
  return 1 + Math.max(0, ...kidsOf(n).map(height));
}

/** Nodes of a subtree. */
export function sizeOf(n: DNode): number {
  return 1 + kidsOf(n).reduce((a, k) => a + sizeOf(k), 0);
}

// ---------- building new nodes ----------

/** The operators the builder offers for a field: the kind's operators, without missing-value
 * tests on a flag that writes "no" as null (it has no missing value). */
export function opsFor(f: PickField): Op[] {
  const ops = OPS[f.kind];
  return f.kind === 'flag' && f.no === null
    ? ops.filter((o) => o !== 'isMissing' && o !== 'notMissing')
    : [...ops];
}

/** The value a fresh condition starts with: an empty list (the reader picks), an empty range,
 * "yes" for a flag, nothing for lt / gt (typed in) and the missing-value tests. */
export function startValue(op: Op): unknown {
  switch (op) {
    case 'in':
    case 'notIn':
      return [];
    case 'between':
      return {};
    case 'is':
      return 'Y';
    default:
      return undefined;
  }
}

export const newLeaf = (): DNode => ({
  key: newKey(),
  t: 'leaf',
  field: null,
  op: null,
  value: undefined,
});
export const newBlock = (t: Connective = 'and'): DNode => ({ key: newKey(), t, kids: [] });

/** What the four "add" buttons add: a condition, a block of conditions, an exclusion (a `not`
 * with one empty condition), records of a dataset (an `exists` over an empty `and`). */
export type AddKind = 'leaf' | 'block' | 'not' | 'exists';

export function newNode(kind: AddKind, dataset = 'ADAE'): DNode {
  switch (kind) {
    case 'leaf':
      return newLeaf();
    case 'block':
      return newBlock();
    case 'not':
      return { key: newKey(), t: 'not', kid: newLeaf() };
    case 'exists':
      return { key: newKey(), t: 'exists', dataset, atLeast: undefined, where: newBlock() };
  }
}

// ---------- editing ----------

/** Replace the node `key` by `fn(node)` (null: remove it from its parent). */
function rewrite(d: Draft, key: string, fn: (n: DNode) => DNode | null): Draft {
  let found = false;
  const go = (n: DNode): DNode | null => {
    if (n.key === key) {
      found = true;
      return fn(n);
    }
    switch (n.t) {
      case 'and':
      case 'or': {
        let changed = false;
        const kids: DNode[] = [];
        for (const k of n.kids) {
          const r = found ? k : go(k);
          if (r !== k) changed = true;
          if (r) kids.push(r);
        }
        return changed ? { ...n, kids } : n;
      }
      case 'not': {
        const r = go(n.kid);
        // a `not` whose only condition is removed goes with it
        return r === n.kid ? n : r ? { ...n, kid: r } : null;
      }
      case 'exists': {
        const r = go(n.where);
        return r === n.where ? n : r ? { ...n, where: r } : null;
      }
      default:
        return n;
    }
  };
  const where = go(d.where);
  if (!found) return d;
  return { ...d, where: where ?? newBlock() };
}

/** Remove a node. Removing the only condition of a `not` or an `exists` removes that too; removing
 * the root leaves `{ and: [] }` (no condition). */
export const removeNode = (d: Draft, key: string) => rewrite(d, key, () => null);

/** Add a node to a block (`and` / `or`). On the root, when it is not a block, the root becomes
 * `{ and: [root, node] }`. */
export function addNode(d: Draft, parentKey: string, node: DNode): Draft {
  if (parentKey === d.where.key && d.where.t !== 'and' && d.where.t !== 'or')
    return { ...d, where: { key: newKey(), t: 'and', kids: [d.where, node] } };
  return rewrite(d, parentKey, (n) =>
    n.t === 'and' || n.t === 'or' ? { ...n, kids: [...n.kids, node] } : n,
  );
}

export const setConnective = (d: Draft, key: string, t: Connective) =>
  rewrite(d, key, (n) => (n.t === 'and' || n.t === 'or' ? { ...n, t } : n));

export const setPopulation = (d: Draft, population: Population): Draft => ({ ...d, population });

/** Choose a leaf's field: the first operator of its kind and that operator's start value.
 * `pick` is the page's field set (the trial's or the cohort's). */
export function setField(d: Draft, key: string, field: string, pick: FieldLookup): Draft {
  const f = pick(field);
  if (!f) return d;
  const op = opsFor(f)[0]!;
  return rewrite(d, key, (n) => (n.t === 'leaf' ? { ...n, field, op, value: startValue(op) } : n));
}

/** Change a leaf's operator. `in` and `notIn` keep their list, the range operators of one kind
 * keep their range; anything else starts again. */
export function setOp(d: Draft, key: string, op: Op): Draft {
  return rewrite(d, key, (n) => {
    if (n.t !== 'leaf') return n;
    const list = (o: string | null) => o === 'in' || o === 'notIn';
    const keep =
      (list(n.op) && list(op)) || (n.op === op && n.value !== undefined) ? n.value : startValue(op);
    return { ...n, op, value: keep };
  });
}

/** Set a leaf's value (undefined: no value). */
export const setValue = (d: Draft, key: string, value: unknown) =>
  rewrite(d, key, (n) => (n.t === 'leaf' ? { ...n, value } : n));

/** Set an `exists`' minimum count (undefined: none, i.e. 1). */
export const setAtLeast = (d: Draft, key: string, atLeast: unknown) =>
  rewrite(d, key, (n) => (n.t === 'exists' ? { ...n, atLeast } : n));

/** Change an `exists`' dataset. Conditions on another dataset's fields lose their field (and
 * must be chosen again): a field of another dataset would be rejected. */
export function setDataset(d: Draft, key: string, dataset: string, pick: FieldLookup): Draft {
  const clear = (n: DNode): DNode => {
    if (n.t === 'leaf')
      return n.field !== null && pick(n.field)?.dataset !== dataset
        ? { ...n, field: null, op: null, value: undefined }
        : n;
    if (n.t === 'and' || n.t === 'or') return { ...n, kids: n.kids.map(clear) };
    if (n.t === 'not') return { ...n, kid: clear(n.kid) };
    return n;
  };
  return rewrite(d, key, (n) => (n.t === 'exists' ? { ...n, dataset, where: clear(n.where) } : n));
}

/** Wrap a node in a `not` ("Exclude"). */
export const wrapNot = (d: Draft, key: string): Draft =>
  rewrite(d, key, (n) => ({ key: newKey(), t: 'not', kid: n }));

/** Take a `not` or an `exists` away, keeping its condition in its place. */
export const unwrapNode = (d: Draft, key: string) =>
  rewrite(d, key, (n) => (n.t === 'not' ? n.kid : n.t === 'exists' ? n.where : n));

// ---------- what may be offered ----------

export type Blocked = 'depth' | 'nodes' | null;

/** Whether `kind` can be added to the block `parentKey`, or which limit stops it. */
export function canAdd(d: Draft, ix: PathIndex, parentKey: string, kind: AddKind): Blocked {
  const extra = kind === 'not' || kind === 'exists' ? 2 : 1;
  if (ix.size + extra + (parentKey === d.where.key && !isBlock(d.where) ? 1 : 0) > LIMITS.nodes)
    return 'nodes';
  const at = ix.depth.get(parentKey) ?? 1;
  // the new node is one level below its block; a not or an exists has its condition below it
  let deepest = at + extra;
  // on a root that is not a block, every node moves one level down under the new `and`
  if (parentKey === d.where.key && !isBlock(d.where))
    deepest = Math.max(height(d.where) + 1, 1 + extra);
  return deepest > LIMITS.depth ? 'depth' : null;
}

/** Whether a node can be wrapped (every node below it moves one level down). */
export function canWrap(ix: PathIndex, key: string): Blocked {
  const n = ix.node.get(key);
  if (!n) return 'nodes';
  if (ix.size + 1 > LIMITS.nodes) return 'nodes';
  return (ix.depth.get(key) ?? 1) + height(n) > LIMITS.depth ? 'depth' : null;
}

export const isBlock = (n: DNode): n is Extract<DNode, { t: Connective }> =>
  n.t === 'and' || n.t === 'or';

/** The fields a subtree reads (chosen ones only). */
export function fieldsIn(n: DNode, out: Set<string> = new Set()): Set<string> {
  if (n.t === 'leaf' && n.field !== null) out.add(n.field);
  for (const k of kidsOf(n)) fieldsIn(k, out);
  return out;
}

const hasRaw = (n: DNode): boolean => n.t === 'raw' || kidsOf(n).some(hasRaw);

/** Whether an `exists` can be taken away: its condition must use no record field (it would be
 * rejected outside the `exists`). */
export function canUnwrapExists(n: DNode, pick: FieldLookup): boolean {
  return (
    n.t === 'exists' &&
    !hasRaw(n.where) &&
    [...fieldsIn(n.where)].every((f) => pick(f)?.table === null)
  );
}

/** The field and value list of a leaf, typed for the inputs. */
export function leafField(n: DNode, pick: FieldLookup): PickField | null {
  return n.t === 'leaf' && n.field !== null ? pick(n.field) : null;
}
