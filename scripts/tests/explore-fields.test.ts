import { describe, expect, it } from 'vitest';
import { FIELDS } from '../../src/engine/fields.ts';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import { COMMON_IDS, fieldSections, PICK_FIELDS } from '../../src/ui/explore/fields.ts';
import { buildGridData } from '../../src/ui/grid/dataset.ts';
import { COLUMN_SPECS } from '../../src/ui/grid/specs.ts';

/**
 * The explore page names every field as the data page's condition tags do: the label of the
 * ADaM column (without a trailing " (N)") for a registered variable, the registry's label for a
 * derived field (src/ui/grid/DataPage.tsx, `labels`).
 */
describe('field names on the explore page equal those of the data page', () => {
  const grid = buildGridData(COLUMN_SPECS, runPipeline(PUBLISHED_SEED));
  const dataPage = new Map<string, string>();
  for (const x of grid.tables)
    for (const c of x.meta.columns)
      if (c.registered) dataPage.set(c.registered, c.label.replace(/ \(N\)$/, ''));
  for (const d of FIELDS.derived) dataPage.set(d.id, d.label);

  it('all 107 fields', () => {
    expect(PICK_FIELDS).toHaveLength(FIELDS.fields.length + FIELDS.derived.length);
    expect(PICK_FIELDS).toHaveLength(107);
    for (const f of PICK_FIELDS) expect(f.label, f.id).toBe(dataPage.get(f.id));
  });

  it('the common section is the V17 minimum, every id registered and subject level', () => {
    expect(COMMON_IDS).toHaveLength(29);
    const ids = new Set(PICK_FIELDS.filter((f) => f.table === null).map((f) => f.id));
    for (const id of COMMON_IDS) expect(ids.has(id), id).toBe(true);
  });

  it('the primary tumour side comes right before its site, both early in the list (U4)', () => {
    const side = COMMON_IDS.indexOf('ADSL.PRIMSIDE');
    expect(COMMON_IDS.indexOf('ADSL.PRIMSITE')).toBe(side + 1);
    // the picker's first screen holds about ten options at 1440 px and at 375 px (e2e checks it)
    expect(side).toBeLessThan(8);
  });

  it('outside exists: subject-level fields only; inside: that dataset only', () => {
    expect(
      fieldSections(null)
        .flatMap((s) => s.fields)
        .every((f) => f.table === null),
    ).toBe(true);
    for (const ds of ['ADTTE', 'ADRS', 'ADTR', 'ADAE'])
      expect(
        fieldSections(ds)
          .flatMap((s) => s.fields)
          .every((f) => f.table === ds),
      ).toBe(true);
  });
});
