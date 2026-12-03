import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ADAM_SPEC, toAdam } from '../../pipeline/adam/index.ts';
import { CDASH_META } from '../../pipeline/meta.ts';
import { SDTM_SPEC, toSdtm } from '../../pipeline/sdtm/index.ts';
import { COLUMNS, searchRows, SPECS, specDatasets } from './spec';
import { workbookName, workbookSheets } from './workbook';

/** The committed files, read as text: the oracle the view is compared with. */
const raw = (f: string) =>
  JSON.parse(readFileSync(new URL(`../../../spec/${f}`, import.meta.url), 'utf8')) as Record<
    string,
    unknown
  >;
type Obj = Record<string, unknown>;
const SDTM = raw('sdtm.json') as { rules: Obj[]; domains: Obj[]; ct: Record<string, Obj> };
const ADAM = raw('adam.json') as { rules: Obj[]; datasets: Obj[] };
const CDASH = raw('cdash-meta.json') as { forms: { form: string; fields: Obj[] }[] };

/** Written again here, independently of spec.ts, from the file's own fields. */
const j = (v: unknown) => (v === undefined ? '' : JSON.stringify(v));
function srcSdtm(s: unknown): string {
  if (!s) return '';
  const o = s as { form?: string | string[]; field?: string; variable?: string };
  if (o.variable !== undefined) return o.variable;
  const f = o.form === undefined ? '' : ([] as string[]).concat(o.form).join('/');
  return f ? `${f}.${o.field}` : String(o.field);
}
const srcAdam = (s: unknown) =>
  (s as Obj[])
    .map((r) => `${String(r['domain'] ?? r['dataset'])}.${String(r['variable'])}`)
    .join(', ');
const ct = (c: unknown) =>
  ((c as string[] | null) ?? [])
    .map((x) => (SDTM.ct[x] ? `${x} (${String(SDTM.ct[x]!['name'])})` : x))
    .join(', ');
const expectSdtm = (r: Obj) => [
  r['variable'],
  r['label'],
  r['type'],
  r['core'],
  r['op'],
  srcSdtm(r['source']),
  j(r['params']),
  j(r['byForm']),
  ct(r['ct']),
  j(r['ctWhere']),
  r['rule'] ?? '',
  r['description'],
];
const expectAdam = (r: Obj) => [
  r['variable'],
  r['label'],
  r['type'],
  r['core'],
  r['op'],
  srcAdam(r['source']),
  j(r['params']),
  j(r['when']),
  j(r['byKind']),
  r['rule'] ?? '',
  r['description'],
];

describe('the specification shown is the one the engines run', () => {
  it('the same objects, not copies', () => {
    expect(SPECS.sdtm).toBe(SDTM_SPEC);
    expect(SPECS.adam).toBe(ADAM_SPEC);
    expect(SPECS.cdash).toBe(CDASH_META);
    // a structurally equal copy is not the object the engine reads
    expect(SPECS.sdtm).not.toBe(structuredClone(SDTM_SPEC));
  });
  it('the engine module reads that object: a change to it changes what toSdtm writes', () => {
    const cdash = {
      meta: { STUDYID: 'X', DCUTDT: '2024-12-05', sites: [{ SITEID: '101', COUNTRY: 'USA' }] },
      forms: {},
    };
    const before = toSdtm(cdash).meta.specVersion;
    expect(before).toBe(SPECS.sdtm.specVersion);
    const was = SPECS.sdtm.specVersion;
    try {
      (SPECS.sdtm as { specVersion: number }).specVersion = was + 100;
      expect(toSdtm(cdash).meta.specVersion).toBe(was + 100);
    } finally {
      (SPECS.sdtm as { specVersion: number }).specVersion = was;
    }
    // the ADaM engine as well
    const was2 = SPECS.adam.specVersion;
    try {
      (SPECS.adam as { specVersion: number }).specVersion = was2 + 100;
      expect(toAdam(toSdtm(cdash)).meta.specVersion).toBe(was2 + 100);
    } finally {
      (SPECS.adam as { specVersion: number }).specVersion = was2;
    }
  });
});

describe('variable rows against the committed files', () => {
  it('SDTM: one row per rule, every cell from the file, per domain in the file order', () => {
    const sets = specDatasets('sdtm');
    expect(sets.map((d) => d.id)).toEqual(SDTM.domains.map((d) => d['domain']));
    for (const d of sets) {
      const want = SDTM.rules.filter((r) => r['domain'] === d.id).map(expectSdtm);
      expect(d.rows, d.id).toEqual(want);
    }
    expect(sets.reduce((a, d) => a + d.rows.length, 0)).toBe(SDTM.rules.length);
  });
  it('ADaM: one row per rule, every cell from the file', () => {
    const sets = specDatasets('adam');
    expect(sets.map((d) => d.id)).toEqual(ADAM.datasets.map((d) => d['dataset']));
    for (const d of sets) {
      const want = ADAM.rules.filter((r) => r['dataset'] === d.id).map(expectAdam);
      expect(d.rows, d.id).toEqual(want);
    }
    expect(sets.reduce((a, d) => a + d.rows.length, 0)).toBe(ADAM.rules.length);
  });
  it('CDASH: one row per field of each form', () => {
    const sets = specDatasets('cdash');
    expect(sets.map((d) => d.id)).toEqual(CDASH.forms.map((f) => f.form));
    for (const [i, d] of sets.entries())
      expect(d.rows).toEqual(CDASH.forms[i]!.fields.map((x) => [x['name'], x['label'], x['type']]));
  });
  it('every key a rule carries has a column (nothing of the file is left out of the table)', () => {
    const keys = (rs: Obj[]) => [...new Set(rs.flatMap((r) => Object.keys(r)))].sort();
    // the dataset / domain key is the table being shown (and a column of the workbook)
    expect(keys(SDTM.rules).filter((k) => k !== 'domain')).toEqual([...COLUMNS.sdtm].sort());
    expect(keys(ADAM.rules).filter((k) => k !== 'dataset')).toEqual([...COLUMNS.adam].sort());
    const fieldKeys = [...new Set(CDASH.forms.flatMap((f) => f.fields.flatMap(Object.keys)))];
    expect(fieldKeys.sort()).toEqual(['label', 'name', 'type']);
  });
  it('the column lists match the row width', () => {
    for (const l of ['cdash', 'sdtm', 'adam'] as const)
      for (const d of specDatasets(l))
        for (const r of d.rows) expect(r).toHaveLength(COLUMNS[l].length);
  });
});

describe('search', () => {
  const rows = [
    ['AGE', 'Age', 'Num'],
    ['RACE', 'Race', 'Char'],
    ['ITTFL', 'Intent-To-Treat Population Flag', 'Char'],
  ];
  it('any case, any cell, a plain substring', () => {
    expect(searchRows(rows, 'age')).toEqual([rows[0]]);
    expect(searchRows(rows, '  RACE ')).toEqual([rows[1]]);
    expect(searchRows(rows, 'char')).toEqual([rows[1], rows[2]]);
    expect(searchRows(rows, '')).toBe(rows);
    // pattern characters are text, not a pattern
    expect(searchRows(rows, '.*')).toEqual([]);
    expect(searchRows(rows, '(')).toEqual([]);
  });
  it('the same in a Turkish locale (no locale-sensitive case mapping)', () => {
    const was = String.prototype.toLocaleLowerCase;
    try {
      // a locale-aware lower case would map I to ı here
      String.prototype.toLocaleLowerCase = function () {
        return was.call(this, 'tr-TR');
      };
      expect(searchRows(rows, 'ittfl')).toEqual([rows[2]]);
      expect(searchRows(rows, 'ITTFL')).toEqual([rows[2]]);
    } finally {
      String.prototype.toLocaleLowerCase = was;
    }
  });
});

describe('workbook sheets', () => {
  const sheets = workbookSheets();
  it('names, file name and widths', () => {
    expect(sheets.map((s) => s.name)).toEqual([
      'About',
      'CDASH fields',
      'SDTM domains',
      'SDTM variables',
      'SDTM operations',
      'SDTM reference dates',
      'SDTM visits',
      'SDTM lookups',
      'SDTM codelists',
      'SDTM unmapped fields',
      'ADaM datasets',
      'ADaM variables',
      'ADaM operations',
      'ADaM constants',
      'ADaM schedule',
      'ADaM lookups',
    ]);
    expect(workbookName()).toBe(
      `cancerlens-spec-v${String(raw('sdtm.json')['specVersion'])}-${String(raw('adam.json')['specVersion'])}.xlsx`,
    );
    for (const s of sheets) {
      expect(s.widths).toHaveLength(s.header.length);
      for (const r of s.rows) expect(r).toHaveLength(s.header.length);
    }
  });
  it('the variable sheets are the file rules with their dataset in front', () => {
    const sv = sheets.find((s) => s.name === 'SDTM variables')!;
    expect(sv.rows).toEqual(SDTM.rules.map((r) => [r['domain'], ...expectSdtm(r)]));
    const av = sheets.find((s) => s.name === 'ADaM variables')!;
    expect(av.rows).toEqual(ADAM.rules.map((r) => [r['dataset'], ...expectAdam(r)]));
    const cf = sheets.find((s) => s.name === 'CDASH fields')!;
    expect(cf.rows).toHaveLength(CDASH.forms.reduce((a, f) => a + f.fields.length, 0));
    const cl = sheets.find((s) => s.name === 'SDTM codelists')!;
    expect(cl.rows.map((r) => r[0])).toEqual(Object.keys(SDTM.ct));
    expect(cl.rows.map((r) => r[5])).toEqual(
      Object.values(SDTM.ct).map((c) => (c['values'] as string[]).join(', ')),
    );
  });
  it('says synthetic data, and never anonymized or de-identified', () => {
    const text = JSON.stringify(sheets);
    expect(text).toContain('Synthetic data');
    expect(text).not.toMatch(/anonymi[sz]|de-?identif/i);
  });
});

describe('dataset facts and the other sheets against the committed files', () => {
  const sheets = workbookSheets();
  const sheet = (name: string) => sheets.find((x) => x.name === name)!.rows;
  const keys = (k: unknown) => (k as string[]).join(', ');
  const params = (d: Obj) =>
    ((d['parameters'] as Obj[] | undefined) ?? [])
      .map((p) => `${String(p['PARAMCD'])} (${String(p['PARAM'])})`)
      .join(', ');
  it('the facts shown above each table', () => {
    for (const [i, d] of specDatasets('sdtm').entries()) {
      const f = SDTM.domains[i]!;
      expect(d.label).toBe(f['label']);
      expect(d.about).toEqual([
        ['class', f['class']],
        ['structure', f['structure']],
        ['keys', keys(f['keys'])],
        ['records', JSON.stringify(f['records'])],
      ]);
    }
    for (const [i, d] of specDatasets('adam').entries()) {
      const f = ADAM.datasets[i]!;
      expect(d.label).toBe(f['label']);
      expect(d.about).toEqual([
        ['class', f['class']],
        ['structure', f['structure']],
        ['keys', keys(f['keys'])],
        ['records', (f['records'] as Obj)['description']],
        ['parameters', params(f)],
      ]);
    }
    for (const [i, d] of specDatasets('cdash').entries()) {
      const f = CDASH.forms[i]! as unknown as Obj;
      expect(d.label).toBe(f['name']);
      expect(d.about).toEqual([['byVisit', f['byVisit'] ? 'Y' : 'N']]);
    }
  });
  it('CDASH fields, SDTM domains, SDTM codelists, ADaM datasets: every cell', () => {
    expect(sheet('CDASH fields')).toEqual(
      CDASH.forms.flatMap((f) =>
        f.fields.map((x) => [
          f.form,
          (f as unknown as Obj)['name'],
          (f as unknown as Obj)['byVisit'] ? 'Y' : 'N',
          x['name'],
          x['label'],
          x['type'],
        ]),
      ),
    );
    expect(sheet('SDTM domains')).toEqual(
      SDTM.domains.map((d) => [
        d['domain'],
        d['label'],
        d['class'],
        d['structure'],
        keys(d['keys']),
        JSON.stringify(d['records']),
      ]),
    );
    expect(sheet('SDTM codelists')).toEqual(
      Object.entries(SDTM.ct).map(([code, c]) => [
        code,
        c['name'],
        c['sponsor'] ? 'Y' : 'N',
        c['version'] ?? '',
        c['retired'] ?? '',
        (c['values'] as string[]).join(', '),
        c['note'] ?? '',
      ]),
    );
    expect(sheet('ADaM datasets')).toEqual(
      ADAM.datasets.map((d) => {
        const r = d['records'] as Obj;
        return [
          d['dataset'],
          d['label'],
          d['class'],
          d['structure'],
          keys(d['keys']),
          keys(d['sortBy']),
          r['description'],
          srcAdam(r['source']),
          params(d),
        ];
      }),
    );
    const about = sheet('About');
    const sd = raw('sdtm.json');
    const ad = raw('adam.json');
    for (const [k, v] of [
      ['SDTM specification', sd['title']],
      ['SDTM standard', sd['standard']],
      ['SDTM specification version', String(sd['specVersion'])],
      ['ADaM specification', ad['title']],
      ['ADaM standard', ad['standard']],
      ['ADaM specification version', String(ad['specVersion'])],
    ])
      expect(about).toContainEqual([k, v]);
    expect(about.filter((r) => r[0] === 'SDTM note').map((r) => r[1])).toEqual(sd['notes']);
    expect(about.filter((r) => r[0] === 'ADaM note').map((r) => r[1])).toEqual(ad['notes']);
  });
});
