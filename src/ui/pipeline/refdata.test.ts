import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ADAM_SPEC } from '../../pipeline/adam/index.ts';
import { SDTM_SPEC } from '../../pipeline/sdtm/index.ts';
import { cellRefs, refId, refTables, refTarget, type RefPart } from './refdata';
import { COLUMNS, SPECS, specDatasets } from './spec';
import { workbookSheets } from './workbook';

type Obj = Record<string, unknown>;
const raw = (f: string) =>
  JSON.parse(readFileSync(new URL(`../../../spec/${f}`, import.meta.url), 'utf8')) as Obj;
const SDTM = raw('sdtm.json');
const ADAM = raw('adam.json');
const str = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

/** Every `"lookup": name` anywhere in the rules of a file (params and the per-form / per-kind
 * overrides), found by walking the raw JSON, not through the cell text. */
function lookupsUsed(rules: unknown): Set<string> {
  const out = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        if (k === 'lookup' && typeof x === 'string') out.add(x);
        walk(x);
      }
  };
  walk(rules);
  return out;
}

describe('reference data is the engines’ own', () => {
  it('the tables read the objects the engines run', () => {
    expect(SPECS.sdtm.lookups).toBe(SDTM_SPEC.lookups);
    expect(SPECS.adam.lookups).toBe(ADAM_SPEC.lookups);
    expect(SPECS.adam.schedule).toBe(ADAM_SPEC.schedule);
    expect(SPECS.sdtm.visits).toBe(SDTM_SPEC.visits);
  });
});

describe('every reference in a rule cell resolves to a table shown', () => {
  for (const part of ['sdtm', 'adam'] as RefPart[])
    it(part, () => {
      const shown = new Set(refTables(part).map((t) => t.id));
      const found = new Set<string>();
      let n = 0;
      for (const d of specDatasets(part))
        for (const r of d.rows)
          r.forEach((cell, j) => {
            for (const ref of cellRefs(COLUMNS[part][j]!, cell)) {
              n++;
              const target = refTarget(part, ref);
              expect(target, `${d.id} ${r[0]} ${ref.kind} ${ref.name}`).not.toBeNull();
              expect(shown.has(target!), target!).toBe(true);
              if (ref.kind === 'lookup') {
                found.add(ref.name);
                expect(cell.slice(ref.at[0], ref.at[1])).toBe(ref.name);
              }
            }
          });
      expect(n).toBeGreaterThan(0);
      // the cell scan finds every lookup the raw file uses
      expect([...found].sort()).toEqual(
        [...lookupsUsed((part === 'sdtm' ? SDTM : ADAM)['rules'])].sort(),
      );
    });
  it('an unknown name does not resolve', () => {
    expect(refTarget('sdtm', { kind: 'lookup', name: 'nope' })).toBeNull();
    expect(refTarget('adam', { kind: 'lookup', name: 'arm' })).toBeNull();
    expect(refTarget('adam', { kind: 'ct', name: 'C66731' })).toBeNull();
    expect(refTarget('sdtm', { kind: 'ops', name: 'lookup' })).toBeNull();
    expect(refTarget('sdtm', { kind: 'lookup', name: 'toString' })).toBeNull();
    expect(refTarget('sdtm', { kind: 'lookup', name: 'arm' })).toBe(refId('sdtm', 'lookup', 'arm'));
  });
  it('a lookup column a rule reads exists in its table', () => {
    for (const r of SPECS.sdtm.rules) {
      const p = r.params as { lookup?: string; column?: string } | undefined;
      if (p?.lookup && p.column)
        expect(SPECS.sdtm.lookups[p.lookup]!.columns, `${r.domain}.${r.variable}`).toContain(
          p.column,
        );
    }
  });
  it('cell parsing', () => {
    expect(cellRefs('params', '{"lookup":"region","x":1}')).toEqual([
      { kind: 'lookup', name: 'region', at: [11, 17] },
    ]);
    expect(cellRefs('ct', 'C66731 (Sex), C66742 (No Yes Response)').map((r) => r.name)).toEqual([
      'C66731',
      'C66742',
    ]);
    expect(cellRefs('op', 'derive:exists')).toEqual([{ kind: 'ops', name: 'derive', at: [0, 13] }]);
    expect(cellRefs('description', '{"lookup":"x"}')).toEqual([]);
    expect(cellRefs('ct', '')).toEqual([]);
  });
});

describe('reference tables against the committed files (written again here)', () => {
  const sheet = (name: string) => workbookSheets().find((s) => s.name === name)!.rows;
  it('SDTM', () => {
    const ops = SDTM['ops'] as Obj;
    expect(sheet('SDTM operations')).toEqual(Object.entries(ops).map(([k, v]) => [k, v]));
    const ref = SDTM['reference'] as Record<string, Obj> & { lastContactSkip: Obj[] };
    expect(sheet('SDTM reference dates')).toEqual([
      ...['consent', 'randomization', 'exposureStart', 'exposureEnd'].map((k) => [
        k,
        `${String(ref[k]!['form'])}.${String(ref[k]!['field'])}`,
        '',
      ]),
      ...ref.lastContactSkip.map((x) => [
        'lastContactSkip',
        `${String(x['form'])} ${JSON.stringify(x['where'])}`,
        x['why'],
      ]),
    ]);
    const v = SDTM['visits'] as { exact: Obj; patterns: Obj[] };
    expect(sheet('SDTM visits')).toEqual([
      ...Object.entries(v.exact).map(([k, n]) => [k, String(n)]),
      ...v.patterns.map((p) => [
        `${String(p['prefix'])}n${String(p['suffix'])}`,
        `${String(p['base'])} + n`,
      ]),
    ]);
    const lk = SDTM['lookups'] as Record<string, { map: Obj; codelist?: string }>;
    expect(sheet('SDTM lookups')).toEqual(
      Object.entries(lk).flatMap(([name, l]) =>
        Object.entries(l.map).map(([k, x]) => [
          name,
          k,
          x === null ? '' : str(x),
          l.codelist ?? '',
        ]),
      ),
    );
    const un = SDTM['unmapped'] as Obj[];
    expect(sheet('SDTM unmapped fields')).toEqual(un.map((u) => [u['form'], u['field'], u['why']]));
  });
  it('ADaM', () => {
    expect(sheet('ADaM operations')).toEqual(
      Object.entries(ADAM['ops'] as Obj).map(([k, v]) => [k, v]),
    );
    const c = ADAM['constants'] as Obj;
    expect(sheet('ADaM constants')).toEqual([
      ['DCUTDT', c['DCUTDT']],
      ['dates', ADAM['dates']],
    ]);
    const s = ADAM['schedule'] as Obj;
    expect(sheet('ADaM schedule')).toEqual([
      ['firstDays', (s['firstDays'] as number[]).join(', ')],
      ['thenEvery', String(s['thenEvery'])],
      ['window', String(s['window'])],
      ['unscheduled', String(s['unscheduled'])],
    ]);
    const lk = ADAM['lookups'] as Record<string, { map: Obj }>;
    expect(sheet('ADaM lookups')).toEqual(
      Object.entries(lk).flatMap(([name, l]) =>
        Object.entries(l.map).map(([k, x]) => [name, k, x === null ? '' : String(x), '']),
      ),
    );
  });
  it('the descriptions are in the About sheet', () => {
    const about = workbookSheets()[0]!.rows.map((r) => r[1]);
    for (const part of ['sdtm', 'adam'] as RefPart[])
      for (const t of refTables(part)) if (t.description) expect(about).toContain(t.description);
  });
});
