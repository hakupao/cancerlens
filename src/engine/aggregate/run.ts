/**
 * One entry for every request: validate the envelope `{ v: 1, type, group, ... }`, the group
 * (§1, errors under `group.`) and the type's own keys, then run. A request type is one entry of
 * TYPES; adding one does not touch the dispatch below.
 */
import { FIELDS, type Registry } from '../fields.ts';
import { form as conditionForm } from '../query/canonical.ts';
import { catalogOf, type Catalog } from '../query/catalog.ts';
import type { Prepared } from '../query/prepare.ts';
import { groupMask } from '../query/records.ts';
import { compileGroup, type CompiledGroup } from '../query/validate.ts';
import { FOREST } from '../analysis/forest.ts';
import { KM } from '../analysis/km.ts';
import { RESPONSE } from '../analysis/response.ts';
import { TABLE1 } from '../analysis/table1.ts';
import { TTE } from '../analysis/tte.ts';
import { AGGREGATE } from './aggregate.ts';
import { Ctx, has, isObj, show } from './ctx.ts';
import { FLOW } from './flow.ts';
import type { RequestType } from './protocol.ts';
import type { RequestError, RequestKeyResult, RunResult } from './types.ts';

// Registry order is the order of REQUEST_TYPES. Each entry is typed by its own compiled shape.
const TYPES = new Map<string, RequestType<unknown>>([
  ['aggregate', AGGREGATE as RequestType<unknown>],
  ['flow', FLOW as RequestType<unknown>],
  ['km', KM as RequestType<unknown>],
  ['tte', TTE as RequestType<unknown>],
  ['forest', FOREST as RequestType<unknown>],
  ['response', RESPONSE as RequestType<unknown>],
  ['table1', TABLE1 as RequestType<unknown>],
]);

/** The request types, in registry order. */
export const REQUEST_TYPES: readonly string[] = [...TYPES.keys()];

export interface CompiledRequest {
  type: string;
  def: RequestType<unknown>;
  group: CompiledGroup;
  body: unknown;
}

const ENVELOPE = ['v', 'type', 'group'];

/** Validate and compile a request. Never throws. */
export function compileRequest(
  input: unknown,
  cat: Catalog,
): { errors: RequestError[]; request: CompiledRequest | null } {
  const ctx = new Ctx(cat);
  try {
    if (!isObj(input)) {
      ctx.err('NODE_SHAPE', '', 'a request must be an object { v, type, group, ... }');
      return { errors: ctx.errors, request: null };
    }
    if (!has(input, 'v') || input['v'] !== 1) {
      ctx.err(
        'VERSION',
        'v',
        `unknown request version ${show(input['v'])}; this engine reads v: 1`,
      );
      return { errors: ctx.errors, request: null };
    }
    if (!has(input, 'type')) {
      ctx.err('MISSING_KEY', 'type', 'a request needs type');
      return { errors: ctx.errors, request: null };
    }
    const type = input['type'];
    const def = typeof type === 'string' ? TYPES.get(type) : undefined;
    if (!def) {
      ctx.err('REQUEST_TYPE', 'type', `type is one of ${REQUEST_TYPES.join(', ')}`);
      return { errors: ctx.errors, request: null };
    }
    ctx.unknownKeys(input, new Set([...ENVELOPE, ...def.keys]), '');
    let group: CompiledGroup | null = null;
    if (!has(input, 'group')) ctx.err('MISSING_KEY', 'group', 'a request needs group');
    else {
      const g = compileGroup(input['group'], cat);
      ctx.adopt(g.errors, 'group');
      group = g.group;
    }
    const body = def.compile(ctx, input);
    if (ctx.errors.length || !group || body === null) return { errors: ctx.errors, request: null };
    return { errors: [], request: { type: type as string, def, group, body } };
  } catch {
    return {
      errors: [
        {
          code: 'UNREADABLE',
          path: '',
          message: 'the input could not be read (a property access threw)',
        },
      ],
      request: null,
    };
  }
}

/** Every problem of a request (an empty list: the request is valid). Never throws. */
export function validateRequest(request: unknown, registry: Registry = FIELDS): RequestError[] {
  return compileRequest(request, catalogOf(registry)).errors;
}

/**
 * Run a request on prepared data. An invalid request returns its errors and is not run; a limit
 * that depends on the data (too many buckets) is an error too. Never throws.
 */
export function run(prepared: Prepared, request: unknown): RunResult {
  const { errors, request: r } = compileRequest(request, prepared.catalog);
  if (!r) return { ok: false, errors };
  const sel = { population: r.group.population, ...groupMask(prepared, r.group) };
  return r.def.execute(prepared, r.body, sel);
}

/** The canonical JSON of a compiled group, as in canonicalize(). */
export const groupForm = (g: CompiledGroup) => ({
  population: g.population,
  v: 1,
  where: conditionForm(g.where),
});

/**
 * The canonical string of a request, as a cache key and to recognise a chart already on a
 * dashboard. Equivalent spellings of the group are those of canonicalize() (§1.9); in the rest,
 * key order, an omitted option and its default, and -0 and 0.
 */
export function canonicalizeRequest(
  request: unknown,
  registry: Registry = FIELDS,
): RequestKeyResult {
  const { errors, request: r } = compileRequest(request, catalogOf(registry));
  if (!r) return { ok: false, errors };
  const all: Record<string, unknown> = {
    ...r.def.form(r.body),
    group: groupForm(r.group),
    type: r.type,
    v: 1,
  };
  const sorted: Record<string, unknown> = {};
  for (const k of Object.keys(all).sort()) sorted[k] = all[k];
  return { ok: true, key: JSON.stringify(sorted) };
}
