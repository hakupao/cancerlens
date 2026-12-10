/**
 * Group validation and compilation in one pass. Reads any input without throwing: every problem
 * becomes a QueryError with a stable code and the path of the node it is about. A group with no
 * error compiles into a tree of predicates that the evaluator runs.
 */
import { isoToDays } from '../../pipeline/sdtm/dates.ts';
import { FIELDS, type Registry, type Value } from '../fields.ts';
import { catalogOf, type Catalog, type FieldInfo } from './catalog.ts';
import { LIMITS, OPS, type ErrorCode, type Op, type Population, type QueryError } from './types.ts';

/** A value of a row: missing keys read as undefined, which counts as missing like null. */
type Cell = Value | undefined;

export type Compiled =
  | { t: 'and' | 'or'; idx: number; path: string; kids: Compiled[] }
  | { t: 'not'; idx: number; path: string; kid: Compiled }
  | { t: 'exists'; idx: number; path: string; dataset: string; atLeast: number; where: Compiled }
  | {
      t: 'leaf';
      idx: number;
      path: string;
      field: FieldInfo;
      op: Op;
      /** The value as the canonical form writes it (lists sorted and deduplicated). */
      value: unknown;
      test: (v: Cell) => boolean;
    };

export interface CompiledGroup {
  population: Population;
  where: Compiled;
  /** Number of nodes; `idx` runs 0..size-1 in document order. */
  size: number;
}

const ALL_OPS = new Set<string>(Object.values(OPS).flat());
const NODE_KEYS = ['and', 'or', 'not', 'exists', 'field'] as const;
const LEAF_KEYS = new Set(['field', 'op', 'value']);
const EXISTS_KEYS = new Set(['exists', 'where', 'atLeast']);
const GROUP_KEYS = new Set(['v', 'population', 'where']);
const NO_VALUE: ReadonlySet<Op> = new Set(['isMissing', 'notMissing']);

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const has = (o: Obj, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const missing = (v: Cell) => v === null || v === undefined;
const show = (v: unknown) => (typeof v === 'string' ? JSON.stringify(v) : typeof v);

class Ctx {
  errors: QueryError[] = [];
  size = 0;
  readonly cat: Catalog;
  constructor(cat: Catalog) {
    this.cat = cat;
  }
  err(code: ErrorCode, path: string, message: string): null {
    if (this.errors.length < LIMITS.errors) this.errors.push({ code, path, message });
    return null;
  }
}

const join = (path: string, key: string) => (path === '' ? key : `${path}.${key}`);

function unknownKeys(ctx: Ctx, x: Obj, allowed: ReadonlySet<string>, path: string) {
  for (const k of Object.keys(x))
    if (!allowed.has(k)) ctx.err('UNKNOWN_KEY', join(path, k), `unknown key ${JSON.stringify(k)}`);
}

/** A scalar of the field's type; numbers must be finite. Returns false after reporting. */
function scalarOk(ctx: Ctx, f: FieldInfo, v: unknown, path: string): v is string | number {
  const ok =
    f.type === 'number' ? typeof v === 'number' && Number.isFinite(v) : typeof v === 'string';
  if (!ok) ctx.err('VALUE_TYPE', path, `${f.id} takes ${f.type} values, got ${show(v)}`);
  return ok;
}

/** A value of a closed list (category / ordinal). */
function listed(ctx: Ctx, f: FieldInfo, v: unknown, path: string): v is string | number {
  if (!scalarOk(ctx, f, v, path)) return false;
  if (f.rank && !f.rank.has(v)) {
    ctx.err('VALUE_NOT_ALLOWED', path, `${JSON.stringify(v)} is not a value of ${f.id}`);
    return false;
  }
  return true;
}

const zero = (n: number) => (n === 0 ? 0 : n); // -0 -> 0

function compileIn(ctx: Ctx, f: FieldInfo, op: 'in' | 'notIn', raw: unknown, path: string) {
  if (!Array.isArray(raw)) return ctx.err('VALUE_TYPE', path, `${op} takes a list of values`);
  // Read the length once: a Proxy whose length grows on every read must not loop.
  const len = raw.length;
  if (len === 0) return ctx.err('EMPTY', path, `${op} needs at least one value`);
  if (len > LIMITS.list)
    return ctx.err('TOO_LARGE', path, `${op} takes at most ${LIMITS.list} values`);
  const set = new Set<Value>();
  let ok = true;
  for (let i = 0; i < len; i++) {
    const v: unknown = raw[i];
    if (listed(ctx, f, v, `${path}[${i}]`)) set.add(typeof v === 'number' ? zero(v) : v);
    else ok = false;
  }
  if (!ok) return null;
  const rank = f.rank;
  const value = [...set].sort(
    rank
      ? (a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0)
      : (a, b) => (a! < b! ? -1 : a! > b! ? 1 : 0),
  );
  const test =
    op === 'in'
      ? (v: Cell) => !missing(v) && set.has(v as Value)
      : (v: Cell) => !missing(v) && !set.has(v as Value);
  return { value, test };
}

function compileBetween(ctx: Ctx, f: FieldInfo, raw: unknown, path: string) {
  if (!isObj(raw)) return ctx.err('VALUE_TYPE', path, 'between takes { min?, max? }');
  unknownKeys(ctx, raw, new Set(['min', 'max']), path);
  const hasMin = has(raw, 'min');
  const hasMax = has(raw, 'max');
  if (!hasMin && !hasMax) return ctx.err('EMPTY', path, 'between needs min, max or both');
  // Each bound becomes a number on the scale the test compares: rank, value or day.
  const bound = (k: 'min' | 'max'): { ok: boolean; at?: number; out?: unknown } => {
    if (!(k === 'min' ? hasMin : hasMax)) return { ok: true };
    const v = raw[k];
    const p = `${path}.${k}`;
    if (f.kind === 'ordinal') {
      if (!listed(ctx, f, v, p)) return { ok: false };
      return { ok: true, at: f.rank?.get(v) ?? 0, out: v };
    }
    if (f.kind === 'date') {
      if (typeof v !== 'string') {
        ctx.err('VALUE_TYPE', p, `dates are ISO YYYY-MM-DD strings, got ${show(v)}`);
        return { ok: false };
      }
      const d = isoToDays(v);
      if (d === null) {
        ctx.err('DATE_INVALID', p, `${JSON.stringify(v)} is not a calendar date YYYY-MM-DD`);
        return { ok: false };
      }
      return { ok: true, at: d, out: v };
    }
    if (!scalarOk(ctx, f, v, p)) return { ok: false };
    return { ok: true, at: zero(v as number), out: zero(v as number) };
  };
  const lo = bound('min');
  const hi = bound('max');
  if (!lo.ok || !hi.ok) return null;
  const min = lo.at ?? -Infinity;
  const max = hi.at ?? Infinity;
  if (min > max) return ctx.err('RANGE_REVERSED', path, 'min is greater than max');
  const value: Obj = {};
  if (hasMax) value['max'] = hi.out;
  if (hasMin) value['min'] = lo.out;
  const rank = f.rank;
  const test =
    f.kind === 'ordinal' && rank
      ? (v: Cell) => {
          const r = missing(v) ? undefined : rank.get(v as Value);
          return r !== undefined && r >= min && r <= max;
        }
      : (v: Cell) => typeof v === 'number' && v >= min && v <= max;
  return { value, test };
}

function compileValue(ctx: Ctx, f: FieldInfo, op: Op, raw: unknown, path: string) {
  switch (op) {
    case 'in':
    case 'notIn':
      return compileIn(ctx, f, op, raw, path);
    case 'between':
      return compileBetween(ctx, f, raw, path);
    case 'lt':
    case 'gt': {
      if (!scalarOk(ctx, f, raw, path)) return null;
      const x = zero(raw as number);
      const test =
        op === 'lt'
          ? (v: Cell) => typeof v === 'number' && v < x
          : (v: Cell) => typeof v === 'number' && v > x;
      return { value: x, test };
    }
    case 'is': {
      if (typeof raw !== 'string') return ctx.err('VALUE_TYPE', path, 'is takes "Y" or "N"');
      if (raw !== 'Y' && raw !== 'N')
        return ctx.err(
          'VALUE_NOT_ALLOWED',
          path,
          `is takes "Y" or "N", got ${JSON.stringify(raw)}`,
        );
      // "N" is the "no" value either way: N for a Y / N flag; null for a Y / null flag, where a
      // literal "N" (never in the data) is a "no" too, as the aggregation's N bucket counts it.
      const no = f.no;
      const test =
        raw === 'Y'
          ? (v: Cell) => v === 'Y'
          : no === null
            ? (v: Cell) => v === null || v === undefined || v === 'N'
            : (v: Cell) => v === 'N';
      return { value: raw, test };
    }
    case 'isMissing':
      return { value: undefined, test: missing };
    case 'notMissing':
      return { value: undefined, test: (v: Cell) => !missing(v) };
  }
}

function leaf(ctx: Ctx, x: Obj, path: string, scope: string | null, idx: number): Compiled | null {
  unknownKeys(ctx, x, LEAF_KEYS, path);
  const id = x['field'];
  if (typeof id !== 'string')
    return ctx.err('VALUE_TYPE', join(path, 'field'), 'field must be a field id string');
  const f = ctx.cat.fields.get(id);
  if (!f)
    return ctx.err('UNKNOWN_FIELD', join(path, 'field'), `unknown field ${JSON.stringify(id)}`);
  if (scope === null && f.table !== null)
    return ctx.err(
      'RECORD_FIELD',
      join(path, 'field'),
      `${id} has several records per subject: put it inside { exists: "${f.table}", where }`,
    );
  if (scope !== null && f.table !== scope)
    return ctx.err(
      'FIELD_DATASET',
      join(path, 'field'),
      `inside exists ${scope} only ${scope} fields can be used, not ${id}`,
    );
  if (!has(x, 'op')) return ctx.err('MISSING_KEY', join(path, 'op'), 'a condition needs op');
  const op = x['op'];
  if (typeof op !== 'string' || !ALL_OPS.has(op))
    return ctx.err('UNKNOWN_OP', join(path, 'op'), `unknown operator ${show(op)}`);
  if (!OPS[f.kind].includes(op as Op))
    return ctx.err('OP_KIND', join(path, 'op'), `${op} does not apply to ${f.kind} field ${id}`);
  if (f.kind === 'flag' && f.no === null && NO_VALUE.has(op as Op))
    return ctx.err(
      'OP_KIND',
      join(path, 'op'),
      `${id} writes "no" as null, so it has no missing value: use is "N"`,
    );
  const needsValue = !NO_VALUE.has(op as Op);
  if (needsValue && !has(x, 'value'))
    return ctx.err('MISSING_KEY', join(path, 'value'), `${op} needs a value`);
  if (!needsValue && has(x, 'value'))
    return ctx.err('UNKNOWN_KEY', join(path, 'value'), `${op} takes no value`);
  const c = compileValue(ctx, f, op as Op, x['value'], join(path, 'value'));
  if (!c) return null;
  return { t: 'leaf', idx, path, field: f, op: op as Op, value: c.value, test: c.test };
}

function node(
  ctx: Ctx,
  x: unknown,
  path: string,
  depth: number,
  scope: string | null,
): Compiled | null {
  if (depth > LIMITS.depth)
    return ctx.err('TOO_DEEP', path, `conditions nest at most ${LIMITS.depth} levels`);
  if (ctx.size >= LIMITS.nodes) {
    if (ctx.size++ === LIMITS.nodes)
      ctx.err('TOO_LARGE', path, `a group has at most ${LIMITS.nodes} conditions`);
    return null;
  }
  const idx = ctx.size++;
  if (!isObj(x)) return ctx.err('NODE_SHAPE', path, 'a condition must be an object');
  const kinds = NODE_KEYS.filter((k) => has(x, k));
  if (kinds.length !== 1)
    return ctx.err(
      'NODE_SHAPE',
      path,
      'a condition has exactly one of and, or, not, exists, field',
    );
  const kind = kinds[0];
  if (kind === 'field') return leaf(ctx, x, path, scope, idx);
  if (kind === 'and' || kind === 'or') {
    unknownKeys(ctx, x, new Set([kind]), path);
    const list = x[kind];
    const p = join(path, kind);
    if (!Array.isArray(list)) return ctx.err('NODE_SHAPE', p, `${kind} takes a list of conditions`);
    const len = list.length; // read once (see compileIn)
    if (len > LIMITS.nodes)
      return ctx.err('TOO_LARGE', p, `a group has at most ${LIMITS.nodes} conditions`);
    const kids: Compiled[] = [];
    let ok = true;
    for (let i = 0; i < len; i++) {
      const c = node(ctx, list[i], `${p}[${i}]`, depth + 1, scope);
      if (c) kids.push(c);
      else ok = false;
    }
    return ok ? { t: kind, idx, path, kids } : null;
  }
  if (kind === 'not') {
    unknownKeys(ctx, x, new Set(['not']), path);
    const kid = node(ctx, x['not'], join(path, 'not'), depth + 1, scope);
    return kid ? { t: 'not', idx, path, kid } : null;
  }
  // exists
  unknownKeys(ctx, x, EXISTS_KEYS, path);
  if (scope !== null)
    return ctx.err('EXISTS_NESTED', path, 'exists cannot be used inside another exists');
  const dataset = x['exists'];
  if (typeof dataset !== 'string' || !ctx.cat.recordDatasets.has(dataset))
    return ctx.err(
      'EXISTS_DATASET',
      join(path, 'exists'),
      `exists takes a dataset with several records per subject, got ${show(dataset)}`,
    );
  let atLeast = 1;
  if (has(x, 'atLeast')) {
    const n = x['atLeast'];
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > LIMITS.atLeast)
      return ctx.err(
        'AT_LEAST',
        join(path, 'atLeast'),
        `atLeast is a whole number from 1 to ${LIMITS.atLeast}`,
      );
    atLeast = n;
  }
  if (!has(x, 'where')) return ctx.err('MISSING_KEY', join(path, 'where'), 'exists needs where');
  const where = node(ctx, x['where'], join(path, 'where'), depth + 1, dataset);
  return where ? { t: 'exists', idx, path, dataset, atLeast, where } : null;
}

const UNREADABLE: QueryError = {
  code: 'UNREADABLE',
  path: '',
  message: 'the input could not be read (a property access threw)',
};

/** Compile a condition on its own: a registry population (scope null) or the `where` of a
 * derived field (scope = its dataset). */
export function compileCondition(
  input: unknown,
  cat: Catalog,
  scope: string | null,
  path = 'where',
): { errors: QueryError[]; node: Compiled | null; size: number } {
  const ctx = new Ctx(cat);
  try {
    const c = node(ctx, input, path, 1, scope);
    return { errors: ctx.errors, node: ctx.errors.length ? null : c, size: ctx.size };
  } catch {
    return { errors: [UNREADABLE], node: null, size: 0 };
  }
}

/** Validate and compile a group. Never throws. */
export function compileGroup(
  input: unknown,
  cat: Catalog,
): { errors: QueryError[]; group: CompiledGroup | null } {
  const ctx = new Ctx(cat);
  try {
    if (!isObj(input)) {
      ctx.err('NODE_SHAPE', '', 'a group must be an object { v, population, where }');
      return { errors: ctx.errors, group: null };
    }
    if (!has(input, 'v') || input['v'] !== 1) {
      ctx.err('VERSION', 'v', `unknown group version ${show(input['v'])}; this engine reads v: 1`);
      return { errors: ctx.errors, group: null };
    }
    unknownKeys(ctx, input, GROUP_KEYS, '');
    const pop = input['population'];
    if (!has(input, 'population')) ctx.err('MISSING_KEY', 'population', 'a group needs population');
    // the registry's populations: the trial's four (SCREENED, ITT, SAF, RSEVAL), or another
    // registry's own (the cohort's ALL, spec/rwd-fields.json)
    else if (typeof pop !== 'string' || !has(cat.registry.populations, pop))
      ctx.err(
        'POPULATION',
        'population',
        `population is one of ${Object.keys(cat.registry.populations).join(', ')}`,
      );
    let where: Compiled | null = null;
    if (!has(input, 'where')) ctx.err('MISSING_KEY', 'where', 'a group needs where');
    else where = node(ctx, input['where'], 'where', 1, null);
    if (ctx.errors.length || !where) return { errors: ctx.errors, group: null };
    return { errors: [], group: { population: pop as Population, where, size: ctx.size } };
  } catch {
    return { errors: [UNREADABLE], group: null };
  }
}

/** Every problem of a group (an empty list: the group is valid). Never throws. */
export function validate(group: unknown, registry: Registry = FIELDS): QueryError[] {
  return compileGroup(group, catalogOf(registry)).errors;
}
