/**
 * Seeded random groups that are valid by construction (tests only): every root shape, every
 * kind × operator the builder offers, `exists` on the four record datasets with and without
 * `atLeast`, open categories, one-ended ranges, repeated and unordered list values.
 */
import { Rng } from '../../pipeline/generate/rng.ts';
import type { Group, Population } from '../../engine/query/index.ts';
import { opsFor } from './draft.ts';
import { PICK_FIELDS, RECORD_DATASETS, type PickField } from './fields.ts';

const POPS: Population[] = ['SCREENED', 'ITT', 'SAF', 'RSEVAL'];
const OPEN_VALUES = ['ORVANTA-301-101-0001', '101-0001', '101', 'x', 'A B', ''];

export interface Seen {
  roots: Set<string>;
  kindOps: Set<string>;
  datasets: Set<string>;
  atLeast: Set<string>;
  nullFlags: number;
  open: number;
  oneEnded: number;
}

export const newSeen = (): Seen => ({
  roots: new Set(),
  kindOps: new Set(),
  datasets: new Set(),
  atLeast: new Set(),
  nullFlags: 0,
  open: 0,
  oneEnded: 0,
});

export function randomGroups(seed: number, count: number, seen: Seen = newSeen()): Group[] {
  const rng = new Rng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[rng.int(0, xs.length - 1)]!;
  const isoDay = () =>
    `${rng.int(2019, 2026)}-${String(rng.int(1, 12)).padStart(2, '0')}-${String(rng.int(1, 28)).padStart(2, '0')}`;
  const num = () =>
    [() => rng.int(-50, 120), () => Math.round(rng.next() * 2000) / 10 - 50, () => -0][
      rng.int(0, 2)
    ]!();

  const range = (f: PickField): Record<string, unknown> => {
    let lo: unknown;
    let hi: unknown;
    if (f.kind === 'ordinal') {
      const a = rng.int(0, f.values!.length - 1);
      const b = rng.int(a, f.values!.length - 1);
      [lo, hi] = [f.values![a], f.values![b]];
    } else if (f.kind === 'date') {
      const [a, b] = [isoDay(), isoDay()].sort();
      [lo, hi] = [a, b];
    } else {
      const [a, b] = [num(), num()].sort((x, y) => x - y);
      [lo, hi] = [a, b];
    }
    const r = rng.int(0, 2);
    if (r < 2) seen.oneEnded++;
    return r === 0
      ? { min: lo }
      : r === 1
        ? { max: hi }
        : rng.next() < 0.5
          ? { min: lo, max: hi }
          : { max: hi, min: lo };
  };

  const leaf = (scope: string | null): Record<string, unknown> => {
    const pool = PICK_FIELDS.filter((f) => f.table === scope);
    const f = pick(pool);
    const op = pick(opsFor(f));
    seen.kindOps.add(`${f.kind}:${op}`);
    if (f.kind === 'flag' && f.no === null) seen.nullFlags++;
    if (f.open) seen.open++;
    switch (op) {
      case 'in':
      case 'notIn': {
        const n = rng.int(1, 4);
        const vals = Array.from({ length: n }, () =>
          f.open ? pick(OPEN_VALUES) : pick(f.values!),
        );
        return { field: f.id, op, value: vals };
      }
      case 'between':
        return { field: f.id, op, value: range(f) };
      case 'lt':
      case 'gt':
        return { field: f.id, op, value: num() };
      case 'is':
        return { field: f.id, op, value: rng.next() < 0.5 ? 'Y' : 'N' };
      default:
        return rng.next() < 0.5 ? { field: f.id, op } : { op, field: f.id };
    }
  };

  const node = (depth: number, scope: string | null, max: number): Record<string, unknown> => {
    const r = rng.next();
    if (depth >= max || r < 0.4) return leaf(scope);
    if (r < 0.6)
      return { and: Array.from({ length: rng.int(0, 3) }, () => node(depth + 1, scope, max)) };
    if (r < 0.75)
      return { or: Array.from({ length: rng.int(0, 3) }, () => node(depth + 1, scope, max)) };
    if (r < 0.87 || scope !== null) return { not: node(depth + 1, scope, max) };
    return exists(depth, max);
  };

  const exists = (depth: number, max: number): Record<string, unknown> => {
    const ds = pick(RECORD_DATASETS);
    seen.datasets.add(ds);
    const where = node(depth + 1, ds, max);
    const a = rng.int(0, 3);
    seen.atLeast.add(a === 0 ? 'absent' : 'present');
    return a === 0 ? { exists: ds, where } : { atLeast: a, exists: ds, where };
  };

  const out: Group[] = [];
  for (let i = 0; i < count; i++) {
    const shape = pick(['and', 'or', 'not', 'exists', 'leaf'] as const);
    seen.roots.add(shape);
    const max = i % 50 === 0 ? 12 : rng.int(2, 6);
    const where =
      shape === 'leaf'
        ? leaf(null)
        : shape === 'exists'
          ? exists(1, max)
          : shape === 'not'
            ? { not: node(2, null, max) }
            : { [shape]: Array.from({ length: rng.int(0, 4) }, () => node(2, null, max)) };
    out.push({ v: 1, population: pick(POPS), where } as Group);
  }
  return out;
}
