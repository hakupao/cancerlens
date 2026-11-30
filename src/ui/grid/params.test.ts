import { describe, expect, it } from 'vitest';
import { DEFAULT_STATE, readState, resolveVar, writeState, type Known } from './params.ts';

const known: Known = {
  tables: [
    { layer: 'cdash', table: 'F01', columns: ['SITEID', 'SUBJID'] },
    { layer: 'cdash', table: 'F08', columns: ['SITEID', 'SUBJID', 'ARMCD'] },
    { layer: 'sdtm', table: 'DM', columns: ['USUBJID', 'ARM'] },
    { layer: 'sdtm', table: 'DS', columns: ['USUBJID'] },
    { layer: 'adam', table: 'ADSL', columns: ['USUBJID', 'TRT01P'] },
    { layer: 'adam', table: 'ADRS', columns: ['USUBJID', 'AVALC'] },
  ],
  subjects: new Set(['S-101-0001']),
  derived: [
    { id: 'DERIVED.BOR', from: { dataset: 'ADRS', variable: 'AVALC' } },
    { id: 'DERIVED.GONE', from: { dataset: 'ADXX', variable: 'Y' } },
  ],
};
const read = (q: string) => {
  const p = new URLSearchParams(q);
  return readState((k) => p.get(k), known);
};

describe('page state in the address', () => {
  it('defaults', () => {
    expect(read('').state).toEqual(DEFAULT_STATE);
    expect(DEFAULT_STATE).toEqual({
      layer: 'adam',
      table: 'ADSL',
      subject: null,
      scope: 'group',
      view: 'table',
    });
  });
  it('a valid state round-trips', () => {
    const s = {
      layer: 'sdtm',
      table: 'DS',
      subject: 'S-101-0001',
      scope: 'all',
      view: 'table',
    } as const;
    expect(read(writeState(s)).state).toEqual(s);
    const tl = { ...DEFAULT_STATE, subject: 'S-101-0001', view: 'timeline' } as const;
    expect(read(writeState(tl)).state).toEqual(tl);
  });
  it('unknown values fall back, one by one', () => {
    expect(read('layer=xyz&table=DM').state).toEqual(DEFAULT_STATE);
    expect(read('layer=sdtm&table=ADSL').state).toMatchObject({ layer: 'sdtm', table: 'DM' });
    expect(read('layer=cdash&table=f08').state).toMatchObject({ layer: 'cdash', table: 'F01' });
    expect(read('subject=S-999-0001').state.subject).toBeNull();
    expect(read('scope=ALL').state.scope).toBe('group');
    expect(read('scope=all').state.scope).toBe('all');
  });
  it('garbage never throws', () => {
    for (const q of [
      'layer=__proto__&table=constructor',
      'table=toString&subject=hasOwnProperty',
      `layer=${'a'.repeat(10000)}`,
      'var=__proto__.x',
      'var=..',
      'var=ADSL.',
      'var=%00',
      'layer&table&scope&subject&var',
      'var=DERIVED.GONE',
    ]) {
      const r = read(q);
      expect(r.state.layer).toMatch(/^(cdash|sdtm|adam)$/);
      expect(known.tables.some((t) => t.table === r.state.table)).toBe(true);
    }
    expect(readState(() => null, known).state).toEqual(DEFAULT_STATE);
    expect(readState(() => 42 as unknown as string, known).state).toEqual(DEFAULT_STATE);
  });
});

describe('view', () => {
  it('timeline only on ADaM ADSL; any other value, or anywhere else, is the table', () => {
    expect(read('view=timeline').state.view).toBe('timeline');
    expect(read('layer=adam&table=ADSL&view=timeline').state.view).toBe('timeline');
    for (const q of [
      'view=Timeline',
      'view=table',
      'view=',
      'view',
      `view=${'timeline'.repeat(30)}`,
      'layer=adam&table=ADRS&view=timeline',
      'layer=sdtm&table=DM&view=timeline',
      'layer=cdash&view=timeline',
      // an unknown table falls back to the layer's first one, which is not ADSL in SDTM
      'layer=sdtm&table=ADSL&view=timeline',
    ])
      expect(read(q).state.view, q).toBe('table');
  });
  it('writeState writes view only for the timeline, and only where it exists', () => {
    expect(new URLSearchParams(writeState(DEFAULT_STATE)).has('view')).toBe(false);
    expect(
      new URLSearchParams(writeState({ ...DEFAULT_STATE, view: 'timeline' })).get('view'),
    ).toBe('timeline');
    const elsewhere = { ...DEFAULT_STATE, table: 'ADRS', view: 'timeline' } as const;
    expect(new URLSearchParams(writeState(elsewhere)).has('view')).toBe(false);
  });
  it('a variable opens the table view, after it has moved to its table', () => {
    expect(read('view=timeline&var=ADSL.TRT01P').state).toMatchObject({
      table: 'ADSL',
      view: 'table',
    });
    expect(read('view=timeline&var=ADRS.AVALC').state).toMatchObject({
      table: 'ADRS',
      view: 'table',
    });
    expect(read('view=timeline&var=NOPE.X').state.view).toBe('table');
  });
});

describe('var', () => {
  it('opens the layer and table of the variable, in each layer', () => {
    expect(read('var=ADSL.TRT01P')).toMatchObject({
      state: { layer: 'adam', table: 'ADSL' },
      target: { column: 'TRT01P', via: null },
    });
    expect(read('layer=cdash&var=DM.ARM').state).toMatchObject({ layer: 'sdtm', table: 'DM' });
    expect(read('var=F08.ARMCD').target).toMatchObject({
      layer: 'cdash',
      table: 'F08',
      column: 'ARMCD',
    });
  });
  it('a column that several tables have opens the table the id names', () => {
    expect(read('var=ADSL.USUBJID').state).toMatchObject({ layer: 'adam', table: 'ADSL' });
    expect(read('var=DS.USUBJID').state).toMatchObject({ layer: 'sdtm', table: 'DS' });
    expect(read('var=F08.SUBJID').state).toMatchObject({ layer: 'cdash', table: 'F08' });
  });
  it('a derived field opens its source variable', () => {
    expect(resolveVar('DERIVED.BOR', known)).toEqual({
      id: 'DERIVED.BOR',
      layer: 'adam',
      table: 'ADRS',
      column: 'AVALC',
      via: 'DERIVED.BOR',
    });
  });
  it('a long unknown id is quoted by its first 40 characters, never empty', () => {
    const long = 'X'.repeat(300);
    expect(read(`var=${long}`)).toMatchObject({
      state: DEFAULT_STATE,
      target: null,
      badVar: `${'X'.repeat(40)}…`,
    });
    expect(read(`var=${'A'.repeat(41)}`).badVar).toBe(`${'A'.repeat(40)}…`);
    expect(read(`var=${'A'.repeat(40)}`).badVar).toBe('A'.repeat(40));
    expect(read('var=').badVar).toBe('');
  });
  it('an unknown id leaves the default view and is reported', () => {
    for (const v of ['ADSL.NOPE', 'NOPE.X', 'DERIVED.GONE', 'adsl.trt01p', 'garbage'])
      expect(read(`var=${v}`)).toMatchObject({ state: DEFAULT_STATE, target: null, badVar: v });
  });
});
