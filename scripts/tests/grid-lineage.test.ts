import { describe, expect, it } from 'vitest';
import { FIELDS } from '../../src/engine/fields.ts';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import { SDTM_SPEC } from '../../src/pipeline/sdtm/index.ts';
import { lineage, type LineageNode } from '../../src/ui/inspector/lineage.ts';
import { buildGridData } from '../../src/ui/grid/dataset.ts';
import { resolveVar, type Known } from '../../src/ui/grid/params.ts';
import { COLUMN_SPECS, LINEAGE_SPECS } from '../../src/ui/grid/specs.ts';

/** Every variable a lineage names (and links to the data page) opens a table and a column. */
const grid = buildGridData(COLUMN_SPECS, runPipeline(PUBLISHED_SEED));
const known: Known = {
  tables: grid.tables.map((t) => ({
    layer: t.meta.layer,
    table: t.meta.table,
    columns: t.meta.columns.map((c) => c.name),
  })),
  subjects: new Set(),
  derived: FIELDS.derived,
};
const flat = (n: LineageNode): LineageNode[] => [n, ...n.children.flatMap(flat)];

describe('lineage ids open on the data page', () => {
  it('registry fields, derived fields and every SDTM variable: no node id the page cannot open', () => {
    const starts = [
      ...FIELDS.fields.map((f) => f.id),
      ...FIELDS.derived.map((d) => d.id),
      ...(SDTM_SPEC.rules as { domain: string; variable: string }[]).map(
        (r) => `${r.domain}.${r.variable}`,
      ),
    ];
    const ids = new Set<string>();
    for (const s of starts)
      for (const n of flat(lineage(s, LINEAGE_SPECS)))
        if (n.level === 'adam' || n.level === 'sdtm' || n.level === 'cdash') ids.add(n.id);
    const cdash = [...ids].filter((i) => /^F\d\d\./.test(i));
    expect(ids.size).toBeGreaterThan(300);
    expect(cdash.length).toBeGreaterThan(80);
    expect([...ids].filter((i) => resolveVar(i, known) === null)).toEqual([]);
  });

  it('a field read on several forms is one node per form that has it', () => {
    const n = flat(lineage('DS.DSTERM', LINEAGE_SPECS)).filter((x) => x.level === 'cdash');
    expect(n.map((x) => x.id).sort()).toEqual(['F16.DSTERM', 'F17.DSTERM']);
    expect(n.every((x) => x.label === 'Verbatim')).toBe(true);
  });
});
