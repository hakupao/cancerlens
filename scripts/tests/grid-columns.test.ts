import { describe, expect, it } from 'vitest';
import { FIELDS } from '../../src/engine/fields.ts';
import { fixedToken } from '../../src/ui/charts/tokens.ts';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import { buildTables, MetadataError, SDTM_UNIT } from '../../src/ui/grid/columns.ts';
import { buildGridData, layerColumns, layerData, tableKey } from '../../src/ui/grid/dataset.ts';
import { groupRows, selectRows, sortRows } from '../../src/ui/grid/model.ts';
import { COLUMN_SPECS } from '../../src/ui/grid/specs.ts';

/** Column metadata of the 44 tables of the published seed, and the grid model's time on the
 * largest table. */
const data = runPipeline(PUBLISHED_SEED);
const layers = layerData(data);
const tables = buildTables(COLUMN_SPECS, layerColumns(layers));

describe('column metadata', () => {
  it('44 tables: 21 forms, 17 domains, 6 datasets, in the specifications order', () => {
    expect(tables.filter((t) => t.layer === 'cdash').map((t) => t.table)).toEqual(
      Object.keys(layers.cdash),
    );
    expect(tables.filter((t) => t.layer === 'sdtm').map((t) => t.table)).toEqual(
      COLUMN_SPECS.sdtmig.domainOrder,
    );
    expect(tables.filter((t) => t.layer === 'adam').map((t) => t.table)).toEqual(
      COLUMN_SPECS.adamMeta.datasetOrder,
    );
    expect(tables.map((t) => t.layer).join('')).toMatch(/^(cdash){21}(sdtm){17}(adam){6}$/);
  });

  it('every column of the data has metadata, and the metadata lists no column the data lacks', () => {
    for (const t of tables) {
      const cols = Object.keys(layers[t.layer][t.table]![0]!);
      expect(new Set(t.columns.map((c) => c.name)), t.table).toEqual(new Set(cols));
      expect(t.columns.length, t.table).toBe(cols.length);
      // the subject key first, then the dataset order
      const rest = cols.filter((c) => !t.subjectKey.includes(c));
      expect(
        t.columns.map((c) => c.name),
        t.table,
      ).toEqual([...t.subjectKey, ...rest]);
      for (const c of t.columns) expect(c.label.length, c.id).toBeGreaterThan(0);
    }
    const meta = {
      cdash: COLUMN_SPECS.cdash.forms.flatMap((f) => f.fields.map((x) => `${f.form}.${x.name}`)),
      sdtm: COLUMN_SPECS.sdtmig.variables.map((v) => `${v.domain}.${v.variable}`),
      adam: COLUMN_SPECS.adamMeta.variables.map((v) => `${v.dataset}.${v.variable}`),
    };
    const have = new Set(tables.flatMap((t) => t.columns.map((c) => c.id)));
    for (const ids of Object.values(meta))
      for (const id of ids) expect(have.has(id), id).toBe(true);
  });

  it('a column without metadata is an error, not a guess', () => {
    const broken = structuredClone(layers);
    broken.adam['ADSL'] = broken.adam['ADSL']!.map((r) => ({ ...r, NOPE: 1 }));
    expect(() => buildTables(COLUMN_SPECS, layerColumns(broken))).toThrow(MetadataError);
  });

  it('every CDASH date is a date stored as CRF text (so it sorts in time order)', () => {
    const dates = tables
      .filter((t) => t.layer === 'cdash')
      .flatMap((t) => t.columns.filter((c) => c.type === 'Date'));
    expect(dates.length).toBeGreaterThan(30);
    for (const c of dates) {
      expect(c.render, c.id).toBe('date');
      expect(c.dateStorage, c.id).toBe('crf');
    }
  });

  it('a quantity with a unit column has one unit (else a common scale and a mean mean nothing)', () => {
    let checked = 0;
    for (const t of tables.filter((x) => x.layer === 'sdtm'))
      for (const c of t.columns.filter((x) => x.render === 'quantity')) {
        const unit = SDTM_UNIT[c.name]!;
        const units = new Set(layers.sdtm[t.table]!.map((r) => r[unit]).filter((u) => u !== null));
        expect(units.size, `${c.id} in ${[...units].join(', ')}`).toBe(1);
        checked++;
      }
    expect(checked).toBe(2);
    // EX.EXDOSE is why: two units, so it is a code, not a quantity
    expect(new Set(layers.sdtm['EX']!.map((r) => r['EXDOSU']).filter((u) => u !== null)).size).toBe(
      2,
    );
    const all = tables.flatMap((t) => t.columns).filter((c) => c.render === 'quantity');
    expect(all.length).toBe(15);
  });

  it('render kinds follow the registry and the naming rules', () => {
    const all = tables.flatMap((t) => t.columns);
    const kind = (id: string) => all.find((c) => c.id === id)!.render;
    for (const f of FIELDS.fields) {
      const c = all.find((x) => x.id === f.id)!;
      expect(c.registered, f.id).toBe(f.id);
      const expected =
        f.variable === 'USUBJID'
          ? 'subject'
          : f.kind === 'number'
            ? /DY$/.test(f.variable)
              ? 'code'
              : 'quantity'
            : f.kind;
      expect(c.render, f.id).toBe(expected);
    }
    // no bar on sequence, visit, parameter and code numbers, or study days
    for (const id of [
      'AE.AESEQ',
      'SV.VISITNUM',
      'ADTTE.PARAMN',
      'ADSL.AGEGR1N',
      'ADSL.TRT01PN',
      'ADRS.AVISITN',
      'ADAE.ASTDY',
      'EX.EXSTDY',
      'DM.DMDY',
      'F01.BRTHYY',
      'EX.EXDOSE',
    ])
      expect(kind(id), id).toBe('code');
    for (const id of ['DM.AGE', 'TR.TRSTRESN', 'ADSL.AGE', 'ADTR.PCHG'])
      expect(kind(id), id).toBe('quantity');
    for (const id of ['ADSL.DCUTDT', 'ADSL.RANDDT', 'DM.RFSTDTC', 'F12.EXSTDAT'])
      expect(kind(id), id).toBe('date');
    expect(all.find((c) => c.id === 'ADSL.DCUTDT')!.dateStorage).toBe('days');
    for (const id of ['F01.SITEID', 'F01.SUBJID', 'DM.USUBJID', 'RELREC.USUBJID'])
      expect(kind(id), id).toBe('subject');
    expect(kind('DM.DTHFL')).toBe('flag');
    // fixed colours only for the mapped categories and arms (and their copies)
    const coloured = all.filter((c) => c.coloured).map((c) => c.id);
    expect(coloured).toEqual(
      expect.arrayContaining([
        'ADSL.TRT01P',
        'ADAE.TRTA',
        'DM.ARM',
        'DM.ARMCD',
        'F08.ARMCD',
        'ADRS.AVALC',
        'ADSL.RASSTAT',
      ]),
    );
    expect(coloured).not.toContain('ADSL.SEX');
    // a category has the same colour wherever it is shown
    for (const f of ['ADSL.STRAT1R', 'ADTTE.STRAT1R', 'F08.STRATRAS']) {
      expect(fixedToken(f, 'RAS WILD-TYPE'), f).toBe(fixedToken('ADSL.RASSTAT', 'WILD-TYPE'));
      expect(fixedToken(f, 'RAS MUTANT'), f).toBe(fixedToken('ADSL.RASSTAT', 'MUTANT'));
    }
    for (const f of ['ADSL.STRAT3R', 'ADTTE.STRAT3R', 'F08.STRATECO'])
      for (const v of ['0', '1'])
        expect(fixedToken(f, v), f).toBe(fixedToken('ADSL.ECOGBL', Number(v)));
    expect(all.find((c) => c.id === 'F08.ARMCD')!.armCodes).toEqual(
      COLUMN_SPECS.sdtm.lookups['arm']!.map,
    );
  });
});

describe('grid model time on the largest table (EX, 21,847 rows)', () => {
  it('build, select, sort and group', () => {
    const t0 = performance.now();
    const g = buildGridData(COLUMN_SPECS, data);
    const t1 = performance.now();
    const ex = g.byKey.get(tableKey('sdtm', 'EX'))!;
    const f12 = g.byKey.get(tableKey('cdash', 'F12'))!;
    expect(ex.index.rows.length).toBe(21847);
    const med = (f: () => void) => {
      const xs: number[] = [];
      for (let i = 0; i < 21; i++) {
        const a = performance.now();
        f();
        xs.push(performance.now() - a);
      }
      return xs.sort((a, b) => a - b)[10]!;
    };
    const col = (name: string) => ex.meta.columns.find((c) => c.name === name)!;
    const quantities = ex.meta.columns.filter((c) => c.render === 'quantity');
    const all = selectRows(ex.index, { all: true }, null);
    const times = {
      build: t1 - t0,
      select: med(() => selectRows(ex.index, { all: true }, null)),
      sortText: med(() => sortRows(ex.index, all, col('EXTRT'), 'desc')),
      sortDate: med(() =>
        sortRows(
          f12.index,
          all,
          f12.meta.columns.find((c) => c.name === 'EXSTDAT')!,
          'asc',
        ),
      ),
      group: med(() => groupRows(ex.index, all, all, col('EXTRT'), quantities)),
    };
    console.log(`GRID-TIME ${JSON.stringify(times)}`);
    expect(times.sortText).toBeLessThan(200);
  });
});
