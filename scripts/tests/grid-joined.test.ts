import { describe, expect, it } from 'vitest';
import { run } from '../../src/engine/aggregate/index.ts';
import { evaluate, prepare, type Group } from '../../src/engine/query/index.ts';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import { daysToIso } from '../../src/pipeline/sdtm/dates.ts';
import { filterBase, withCondition } from '../../src/ui/group/edit.ts';
import { brushCondition } from '../../src/ui/grid/brush.ts';
import { buildGridData, tableKey } from '../../src/ui/grid/dataset.ts';
import {
  ALL_SCREENED,
  columnRequest,
  MAX_BINS,
  MAX_PERIODS,
  readDist,
  type ColumnDist,
  type DistBucket,
} from '../../src/ui/grid/distribution.ts';
import { binExtent, extent, joinColumns } from '../../src/ui/grid/model.ts';
import type { ColumnMeta, Row, Value } from '../../src/ui/grid/columns.ts';
import { COLUMN_SPECS } from '../../src/ui/grid/specs.ts';

/**
 * The columns joined from ADSL onto the record-level ADaM tables, against a count written here:
 * for every table and every joined column, each bucket of the header's distribution (an engine
 * `aggregate` request on the table, by the ADSL field, counting records) equals the number of the
 * table's records whose subject's ADSL value falls in that bucket (record → USUBJID → ADSL);
 * and the filter of one bucket (a subject-level condition, no `exists`) keeps as many subjects
 * as the engine's `evaluate` and as the ADSL rows of the group whose value is in the bucket.
 */
const data = runPipeline(PUBLISHED_SEED);
const P = prepare(data.adam);
const grid = buildGridData(COLUMN_SPECS, data);
const adsl = grid.byKey.get(tableKey('adam', 'ADSL'))!;
const adslBy = new Map(adsl.index.rows.map((r) => [r['USUBJID'] as string, r]));
const TABLES = grid.tables.filter((t) => t.meta.layer === 'adam' && t.meta.table !== 'ADSL');

const GROUPS: Record<string, Group> = {
  itt: { v: 1, population: 'ITT', where: { and: [] } },
  female: {
    v: 1,
    population: 'SAF',
    where: { and: [{ field: 'ADSL.SEX', op: 'in', value: ['F'] }] },
  } as Group,
};
const subjectsOf = (g: Group) => {
  const r = evaluate(P, g);
  if (!r.ok) throw new Error('group');
  return new Set(r.subjects);
};

/** The bucket a value falls in, found here from the bounds the engine returned. */
function bucketOf(col: ColumnMeta, buckets: readonly DistBucket[], v: Value): DistBucket | null {
  if (v === null || v === undefined) {
    if (col.nullIsNo) return buckets.find((b) => b.key === 'N') ?? null;
    return buckets.find((b) => b.key === null) ?? null;
  }
  if (col.kind === 'number')
    return (
      buckets.find((b) => b.key !== null && (v as number) >= b.min! && (v as number) < b.max!) ??
      null
    );
  if (col.kind === 'date') {
    const iso = daysToIso(v as number);
    return buckets.find((b) => b.key !== null && iso >= b.from! && iso <= b.to!) ?? null;
  }
  return buckets.find((b) => b.key === v) ?? null;
}

describe('every record-level ADaM table can join the same ADSL fields', () => {
  it('ADTTE, ADRS, ADTR, ADAE and ADGF: the 59 registered ADSL fields but USUBJID, in registry order', () => {
    expect(TABLES.map((t) => t.meta.table)).toEqual(['ADTTE', 'ADRS', 'ADTR', 'ADAE', 'ADGF']);
    const ids = COLUMN_SPECS.registry.fields
      .filter((f) => f.dataset === 'ADSL' && f.id !== 'ADSL.USUBJID')
      .map((f) => f.id);
    expect(ids).toHaveLength(59);
    for (const t of TABLES) {
      expect(t.meta.joinable.map((c) => c.name)).toEqual(ids);
      for (const c of t.meta.joinable) {
        const own = adsl.meta.columns.find((x) => x.name === c.joined)!;
        // drawn as in ADSL: the same metadata but its name and the table it is on
        expect({ ...c, name: own.name, table: 'ADSL', joined: null }).toEqual(own);
        expect(c.table).toBe(t.meta.table);
      }
    }
    for (const t of grid.tables.filter((x) => !TABLES.includes(x)))
      expect(t.meta.joinable, t.meta.table).toEqual([]);
  });
});

for (const [gname, group] of Object.entries(GROUPS))
  describe(`joined distributions and filters, group ${gname}`, () => {
    const inGroup = subjectsOf(group);
    for (const t of TABLES)
      it(`${t.meta.table} × 59`, () => {
        const ix = joinColumns(t.index, adsl.index, t.meta.joinable);
        let buckets = 0;
        for (const col of t.meta.joinable) {
          const req = columnRequest(col, group, binExtent(t.index, adsl.index, col))!;
          expect(req.source, col.name).toBe(t.meta.table);
          expect(req.metric).toEqual({ count: 'records' });
          const dist = readDist(col, run(P, req)) as ColumnDist;
          expect(dist, col.name).not.toBeNull();
          expect(dist.level).toBe('subject');
          // naive: every record of the group's subjects, through USUBJID to its ADSL value
          const naive = new Map<DistBucket, number>();
          let units = 0;
          for (let i = 0; i < t.index.rows.length; i++) {
            const s = t.index.subject[i];
            if (!s || !inGroup.has(s)) continue;
            units++;
            const v = (adslBy.get(s) as Row)[col.joined!] ?? null;
            // the joined row carries the same value
            expect(ix.rows[i]![col.name] ?? null).toBe(v);
            const b = bucketOf(col, dist.buckets, v);
            expect(b, `${col.name}: ${String(v)} has no bucket`).not.toBeNull();
            naive.set(b!, (naive.get(b!) ?? 0) + 1);
          }
          expect(dist.units, col.name).toBe(units);
          for (const b of dist.buckets) {
            expect(b.count, `${col.name} ${JSON.stringify(b.key)}`).toBe(naive.get(b) ?? 0);
            buckets++;
          }
          // one bucket as a filter: a subject-level condition on the ADSL field
          const { base, at } = filterBase(group, col.registered!);
          if (at.mode === 'replace') continue;
          for (const b of dist.buckets) {
            const brush = brushCondition(
              { id: col.registered!, kind: col.kind!, dataset: null },
              dist.buckets,
              [b.key],
            );
            if (!brush.ok) continue;
            expect(JSON.stringify(brush.condition)).not.toContain('exists');
            const ev = evaluate(P, withCondition(base, brush.condition, at));
            expect(ev.ok).toBe(true);
            let want = 0;
            for (const s of inGroup)
              if (bucketOf(col, dist.buckets, (adslBy.get(s) as Row)[col.joined!] ?? null) === b)
                want++;
            expect(ev.ok && ev.count, `${col.name} ${JSON.stringify(b.key)}`).toBe(want);
          }
        }
        expect(buckets).toBeGreaterThan(58);
      });
  });

describe('a joined column is binned as its variable is on ADSL', () => {
  const STARTS: Record<string, Group> = {
    itt: GROUPS['itt']!,
    screened: { v: 1, population: 'SCREENED', where: { and: [] } } as Group,
    allRecords: ALL_SCREENED,
    nobody: {
      v: 1,
      population: 'ITT',
      where: { and: [{ field: 'ADSL.USUBJID', op: 'in', value: ['NOBODY'] }] },
    } as Group,
  };
  const ranged = (t: (typeof TABLES)[number]) =>
    t.meta.joinable.filter((c) => c.kind === 'number' || c.kind === 'date');
  const adslCol = (c: ColumnMeta) => adsl.meta.columns.find((x) => x.name === c.joined)!;

  it('the same bin width or period as on the ADSL tab, and never more buckets than allowed', () => {
    let n = 0;
    for (const t of TABLES)
      for (const col of ranged(t)) {
        const own = columnRequest(adslCol(col), STARTS['itt']!, extent(adsl.index, adslCol(col)))!;
        for (const [name, g] of Object.entries(STARTS)) {
          const req = columnRequest(col, g, binExtent(t.index, adsl.index, col))!;
          expect(req.by[0], `${t.meta.table} ${col.name}`).toEqual(own.by[0]);
          const r = run(P, req);
          if (!r.ok || r.type !== 'aggregate') throw new Error(JSON.stringify(r));
          const values = r.dims[0]!.buckets.filter((b) => b.key !== null).length;
          expect(values, `${t.meta.table} ${col.name} ${name}`).toBeLessThanOrEqual(
            col.kind === 'date' ? MAX_PERIODS : MAX_BINS,
          );
          n++;
        }
      }
    expect(n).toBeGreaterThan(4 * 4 * 10);
  });

  it('LSTALVDT: quarters on every table (its range over the records alone would give months)', () => {
    for (const t of TABLES) {
      const col = t.meta.joinable.find((c) => c.name === 'ADSL.LSTALVDT')!;
      const req = columnRequest(col, STARTS['allRecords']!, binExtent(t.index, adsl.index, col))!;
      expect(req.by[0], t.meta.table).toEqual({ field: 'ADSL.LSTALVDT', interval: 'quarter' });
      const ix = joinColumns(t.index, adsl.index, [col]);
      expect(columnRequest(col, STARTS['allRecords']!, extent(ix, col))!.by[0]).toEqual({
        field: 'ADSL.LSTALVDT',
        interval: 'month',
      });
    }
  });
});
