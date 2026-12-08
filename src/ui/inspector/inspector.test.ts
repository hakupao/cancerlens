import { describe, expect, it } from 'vitest';
import { FIELDS } from '../../engine/fields.ts';
import { ADAM_SPEC } from '../../pipeline/adam/index.ts';
import { CDASH_META } from '../../pipeline/meta.ts';
import { SDTM_SPEC } from '../../pipeline/sdtm/index.ts';
import { ARM_BY_BOR, FOREST, kmRequest, SUBSEQUENT, TABLE1 } from '../pages/requests.ts';
import { usedFields } from '../views/fields.ts';
import { compose, stripGroup, useViews } from '../views/registry.ts';
import { checkText, isSlow, MAX_REQUEST_TEXT } from './check.ts';
import { lineage, type LineageNode, type LineageSpecs } from './lineage.ts';

const GROUP = { v: 1, population: 'ITT', where: { and: [] } } as const;
const OTHER = {
  v: 1,
  population: 'ITT',
  where: { field: 'ADSL.RASSTAT', op: 'in', value: ['MUTANT'] },
} as const;

describe('the group always comes from the site', () => {
  it('compose puts the current group in, in protocol key order', () => {
    const r = compose(ARM_BY_BOR, GROUP as never);
    expect(Object.keys(r).slice(0, 3)).toEqual(['v', 'type', 'group']);
    expect(r['group']).toBe(GROUP);
  });
  it('compose ignores a group in the body; stripGroup removes it', () => {
    const body = { ...ARM_BY_BOR, group: OTHER };
    expect(compose(body, GROUP as never)['group']).toBe(GROUP);
    expect(stripGroup(body)).toEqual({ body: ARM_BY_BOR, hadGroup: true });
  });
  it('an edit stored in the registry never keeps a group', () => {
    useViews.getState().register({
      id: 't',
      page: 'charts',
      kind: 'aggregate',
      title: 't',
      original: ARM_BY_BOR,
    });
    useViews.getState().edit('t', { ...ARM_BY_BOR, group: OTHER });
    expect('group' in useViews.getState().edits['t']!).toBe(false);
    useViews.getState().restore('t');
    expect(useViews.getState().edits['t']).toBeUndefined();
    useViews.getState().unregister('t');
  });
});

describe('Run: parse and validate before anything runs', () => {
  it('a valid edit passes; a pasted group is dropped and reported', () => {
    const r = checkText(JSON.stringify({ ...ARM_BY_BOR, group: OTHER }), GROUP as never);
    expect(r).toEqual({ ok: true, body: ARM_BY_BOR, hadGroup: true });
  });
  it('an unknown field: the engine code and path', () => {
    const bad = { ...ARM_BY_BOR, by: [{ field: 'ADSL.TRT01P' }, { field: 'ADSL.NOPE' }] };
    const r = checkText(JSON.stringify(bad), GROUP as never);
    expect(r.ok).toBe(false);
    if (r.ok || r.problem.kind !== 'engine') throw new Error();
    expect(r.problem.errors[0]).toMatchObject({ code: 'UNKNOWN_FIELD', path: 'by[1].field' });
  });
  it('not JSON, not an object, unknown type', () => {
    expect(checkText('{oops', GROUP as never)).toMatchObject({
      ok: false,
      problem: { kind: 'parse' },
    });
    expect(checkText('[1,2]', GROUP as never)).toMatchObject({
      ok: false,
      problem: { kind: 'notObject' },
    });
    const r = checkText('{"v":1,"type":"chart"}', GROUP as never);
    expect(
      r.ok || r.problem.kind === 'engine'
        ? (r as { problem: { errors: { code: string }[] } }).problem.errors[0]!.code
        : '',
    ).toBe('REQUEST_TYPE');
  });
  it('prototype key names are refused as unknown keys, wherever they are', () => {
    for (const [text, path] of [
      ['{"v":1,"__proto__":{"group":{}}}', '__proto__'],
      ['{"v":1,"by":[{"field":"ADSL.SEX","constructor":1}]}', 'by[0].constructor'],
      ['{"v":1,"metric":{"prototype":{}}}', 'metric.prototype'],
    ] as const) {
      const r = checkText(text, GROUP as never);
      expect(r).toMatchObject({ ok: false, problem: { kind: 'engine' } });
      if (!r.ok && r.problem.kind === 'engine')
        expect(r.problem.errors[0]).toMatchObject({ code: 'UNKNOWN_KEY', path });
    }
  });
  it('text over the limit is refused as too long, without parsing', () => {
    const r = checkText(`{"v":1,"x":"${'a'.repeat(MAX_REQUEST_TEXT)}"}`, GROUP as never);
    expect(r).toMatchObject({ ok: false, problem: { kind: 'tooLarge' } });
  });
  it('anything pasted answers within 50 ms: huge, deep, many nodes', () => {
    const cases = [
      'x'.repeat(MAX_REQUEST_TEXT * 50),
      `${'['.repeat(MAX_REQUEST_TEXT - 10)}`,
      JSON.stringify({ ...ARM_BY_BOR, x: '['.repeat(1000) }),
      `{"v":1,"type":"aggregate","source":"ADSL","by":[],"metric":{"count":"subjects"},"where":${'{"not":'.repeat(4000)}{}${'}'.repeat(4000)}}`,
      JSON.stringify({
        ...ARM_BY_BOR,
        by: [{ field: 'ADSL.AGE', bins: { breaks: Array.from({ length: 5000 }, (_, i) => i) } }],
      }),
    ];
    for (const text of cases) {
      const t0 = performance.now();
      const r = checkText(text, GROUP as never);
      expect(performance.now() - t0).toBeLessThan(50);
      expect(r.ok).toBe(false);
    }
  });
});

describe('the Performance tab marks a slow run', () => {
  it('over 200 ms in all stages together', () => {
    expect(isSlow({ validate: 1, compute: 150, convert: 20, draw: 20 })).toBe(false);
    expect(isSlow({ validate: 1, compute: 150, convert: 20, draw: 30 })).toBe(true);
    expect(isSlow({ validate: 0, compute: 201, convert: null, draw: null })).toBe(true);
  });
});

describe('the fields of a request', () => {
  it('dimensions, population and group conditions', () => {
    const r = compose(ARM_BY_BOR, OTHER as never);
    expect(usedFields(r)).toEqual([
      { field: 'ADSL.TRT01P', role: 'by' },
      { field: 'DERIVED.BOR', role: 'by' },
      { field: 'ADSL.ITTFL', role: 'population' },
      { field: 'ADSL.RASSTAT', role: 'group' },
    ]);
  });
  it('analysis parameters, steps and subgroups', () => {
    expect(usedFields(kmRequest('PFS')).map((u) => u.field)).toEqual([
      'ADSL.TRT01P',
      'ADTTE.PARAMCD',
      'ADTTE.AVAL',
      'ADTTE.CNSR',
    ]);
    expect(usedFields(SUBSEQUENT).filter((u) => u.role === 'steps')).toHaveLength(3);
    expect(usedFields(FOREST).filter((u) => u.role === 'subgroups')).toHaveLength(12);
    // the rows of a baseline table (Step 17a L14)
    expect(usedFields(TABLE1).filter((u) => u.role === 'rows')).toHaveLength(
      (TABLE1['rows'] as string[]).length,
    );
  });
  it('never throws on odd input', () => {
    expect(usedFields(null)).toEqual([]);
    expect(usedFields({ by: 'x', where: { and: 5 }, steps: 'no' })).toEqual([
      { field: 'x', role: 'by' },
    ]);
  });
});

describe('lineage, generated from the specifications', () => {
  const specs = {
    registry: FIELDS,
    adam: ADAM_SPEC,
    sdtm: SDTM_SPEC,
  } as unknown as LineageSpecs;
  const flat = (n: LineageNode): LineageNode[] => [n, ...n.children.flatMap(flat)];
  it('ADSL.TRT01P -> ADSL.ARM -> DM.ARM -> a CRF field', () => {
    const ids = flat(lineage('ADSL.TRT01P', specs)).map((n) => `${n.level}:${n.id}`);
    expect(ids[0]).toBe('adam:ADSL.TRT01P');
    expect(ids).toContain('adam:ADSL.ARM');
    expect(ids.some((i) => i.startsWith('sdtm:DM.ARM'))).toBe(true);
    expect(ids.some((i) => i.startsWith('cdash:'))).toBe(true);
  });
  it('a derived field: its definition, then the ADaM variables it reads', () => {
    const n = lineage('DERIVED.BOR', specs);
    expect(n.level).toBe('field');
    expect(n.children.map((c) => c.id)).toEqual(['ADRS.AVALC', 'ADRS.PARAMCD']);
  });
  it('the parameter of an analysis is described from the parameter table', () => {
    const n = lineage('ADTTE.PARAMCD', specs, 'PFS');
    expect(n.detail).toContain('Progression-Free Survival');
  });
  it('where the spec names no source, it says so; unknown fields are not invented', () => {
    const notes = flat(lineage('ADSL.STUDYID', specs)).filter((n) => n.level === 'note');
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.every((n) => ['noSource', 'unrecorded', 'repeat'].includes(n.id))).toBe(true);
    expect(lineage('ADSL.NOPE', specs)).toMatchObject({ level: 'note', id: 'unknownField' });
  });
  it('every registered field has a lineage that ends in a CRF field or an honest note', () => {
    for (const f of [...FIELDS.fields, ...FIELDS.derived]) {
      const leaves = flat(lineage(f.id, specs)).filter((n) => n.children.length === 0);
      for (const l of leaves)
        expect(['cdash', 'note'], `${f.id}: ${l.level} ${l.id}`).toContain(l.level);
    }
  });
});

describe('lineage from any layer', () => {
  const specs = {
    registry: FIELDS,
    adam: ADAM_SPEC,
    sdtm: SDTM_SPEC,
    cdash: CDASH_META,
  } as unknown as LineageSpecs;
  const flat = (n: LineageNode): LineageNode[] => [n, ...n.children.flatMap(flat)];
  it('an unregistered ADaM variable starts at its rule', () => {
    const n = lineage('ADAE.TRTA', specs);
    expect(n).toMatchObject({ level: 'adam', id: 'ADAE.TRTA' });
    expect(flat(n).some((x) => x.level === 'cdash')).toBe(true);
  });
  it('an SDTM variable starts at its mapping rule and ends at a CRF field', () => {
    const n = lineage('DM.ARM', specs);
    expect(n).toMatchObject({ level: 'sdtm', id: 'DM.ARM' });
    expect(flat(n).some((x) => x.level === 'cdash' && x.id === 'F08.ARMCD')).toBe(true);
  });
  it('SV, made from the visits of every form: its CRF fields, not "unrecorded" (T-13)', () => {
    const visit = flat(lineage('SV.VISIT', specs));
    const forms = visit.filter((x) => x.level === 'cdash').map((x) => x.id);
    expect(forms.length).toBeGreaterThan(5);
    expect(forms.every((id) => id.endsWith('.VISIT'))).toBe(true);
    expect(forms).toContain('F12.VISIT');
    expect(visit.some((x) => x.level === 'note')).toBe(false);
    const date = flat(lineage('SV.SVSTDTC', specs)).filter((x) => x.level === 'cdash');
    expect(date.map((x) => x.id)).toContain('F12.VISDAT');
  });
  it('a CDASH field is the start of the chain: the field and its label, nothing upstream', () => {
    expect(lineage('F08.ARMCD', specs)).toEqual({
      level: 'cdash',
      id: 'F08.ARMCD',
      label: 'Assigned arm',
      detail: null,
      op: null,
      rule: null,
      children: [],
    });
    expect(lineage('F08.NOPE', specs)).toMatchObject({ level: 'note', id: 'unknownField' });
    expect(lineage('F99.ARMCD', specs)).toMatchObject({ level: 'note', id: 'unknownField' });
  });
  it('without CDASH metadata a CRF field is still not invented', () => {
    const rest = { ...specs, cdash: undefined };
    expect(lineage('F08.ARMCD', rest as LineageSpecs)).toMatchObject({ level: 'note' });
  });
});

describe('lineage on a hand-made specification', () => {
  it('an SDTM variable with no mapping rule says so instead of ending silently', () => {
    const specs: LineageSpecs = {
      registry: { fields: [{ id: 'ADSL.X', dataset: 'ADSL', variable: 'X' }], derived: [] },
      adam: {
        rules: [
          { dataset: 'ADSL', variable: 'X', op: 'copy', source: [{ domain: 'DM', variable: 'Y' }] },
        ],
        datasets: [],
      },
      sdtm: { rules: [], domains: [] },
    };
    const n = lineage('ADSL.X', specs);
    expect(n).toMatchObject({ level: 'adam', id: 'ADSL.X' });
    expect(n.children[0]).toMatchObject({ level: 'sdtm', id: 'DM.Y' });
    expect(n.children[0]!.children).toEqual([
      expect.objectContaining({ level: 'note', id: 'unrecorded' }),
    ]);
  });
});
