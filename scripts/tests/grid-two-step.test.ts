import { describe, expect, it } from 'vitest';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import { summarize } from '../../src/ui/data/summary.ts';
import { buildTables, type LayerColumns, type Row } from '../../src/ui/grid/columns.ts';
import { buildGridBase, layerData, tableKey, withLayers } from '../../src/ui/grid/dataset.ts';
import { cdashSubjects, indexTable, usubjidOf, visitOrder } from '../../src/ui/grid/model.ts';
import { COLUMN_SPECS } from '../../src/ui/grid/specs.ts';

/**
 * Step 56b: the data page builds its tables in two steps, from ADaM and the summary of SDTM and
 * CDASH the worker sends with it, then with SDTM and CDASH once they come. Every value the first
 * step takes from the summary equals what the whole data gives, computed here from the rows
 * themselves; the second step gives the indexes a build from the whole data gives.
 */
const data = runPipeline(PUBLISHED_SEED);
const layers = layerData(data);
const summary = summarize(data);
const base = buildGridBase(COLUMN_SPECS, { adam: data.adam, summary });
const full = withLayers(base, data);

/** Every table's columns, read from the whole data: the keys of its first row. */
const whole: LayerColumns = {
  cdash: {},
  sdtm: {},
  adam: {},
};
for (const l of ['cdash', 'sdtm', 'adam'] as const)
  for (const [k, rows] of Object.entries(layers[l]))
    whole[l][k] = rows[0] ? Object.keys(rows[0]) : [];

describe('the first step (ADaM and the summary)', () => {
  it('every table’s metadata equals the one built from the whole data (names, order, kinds)', () => {
    expect(base.tables.map((t) => t.meta)).toEqual(buildTables(COLUMN_SPECS, whole));
    expect(base.tables).toHaveLength(44);
  });

  it('the column names are those of the whole data, table by table', () => {
    for (const t of base.tables)
      expect(new Set(t.meta.columns.map((c) => c.name)), t.meta.table).toEqual(
        new Set(whole[t.meta.layer][t.meta.table]),
      );
  });

  it('the subjects are DM’s USUBJID, the visit order is that of SV', () => {
    const dm = layers.sdtm['DM']!;
    expect([...base.subjects]).toEqual(dm.map((r) => r['USUBJID']));
    expect(base.subjects.size).toBeGreaterThan(0);
    expect([...base.visits]).toEqual([...visitOrder(layers.sdtm['SV']!)]);
  });

  it('every table’s record count is its number of rows', () => {
    for (const l of ['cdash', 'sdtm', 'adam'] as const)
      for (const [k, rows] of Object.entries(layers[l]))
        expect(base.records.get(tableKey(l, k)), k).toBe(rows.length);
  });

  it('ADaM is indexed; SDTM and CDASH wait (empty indexes)', () => {
    expect(base.layers).toBe(false);
    for (const t of base.tables) {
      const rows = layers[t.meta.layer][t.meta.table]!;
      if (t.meta.layer === 'adam') expect(t.index.rows, t.meta.table).toBe(rows);
      else expect(t.index.rows, t.meta.table).toHaveLength(0);
    }
  });

  it('is small: the summary is under 1% of ADaM (JSON characters)', () => {
    const n = JSON.stringify(summary).length;
    expect(n).toBeLessThan(JSON.stringify(data.adam).length / 100);
  });
});

describe('the second step (SDTM and CDASH)', () => {
  const dmKey = cdashSubjects(layers.sdtm['DM']!);
  it('the same metadata and ADaM tables (the same objects), SDTM and CDASH indexed as a whole build', () => {
    expect(full.layers).toBe(true);
    full.tables.forEach((t, i) => {
      const b = base.tables[i]!;
      expect(t.meta).toBe(b.meta);
      if (t.meta.layer === 'adam') expect(t).toBe(b);
      else {
        const rows = layers[t.meta.layer][t.meta.table] as Row[];
        expect(t.index, t.meta.table).toEqual(
          indexTable(rows, t.meta.layer === 'cdash' ? dmKey : usubjidOf),
        );
      }
      expect(full.byKey.get(tableKey(t.meta.layer, t.meta.table))).toBe(t);
    });
  });
});
