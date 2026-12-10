import { describe, expect, it } from 'vitest';
import { run } from '../../src/engine/aggregate/index.ts';
import { FIELDS } from '../../src/engine/fields.ts';
import { evaluate, prepare } from '../../src/engine/query/index.ts';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import { buildGridData, tableKey } from '../../src/ui/grid/dataset.ts';
import { groupRows, selectRows, sortRows, type Scope } from '../../src/ui/grid/model.ts';
import { COLUMN_SPECS } from '../../src/ui/grid/specs.ts';

/**
 * The grid model against the engine on the published seed: for each group, the rows, subjects
 * and means of the grid's groups equal the buckets of an `aggregate` request on the same field.
 * Mapping of the two (written out, nothing is filtered away):
 * - a bucket with no unit (a registry value nobody has, such as ECOG 2) has no grid group;
 * - a Y / null flag has no missing bucket in the engine: its `N` bucket is the grid's missing
 *   group (the records whose value is null);
 * - every other bucket key is the grid group key as stored (numbers stay numbers).
 */
const data = runPipeline(PUBLISHED_SEED);
const P = prepare(data.adam);
const grid = buildGridData(COLUMN_SPECS, data);
const GROUPS = {
  default: { v: 1, population: 'ITT', where: { and: [] } },
  rasWild: {
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] },
  },
};
const scopeOf = (g: unknown): Scope => {
  const r = evaluate(P, g as never);
  if (!r.ok) throw new Error('group');
  return { all: false, subjects: new Set(r.subjects) };
};
type Bucket = {
  key: string | number | null;
  subjects: number;
  value: number | { n: number; missing: number; mean: number | null };
};
const agg = (body: Record<string, unknown>, group: unknown) => {
  const r = run(P, { v: 1, type: 'aggregate', group, ...body });
  if (!r.ok || r.type !== 'aggregate') throw new Error(JSON.stringify(r));
  return r.dims[0]!.buckets as unknown as Bucket[];
};
const gridKey = (field: string, key: Bucket['key']) => {
  const f = FIELDS.fields.find((x) => x.id === field)!;
  return f.kind === 'flag' && f.no === null && key === 'N' ? null : key;
};

let compared = 0;
let maxDiff = 0;

describe('grid model = engine aggregate (published seed)', () => {
  const adsl = grid.byKey.get(tableKey('adam', 'ADSL'))!;
  const col = (name: string) => adsl.meta.columns.find((c) => c.name === name)!;
  const numbers = FIELDS.fields.filter((f) => f.dataset === 'ADSL' && f.kind === 'number');
  const classes = FIELDS.fields.filter(
    (f) => f.dataset === 'ADSL' && ['category', 'ordinal', 'flag'].includes(f.kind),
  );
  it('covers the fields', () => {
    expect(numbers.map((f) => f.variable)).toEqual([
      'AGE',
      'TRTDURD',
      'METORGN',
      'BSLD',
      'ORVBM1BL',
    ]);
    expect(classes.length).toBeGreaterThan(40);
  });
  for (const [gname, group] of Object.entries(GROUPS))
    it(`ADSL, ${gname} group: every number x every category, ordinal and flag`, () => {
      const scope = scopeOf(group);
      const rows = selectRows(adsl.index, scope, null);
      for (const c of classes) {
        const groups = groupRows(
          adsl.index,
          rows,
          rows,
          col(c.variable),
          numbers.map((n) => col(n.variable)),
        );
        for (const n of numbers) {
          const buckets = agg(
            { source: 'ADSL', by: [{ field: c.id }], metric: { summary: n.id } },
            group,
          );
          const used = buckets.filter(
            (b) => typeof b.value === 'object' && b.value.n + b.value.missing > 0,
          );
          expect(groups.length, `${c.id} x ${n.id}`).toBe(used.length);
          for (const b of used) {
            const s = b.value as { n: number; missing: number; mean: number | null };
            const g = groups.find((x) => x.key === gridKey(c.id, b.key));
            expect(g, `${c.id}=${String(b.key)}`).toBeDefined();
            expect(g!.records, `${c.id}=${String(b.key)} rows`).toBe(s.n + s.missing);
            expect(g!.subjects, `${c.id}=${String(b.key)} subjects`).toBe(b.subjects);
            const m = g!.means[n.variable]!;
            expect(m.n, `${c.id}=${String(b.key)} ${n.id} n`).toBe(s.n);
            if (s.mean === null) expect(m.mean).toBeNull();
            else {
              maxDiff = Math.max(maxDiff, Math.abs(m.mean! - s.mean));
              expect(m.mean, `${c.id}=${String(b.key)} ${n.id} mean`).toBe(s.mean);
            }
            compared++;
          }
        }
      }
    });

  const RECORDS: [string, string][] = [
    ['ADAE', 'AESER'],
    ['ADAE', 'AEREL'],
    ['ADTR', 'AVISIT'],
    ['ADTR', 'ABLFL'],
  ];
  for (const [gname, group] of Object.entries(GROUPS))
    for (const [ds, v] of RECORDS)
      it(`${ds} by ${v}, ${gname} group: records and subjects`, () => {
        const t = grid.byKey.get(tableKey('adam', ds))!;
        const rows = selectRows(t.index, scopeOf(group), null);
        const quantity = t.meta.columns.filter((c) => c.render === 'quantity');
        const groups = groupRows(
          t.index,
          rows,
          rows,
          t.meta.columns.find((c) => c.name === v)!,
          quantity,
        );
        const field = `${ds}.${v}`;
        const recs = agg({ source: ds, by: [{ field }], metric: { count: 'records' } }, group);
        const subs = agg({ source: ds, by: [{ field }], metric: { count: 'subjects' } }, group);
        const used = recs.filter((b) => (b.value as number) > 0);
        expect(groups.length).toBe(used.length);
        for (const b of used) {
          const g = groups.find((x) => x.key === gridKey(field, b.key))!;
          expect(g, String(b.key)).toBeDefined();
          expect(g.records).toBe(b.value);
          expect(g.subjects).toBe(subs.find((x) => x.key === b.key)!.value);
          compared++;
        }
        if (ds === 'ADTR') {
          const sums = agg(
            { source: ds, by: [{ field }], metric: { summary: 'ADTR.AVAL' } },
            group,
          );
          for (const b of sums) {
            const s = b.value as { n: number; missing: number; mean: number | null };
            if (s.n + s.missing === 0) continue;
            const m = groups.find((x) => x.key === gridKey(field, b.key))!.means['AVAL']!;
            expect(m.n).toBe(s.n);
            expect(m.mean).toBe(s.mean);
            if (s.mean !== null) maxDiff = Math.max(maxDiff, Math.abs(m.mean! - s.mean));
            compared++;
          }
        }
      });

  it('sorted, then grouped: each group keeps the sorted order of its rows', () => {
    const t = grid.byKey.get(tableKey('adam', 'ADTR'))!;
    const col = (n: string) => t.meta.columns.find((c) => c.name === n)!;
    const rows = selectRows(t.index, scopeOf(GROUPS.default), null);
    for (const dir of ['asc', 'desc'] as const) {
      const ordered = sortRows(t.index, rows, col('PCHG'), dir);
      const groups = groupRows(t.index, rows, ordered, col('AVISIT'), []);
      for (const g of groups)
        expect(g.rows, String(g.key)).toEqual(
          ordered.filter((i) => (t.index.rows[i]!['AVISIT'] ?? null) === g.key),
        );
      expect(groups.flatMap((g) => g.rows).sort((a, b) => a - b)).toEqual([...rows]);
    }
  });

  it('reports the size of the comparison', () => {
    console.log(`GRID-ENGINE compared ${compared} buckets, largest mean difference ${maxDiff}`);
    expect(compared).toBeGreaterThan(500);
    expect(maxDiff).toBe(0);
  });
});
