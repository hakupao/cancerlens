import { describe, expect, it } from 'vitest';
import { bucketCondition, run } from '../../src/engine/aggregate/index.ts';
import { evaluate, prepare, validate, type Group } from '../../src/engine/query/index.ts';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import { isoToDays } from '../../src/pipeline/sdtm/dates.ts';
import { brushCondition } from '../../src/ui/grid/brush.ts';
import type { ColumnMeta, Value } from '../../src/ui/grid/columns.ts';
import { buildGridData, tableKey } from '../../src/ui/grid/dataset.ts';
import {
  binCount,
  columnRequest,
  dateInterval,
  hasDistribution,
  headerGroup,
  periodCount,
  readDist,
  type DistBucket,
} from '../../src/ui/grid/distribution.ts';
import { extent, missingRows, selectRows, type Scope } from '../../src/ui/grid/model.ts';
import { COLUMN_SPECS } from '../../src/ui/grid/specs.ts';
import { filterBase, withCondition } from '../../src/ui/group/edit.ts';

/**
 * The column filters of the data table against the engine and against the data, on the published
 * seed. For every registered column of the five ADaM datasets:
 * - every bucket of its header: the filter's condition equals the engine's `bucketCondition` for
 *   that key, and the group with it has exactly the bucket's subjects;
 * - seeded random selections of several buckets (adjacent bins for numbers and dates, any set of
 *   values otherwise, with or without the missing bucket): the subjects of the group with the
 *   condition equal a count written here, straight from the ADaM rows (a plain loop over the
 *   records, no engine code);
 * - the header's counts: its buckets and missing bucket add up to the rows shown, and its missing
 *   count equals the grid model's own count of missing rows.
 */
const data = runPipeline(PUBLISHED_SEED);
const P = prepare(data.adam);
const grid = buildGridData(COLUMN_SPECS, data);
type Row = Record<string, Value>;
const adam = data.adam.datasets as unknown as Record<string, Row[]>;
const ADSL = adam['ADSL']!;

/** Two base groups, each with the same subjects written as a plain predicate. */
const BASES: {
  name: string;
  group: Group;
  has: (r: Row) => boolean;
  /** The same without the condition on one field (what a filter of that field replaces). */
  without?: Record<string, (r: Row) => boolean>;
}[] = [
  {
    name: 'ITT',
    group: { v: 1, population: 'ITT', where: { and: [] } },
    has: (r) => r['ITTFL'] === 'Y',
  },
  {
    name: 'RAS wild-type, safety',
    group: {
      v: 1,
      population: 'SAF',
      where: { and: [{ field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] }] },
    } as Group,
    has: (r) => r['SAFFL'] === 'Y' && r['RASSTAT'] === 'WILD-TYPE',
    without: { 'ADSL.RASSTAT': (r) => r['SAFFL'] === 'Y' },
  },
];

/** A small seeded generator (mulberry32): the selections are the same on every run. */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Whether a stored value is in a selection of buckets, written from the bounds alone. */
function inSelection(col: ColumnMeta, chosen: DistBucket[], v: Value | undefined): boolean {
  const missing = v === null || v === undefined;
  for (const b of chosen) {
    if (b.key === null) {
      if (missing) return true;
      continue;
    }
    if (col.kind === 'flag') {
      if (b.key === 'Y' ? v === 'Y' : v === 'N' || (col.nullIsNo && missing)) return true;
    } else if (col.kind === 'number') {
      if (typeof v === 'number' && v >= b.min! && v < b.max!) return true;
    } else if (col.kind === 'date') {
      if (typeof v === 'number' && v >= isoToDays(b.from)! && v <= isoToDays(b.to)!) return true;
    } else if (v === b.key) return true;
  }
  return false;
}

/** Subjects of a base with at least one row (ADSL: their own row) in the selection. */
function naive(col: ColumnMeta, base: (typeof BASES)[number], chosen: DistBucket[]): number {
  const has = base.without?.[col.registered!] ?? base.has;
  const members = new Set(ADSL.filter(has).map((r) => r['USUBJID'] as string));
  const hit = new Set<string>();
  for (const r of adam[col.table]!) {
    const s = r['USUBJID'] as string;
    if (members.has(s) && inSelection(col, chosen, r[col.name])) hit.add(s);
  }
  return hit.size;
}

const tables = ['ADSL', 'ADTTE', 'ADRS', 'ADTR', 'ADAE'].map((t) =>
  grid.byKey.get(tableKey('adam', t))!,
);
const field = (c: ColumnMeta) => ({
  id: c.registered!,
  kind: c.kind!,
  dataset: c.table === 'ADSL' ? null : c.table,
});
const dist = (c: ColumnMeta, group: Group) => {
  const t = grid.byKey.get(tableKey('adam', c.table))!;
  const req = columnRequest(c, group, extent(t.index, c))!;
  const d = readDist(c, run(P, req));
  if (!d) throw new Error(`no distribution for ${c.id}`);
  return { req, d };
};
const count = (g: Group) => {
  const r = evaluate(P, g);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.count;
};

let fields = 0;
let buckets = 0;
let selections = 0;
let mismatches = 0;

describe('filters = bucketCondition = the data (published seed)', () => {
  for (const t of tables) {
    const cols = t.meta.columns.filter(hasDistribution);
    for (const base of BASES)
      it(`${t.meta.table}, ${base.name}: ${cols.length} columns`, () => {
        const rand = prng(1016 + t.meta.table.length * 31 + base.name.length);
        for (const c of cols) {
          if (base === BASES[0]) fields++;
          // the counts of a filter: the group, without the column's own condition when replaced
          const { base: on, at } = filterBase(base.group, c.registered!);
          expect(at.mode === 'replace', c.id).toBe(!!base.without?.[c.registered!]);
          const { req, d } = dist(c, on);
          // one bucket: the engine's condition, and the bucket's subjects
          for (const b of d.buckets) {
            const mine = brushCondition(field(c), d.buckets, [b.key]);
            const theirs = bucketCondition(req, [b.key]);
            if (!theirs.ok) throw new Error(JSON.stringify(theirs.errors));
            if (!mine.ok) {
              // a header of one bucket only: that bucket is "everything"
              expect(d.buckets.length, `${c.id}=${String(b.key)}`).toBe(1);
              continue;
            }
            expect(mine.condition, `${c.id}=${String(b.key)}`).toEqual(theirs.condition);
            const g = withCondition(base.group, mine.condition, at);
            expect(validate(g)).toEqual([]);
            const n = count(g);
            if (n !== b.subjects) mismatches++;
            expect(n, `${c.id}=${String(b.key)}`).toBe(b.subjects);
            buckets++;
          }
          // several buckets: the group's count equals a plain count of the rows
          const values = d.buckets.filter((b) => b.key !== null);
          const miss = d.buckets.find((b) => b.key === null);
          for (let k = 0; k < 6 && values.length > 1; k++) {
            let chosen: DistBucket[];
            if (c.kind === 'number' || c.kind === 'date') {
              const i = Math.floor(rand() * values.length);
              const j = Math.min(values.length - 1, i + 1 + Math.floor(rand() * 4));
              chosen = values.slice(i, j + 1);
            } else chosen = values.filter(() => rand() < 0.5);
            if (miss && rand() < 0.4) chosen = [...chosen, miss];
            const r = brushCondition(
              field(c),
              d.buckets,
              chosen.map((b) => b.key),
            );
            if (!r.ok) {
              expect(['none', 'all']).toContain(r.reason);
              continue;
            }
            const g = withCondition(base.group, r.condition, at);
            const n = count(g);
            const want = naive(c, base, chosen);
            if (n !== want) mismatches++;
            expect(n, `${c.id} ${JSON.stringify(chosen.map((b) => b.key))}`).toBe(want);
            selections++;
          }
        }
      });
  }

  it('headers: buckets and missing add up to the rows shown; missing equals the model count', () => {
    let checked = 0;
    const subject = 'ORVANTA-301-101-0001';
    for (const t of tables) {
      for (const [scope, hs] of [
        ['group', { kind: 'group', group: BASES[1]!.group }],
        ['all', { kind: 'all' }],
        ['subject', { kind: 'subject', usubjid: subject }],
      ] as const) {
        const ev = evaluate(P, BASES[1]!.group);
        const sc: Scope =
          scope === 'all'
            ? { all: true }
            : { all: false, subjects: new Set(ev.ok ? ev.subjects : []) };
        const rows = selectRows(t.index, sc, scope === 'subject' ? subject : null);
        for (const c of t.meta.columns.filter(hasDistribution)) {
          const { d } = dist(c, headerGroup(hs));
          const sum = d.buckets.reduce((s, b) => s + (b.key === null ? 0 : b.count), 0);
          expect(sum + d.missing, `${t.meta.table}.${c.name} ${scope}`).toBe(rows.length);
          expect(d.units, `${c.id} ${scope}`).toBe(rows.length);
          expect(d.missing, `${c.id} ${scope} missing`).toBe(missingRows(t.index, rows, c));
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(250);
  });

  it('the bins and periods the interface predicts are the ones the engine returns (whole table)', () => {
    for (const t of tables)
      for (const c of t.meta.columns.filter(
        (x) => hasDistribution(x) && (x.kind === 'number' || x.kind === 'date'),
      )) {
        const ext = extent(t.index, c)!;
        const { req, d } = dist(c, headerGroup({ kind: 'all' }));
        const dim = req.by[0]!;
        const n = d.buckets.filter((b) => b.key !== null).length;
        if (c.kind === 'number')
          expect(n, c.id).toBe(binCount(ext.min, ext.max, (dim.bins as { width: number }).width));
        else {
          expect(dim.interval).toBe(dateInterval(ext.min, ext.max));
          expect(n, c.id).toBe(periodCount(ext.min, ext.max, dim.interval!));
        }
      }
  });

  it('reports the size of the comparison', () => {
    console.log(
      `GRID-FILTER fields ${fields}, single buckets ${buckets}, multi-bucket selections ${selections}, mismatches ${mismatches}`,
    );
    expect(fields).toBeGreaterThan(90);
    expect(buckets).toBeGreaterThan(1000);
    expect(selections).toBeGreaterThan(500);
    expect(mismatches).toBe(0);
  });
});
