import { describe, expect, it } from 'vitest';
import {
  FIELDS,
  OPS,
  bucketCondition,
  canonicalize,
  canonicalizeRequest,
  evaluate,
  prepare,
  run,
  validate,
  validateRequest,
} from '../../src/engine/index.ts';
import { Rng } from '../../src/pipeline/generate/rng.ts';
import { engineFixture } from '../lib/engine-fixture.ts';

/**
 * Seeded random input: half-valid groups built from real field ids, operators and values, mixed
 * with junk (wrong types, unknown keys, NaN, huge numbers, prototype names, deep nesting). The
 * engine must never throw, and whenever a group is valid its canonical form must evaluate to the
 * same subjects and canonicalize to itself.
 */
const P = prepare(engineFixture());
const IDS = [...FIELDS.fields, ...FIELDS.derived].map((f) => f.id);
const ALL_OPS = [...new Set(Object.values(OPS).flat())];
const JUNK: unknown[] = [
  null,
  undefined,
  0,
  -0,
  1.5,
  NaN,
  Infinity,
  -1,
  1e308,
  '',
  'x',
  'Y',
  'N',
  '2023-02-29',
  '2023-01-01',
  ['constr', 'uctor'].join(''),
  '__proto__',
  'toString',
  [],
  {},
  [1, 'a'],
  { min: 1 },
  { max: 'II' },
  true,
];

function value(rng: Rng, field: string): unknown {
  const f = [...FIELDS.fields, ...FIELDS.derived].find((x) => x.id === field);
  const vals = f?.values ?? [];
  switch (rng.int(0, 6)) {
    case 0:
      return vals.length ? [vals[rng.int(0, vals.length - 1)]] : ['x'];
    case 1:
      return { min: vals[0] ?? rng.int(-5, 100) };
    case 2:
      return { min: '2022-01-01', max: '2024-01-01' };
    case 3:
      return rng.int(-10, 120);
    case 4:
      return rng.next() < 0.5 ? 'Y' : 'N';
    case 5:
      return vals.slice(0, rng.int(0, vals.length));
    default:
      return JUNK[rng.int(0, JUNK.length - 1)];
  }
}

function node(rng: Rng, depth: number, inExists: string | null): unknown {
  const r = rng.next();
  if (depth > 14 || r < 0.35) {
    const pool = inExists ? IDS.filter((id) => id.startsWith(`${inExists}.`)) : IDS;
    const field =
      rng.next() < 0.9 ? pool[rng.int(0, pool.length - 1)] : JUNK[rng.int(0, JUNK.length - 1)];
    const leaf: Record<string, unknown> = {
      field,
      op: rng.next() < 0.92 ? ALL_OPS[rng.int(0, ALL_OPS.length - 1)] : 'eq',
    };
    if (rng.next() < 0.85) leaf['value'] = value(rng, String(field));
    if (rng.next() < 0.03) leaf['extra'] = 1;
    return leaf;
  }
  if (r < 0.5)
    return { and: Array.from({ length: rng.int(0, 3) }, () => node(rng, depth + 1, inExists)) };
  if (r < 0.65)
    return { or: Array.from({ length: rng.int(0, 3) }, () => node(rng, depth + 1, inExists)) };
  if (r < 0.8) return { not: node(rng, depth + 1, inExists) };
  if (r < 0.95) {
    const ds = ['ADAE', 'ADRS', 'ADTR', 'ADTTE', 'ADGF', 'ADSL', 'NOPE'][rng.int(0, 6)]!;
    const e: Record<string, unknown> = { exists: ds, where: node(rng, depth + 1, ds) };
    if (rng.next() < 0.3) e['atLeast'] = [1, 2, 0, 1.5, '2', 3][rng.int(0, 5)];
    return e;
  }
  return JUNK[rng.int(0, JUNK.length - 1)];
}

describe('fuzz: no input throws; valid groups round-trip through their canonical form', () => {
  it('3000 seeded random groups', () => {
    const rng = new Rng(20261127);
    let valid = 0;
    for (let i = 0; i < 3000; i++) {
      const g =
        rng.next() < 0.95
          ? {
              v: rng.next() < 0.97 ? 1 : 2,
              population: ['ITT', 'SAF', 'SCREENED', 'RSEVAL', 'X'][rng.int(0, 4)],
              where: node(rng, 1, null),
            }
          : JUNK[rng.int(0, JUNK.length - 1)];
      const errors = validate(g);
      const r = evaluate(P, g);
      const c = canonicalize(g);
      expect(r.ok).toBe(errors.length === 0);
      expect(c.ok).toBe(errors.length === 0);
      if (!r.ok || !c.ok) continue;
      valid++;
      const again = evaluate(P, JSON.parse(c.key));
      expect(again.ok && again.subjects).toEqual(r.subjects);
      expect(again.ok && again.nodes).toEqual(r.nodes);
      const c2 = canonicalize(JSON.parse(c.key));
      expect(c2.ok && c2.key).toBe(c.key);
      expect(r.count).toBeLessThanOrEqual(r.base);
      expect(r.nodes[0]?.subjects).toBe(r.count);
      expect(r.nodes.every((n) => n.subjects <= r.base)).toBe(true);
      expect(r.nodes.every((n) => n.records === undefined || n.records >= n.subjects)).toBe(true);
    }
    // the generator must produce enough valid groups for the round-trip to mean something (about
    // one in ten: 278-310 on seeds 1-5 and this one with the registry of generator version 3)
    expect(valid).toBeGreaterThan(250);
  });
});

/** A request with each part valid or junk: real field ids, binnings, units and options mixed
 * with wrong types, unknown keys and prototype names. */
function request(rng: Rng): unknown {
  const pick = <T>(xs: readonly T[]): T => xs[rng.int(0, xs.length - 1)]!;
  const junk = () => JUNK[rng.int(0, JUNK.length - 1)];
  const maybe = <T>(x: T) => (rng.next() < 0.93 ? x : junk());
  const KIND = new Map([...FIELDS.fields, ...FIELDS.derived].map((f) => [f.id, f.kind]));
  const dim = () => {
    const field = pick(IDS);
    const d: Record<string, unknown> = { field: maybe(field) };
    const kind = rng.next() < 0.85 ? KIND.get(field) : pick(['number', 'date', 'category']);
    if (kind === 'number')
      d['bins'] = maybe(
        rng.next() < 0.6
          ? { width: pick([0.1, 1, 5, 10, 0, -1, 1e-9]) }
          : { breaks: pick([[0, 50, 100], [1], [3, 2], [0, 1e9]]) },
      );
    else if (kind === 'date')
      d['interval'] = maybe(pick(['week', 'month', 'quarter', 'year', 'day']));
    if (rng.next() < 0.1) d['empty'] = maybe(false);
    if (rng.next() < 0.1) d['missing'] = maybe(false);
    return maybe(d);
  };
  const group = {
    v: 1,
    population: pick(['ITT', 'SAF', 'SCREENED']),
    where: rng.next() < 0.5 ? { and: [] } : node(rng, 1, null),
  };
  if (rng.next() < 0.3)
    return {
      v: maybe(1),
      type: 'flow',
      group: maybe(group),
      steps: maybe(Array.from({ length: rng.int(1, 6) }, () => maybe(pick(IDS)))),
      ...(rng.next() < 0.3 ? { missing: maybe(pick(['bucket', 'drop'])) } : {}),
    };
  const source = maybe(pick(['ADSL', 'ADSL', 'ADAE', 'ADRS', 'ADTR', 'ADTTE', 'DERIVED']));
  const req: Record<string, unknown> = {
    v: maybe(1),
    type: maybe('aggregate'),
    group: maybe(group),
    source,
    by: maybe(Array.from({ length: rng.int(0, rng.next() < 0.9 ? 2 : 3) }, dim)),
    metric: maybe(
      pick([{ count: 'subjects' }, { count: 'records' }, { summary: pick(IDS) }, { count: 'x' }]),
    ),
  };
  if (rng.next() < 0.3) req['where'] = node(rng, 1, typeof source === 'string' ? source : null);
  if (rng.next() < 0.03) req['extra'] = 1;
  return rng.next() < 0.97 ? req : junk();
}

describe('fuzz: no request throws; valid requests round-trip through their canonical form', () => {
  it('10000 seeded random requests', () => {
    const rng = new Rng(20261128);
    let valid = 0;
    let ran = 0;
    for (let i = 0; i < 10000; i++) {
      const q = request(rng);
      const errors = validateRequest(q);
      const r = run(P, q);
      const c = canonicalizeRequest(q);
      expect(c.ok).toBe(errors.length === 0);
      if (errors.length) {
        expect(r.ok).toBe(false);
        continue;
      }
      valid++;
      if (!c.ok) continue;
      const twin = JSON.parse(c.key) as unknown;
      expect(JSON.stringify(run(P, twin))).toBe(JSON.stringify(r));
      const c2 = canonicalizeRequest(twin);
      expect(c2.ok && c2.key).toBe(c.key);
      if (!r.ok) {
        // A valid request fails only on a data-dependent limit.
        expect(r.errors.every((e) => e.code === 'TOO_MANY_BUCKETS' || e.code === 'BINS')).toBe(
          true,
        );
        continue;
      }
      ran++;
      if (r.type !== 'aggregate') continue;
      for (const cell of r.cells.slice(0, 5)) {
        const b = bucketCondition(q, cell.key);
        if (!b.ok) {
          // Only the depth / size limits of the combined group may refuse a key from the result.
          expect(b.errors.every((e) => e.code === 'TOO_DEEP' || e.code === 'TOO_LARGE')).toBe(true);
          continue;
        }
        const e = evaluate(P, b.group);
        expect(e.ok && e.count).toBe(cell.subjects);
      }
      expect(bucketCondition(q, junkKey(rng)).ok).toBe(false);
    }
    expect(valid).toBeGreaterThan(300);
    expect(ran).toBeGreaterThan(250);
  });
});

/** A key that cannot be a cell key: of the wrong shape or with impossible entries. */
function junkKey(rng: Rng): unknown {
  return [null, 'x', 5, [[]], [{}, {}, {}], [NaN, NaN], ['__proto__', 'toString', 'x']][
    rng.int(0, 6)
  ];
}
