/**
 * The canonical string of a group, for de-duplicating saved groups and as a cache key.
 * Equivalent spellings give the same string: key order, the order and duplicates of an
 * in / notIn list, an omitted `atLeast` and `atLeast: 1`, -0 and 0. Nothing logical is
 * rewritten: the order of and / or children, nesting, double negation and De Morgan forms stay
 * as written (node paths and per-node counts refer to them).
 */
import { FIELDS, type Registry } from '../fields.ts';
import { catalogOf } from './catalog.ts';
import type { CanonicalResult } from './types.ts';
import { compileGroup, type Compiled } from './validate.ts';

// Keys are inserted in alphabetical order, so JSON.stringify writes them sorted.
export function form(c: Compiled): unknown {
  switch (c.t) {
    case 'and':
      return { and: c.kids.map(form) };
    case 'or':
      return { or: c.kids.map(form) };
    case 'not':
      return { not: form(c.kid) };
    case 'exists':
      return c.atLeast === 1
        ? { exists: c.dataset, where: form(c.where) }
        : { atLeast: c.atLeast, exists: c.dataset, where: form(c.where) };
    case 'leaf':
      return c.value === undefined
        ? { field: c.field.id, op: c.op }
        : { field: c.field.id, op: c.op, value: c.value };
  }
}

/** Canonical string of a valid group, or its errors. Never throws. */
export function canonicalize(group: unknown, registry: Registry = FIELDS): CanonicalResult {
  const { errors, group: g } = compileGroup(group, catalogOf(registry));
  if (!g) return { ok: false, errors };
  return {
    ok: true,
    key: JSON.stringify({ population: g.population, v: 1, where: form(g.where) }),
  };
}
