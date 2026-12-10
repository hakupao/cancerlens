import { describe, expect, it } from 'vitest';
import zh from '../../src/i18n/zh.json';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import { fieldNames } from '../../src/ui/components/useFieldNames.ts';
import { buildGridData, tableKey } from '../../src/ui/grid/dataset.ts';
import { readerNames } from '../../src/ui/grid/names.ts';
import { COLUMN_SPECS } from '../../src/ui/grid/specs.ts';

/**
 * The Data page's "Labels" mode on the published data, zh (Step 21 U1 and its fix round): the
 * arm's description, a parameter's text, flags and the record tables' copy of the arm read by
 * name; every PARAM of a table stands for one PARAMCD, so naming PARAM by its code is safe.
 */
const grid = buildGridData(COLUMN_SPECS, runPipeline(PUBLISHED_SEED));
const codes = new Map<string, Map<string, Set<string>>>();
for (const t of grid.tables) {
  if (t.meta.layer !== 'adam') continue;
  for (const r of t.index.rows)
    if (typeof r['PARAM'] === 'string' && typeof r['PARAMCD'] === 'string') {
      const m = codes.get(t.meta.table) ?? new Map<string, Set<string>>();
      codes.set(t.meta.table, m);
      m.set(r['PARAM'], (m.get(r['PARAM']) ?? new Set()).add(r['PARAMCD']));
    }
}
const names = readerNames(fieldNames(zh as never), {
  yes: zh.explore.builder.yes,
  no: zh.explore.builder.no,
  paramCode: (table, param) => [...(codes.get(table)?.get(param) ?? [])][0] ?? null,
  adamColumn: (name) => (zh.grid.adamColumns as Record<string, string>)[name] ?? null,
});
const noExtras = { yes: 'Y', no: 'N', paramCode: () => null, adamColumn: () => null };
const col = (table: string, name: string) =>
  grid.byKey.get(tableKey('adam', table))!.meta.columns.find((c) => c.name === name)!;

describe('the Data page in "Labels" mode, zh', () => {
  it('every PARAM stands for one PARAMCD (ADTTE, ADRS, ADTR, ADGF)', () => {
    expect([...codes.keys()].sort()).toEqual(['ADGF', 'ADRS', 'ADTR', 'ADTTE']);
    for (const [t, m] of codes) for (const [p, s] of m) expect(s.size, `${t} ${p}`).toBe(1);
  });
  it('ARM and ACTARM take the arm names; TRT01P keeps its heading', () => {
    for (const n of ['ARM', 'ACTARM', 'TRT01P', 'TRT01A'])
      expect(names.value(col('ADSL', n), 'Chemotherapy + Biologic')).toBe('对照组');
    expect(names.column(col('ADSL', 'ARM'))).toBe('治疗组（描述）');
    expect(names.column(col('ADSL', 'TRT01P'))).toBe('治疗组');
    // P13: a heading with its unit
    expect(names.column(col('ADSL', 'AGE'))).toBe('年龄（岁）');
  });
  it('PARAM by its row’s PARAMCD; a text without a code as stored', () => {
    for (const [t, m] of codes)
      for (const [p, s] of m) {
        const want = (zh.values as Record<string, Record<string, string>>)[`${t}_PARAMCD`]![
          [...s][0]!
        ]!;
        expect(names.value(col(t, 'PARAM'), p), `${t} ${p}`).toBe(want);
      }
    expect(names.value(col('ADTR', 'PARAM'), 'no such text')).toBe('no such text');
  });
  it('flags read as on the Explore page; AETERM stays as reported', () => {
    expect(names.value(col('ADSL', 'ITTFL'), 'Y')).toBe('是（Y）');
    expect(names.value(col('ADSL', 'ITTFL'), 'N')).toBe('否（N）');
    expect(names.value(col('ADAE', 'TRTEMFL'), 'Y')).toBe('是（Y）');
    const term = col('ADAE', 'AETERM');
    expect(names.value(term, 'Diarrhoea')).toBe('Diarrhoea');
  });
});

describe('"Labels" mode names every ADaM column (Step 22): none keeps its CDISC label', () => {
  const adam = grid.tables.filter((t) => t.meta.layer === 'adam');
  it('zh: every column of every ADaM table has a name from the dictionary', () => {
    const left = adam.flatMap((t) =>
      t.meta.columns
        .filter((c) => names.column(c) === c.label)
        .map((c) => `${t.meta.table}.${c.name}`),
    );
    expect(left).toEqual([]);
    expect(names.column(col('ADSL', 'STUDYID'))).toBe('研究编号');
    expect(names.column(col('ADTTE', 'SRCSEQ'))).toBe('来源记录序号');
    expect(names.column(col('ADAE', 'AESEQ'))).toBe('记录序号');
  });
  it('the names are for ADaM only: SDTM keeps its labels (the same variable names)', () => {
    const dm = grid.byKey
      .get(tableKey('sdtm', 'DM'))!
      .meta.columns.find((c) => c.name === 'STUDYID')!;
    expect(names.column(dm)).toBe(dm.label);
  });
  it('every name the ADaM tables need is in en, ja and zh, and no other', async () => {
    const need = new Set(
      adam.flatMap((t) =>
        t.meta.columns
          .filter(
            (c) => readerNames(fieldNames(zh as never), { ...noExtras }).column(c) === c.label,
          )
          .map((c) => c.name),
      ),
    );
    for (const l of ['en', 'ja', 'zh'] as const) {
      const d = (await import(`../../src/i18n/${l}.json`)) as { grid: { adamColumns: object } };
      expect(Object.keys(d.grid.adamColumns).sort(), l).toEqual([...need].sort());
    }
  });
});
