import { describe, expect, it } from 'vitest';
import type { ColumnMeta, TableMeta } from './columns.ts';
import {
  MAX_WIDTH,
  MIN_WIDTH,
  NONE,
  csvColumns,
  defaultOrder,
  joinedColumns,
  shownColumns,
  withAllShown,
  withHidden,
  withJoined,
  withMove,
  withWidth,
  type StoredColumns,
} from './columnState.ts';

/** The column rules called directly, as any caller would: no page, no grid. */
const col = (name: string) => ({ name }) as ColumnMeta;
const form = {
  table: 'F01',
  subjectKey: ['SITEID', 'SUBJID'],
  columns: ['SITEID', 'SUBJID', 'A', 'B', 'C'].map(col),
  joinable: [],
} as unknown as TableMeta;
const s0: StoredColumns = { ...NONE };

describe('column state', () => {
  it('the pinned key comes first and cannot be hidden, by any caller', () => {
    expect(shownColumns(form, s0)).toEqual(['SITEID', 'SUBJID', 'A', 'B', 'C']);
    for (const k of ['SITEID', 'SUBJID']) {
      const s = withHidden(form, s0, k, true);
      expect(s).toBe(s0);
      expect(shownColumns(form, s)).toContain(k);
    }
    // a stored state that lists the key as hidden (written by someone else) still shows it
    expect(shownColumns(form, { ...s0, hidden: ['SUBJID', 'B'] })).toEqual([
      'SITEID',
      'SUBJID',
      'A',
      'C',
    ]);
  });

  it('hide and show other columns; unknown names change nothing', () => {
    const s = withHidden(form, s0, 'B', true);
    expect(shownColumns(form, s)).toEqual(['SITEID', 'SUBJID', 'A', 'C']);
    expect(shownColumns(form, withHidden(form, s, 'B', false))).toEqual(shownColumns(form, s0));
    expect(withHidden(form, s0, 'NOPE', true)).toBe(s0);
  });

  it('the key never moves, and nothing moves in front of it', () => {
    expect(withMove(form, s0, 'SUBJID', 3)).toBe(s0);
    expect(withMove(form, s0, 'A', 1)).toBe(s0);
    expect(withMove(form, s0, 'A', 0)).toBe(s0);
    expect(shownColumns(form, withMove(form, s0, 'C', 2))).toEqual([
      'SITEID',
      'SUBJID',
      'C',
      'A',
      'B',
    ]);
    // a hidden column keeps its place in the stored order and comes back there
    const hidden = withHidden(form, s0, 'B', true);
    const moved = withMove(form, hidden, 'C', 2);
    expect(shownColumns(form, withHidden(form, moved, 'B', false))).toEqual([
      'SITEID',
      'SUBJID',
      'C',
      'A',
      'B',
    ]);
  });

  it('widths stay within the limits', () => {
    expect(withWidth(s0, 'A', 5).widths['A']).toBe(MIN_WIDTH);
    expect(withWidth(s0, 'A', 5000).widths['A']).toBe(MAX_WIDTH);
    expect(withWidth(s0, 'A', 120.4).widths['A']).toBe(120);
  });
});

describe('joined ADSL columns', () => {
  const joinable = (name: string) => ({ name, joined: name.slice(5) }) as ColumnMeta;
  const adae = {
    table: 'ADAE',
    subjectKey: ['USUBJID'],
    columns: ['USUBJID', 'A', 'B', 'C'].map(col),
    joinable: ['ADSL.SEX', 'ADSL.AGE', 'ADSL.PRIMSITE'].map(joinable),
  } as unknown as TableMeta;

  it('a state stored before joined columns existed has none, and keeps its order and widths', () => {
    const old = { order: ['USUBJID', 'C', 'A', 'B'], hidden: ['B'], widths: { A: 200 } };
    expect(joinedColumns(adae, old)).toEqual([]);
    expect(shownColumns(adae, old)).toEqual(['USUBJID', 'C', 'A']);
    const s = withJoined(adae, old, 'ADSL.SEX', true);
    expect(shownColumns(adae, s)).toEqual(['USUBJID', 'C', 'A', 'ADSL.SEX']);
    expect(s.widths).toEqual({ A: 200 });
    // the hidden column keeps its place
    expect(shownColumns(adae, withHidden(adae, s, 'B', false))).toEqual([
      'USUBJID',
      'C',
      'A',
      'ADSL.SEX',
      'B',
    ]);
  });

  it('none by default; a shown one goes after every shown column, every time', () => {
    expect(shownColumns(adae, s0)).toEqual(['USUBJID', 'A', 'B', 'C']);
    let s = withJoined(adae, s0, 'ADSL.AGE', true);
    s = withJoined(adae, s, 'ADSL.SEX', true);
    expect(shownColumns(adae, s)).toEqual(['USUBJID', 'A', 'B', 'C', 'ADSL.AGE', 'ADSL.SEX']);
    // after a hidden last column too: last among the shown ones
    const h = withJoined(adae, withHidden(adae, s0, 'C', true), 'ADSL.SEX', true);
    expect(shownColumns(adae, h)).toEqual(['USUBJID', 'A', 'B', 'ADSL.SEX']);
    // moved like any column
    s = withMove(adae, s, 'ADSL.SEX', 1);
    expect(shownColumns(adae, s)).toEqual(['USUBJID', 'ADSL.SEX', 'A', 'B', 'C', 'ADSL.AGE']);
    s = withWidth(s, 'ADSL.SEX', 300);
    // removed: no place and no width are kept; shown again, it is last again
    const off = withJoined(adae, s, 'ADSL.SEX', false);
    expect(shownColumns(adae, off)).toEqual(['USUBJID', 'A', 'B', 'C', 'ADSL.AGE']);
    expect(off.widths['ADSL.SEX']).toBeUndefined();
    expect(off.order).not.toContain('ADSL.SEX');
    expect(shownColumns(adae, withJoined(adae, off, 'ADSL.SEX', true))).toEqual([
      'USUBJID',
      'A',
      'B',
      'C',
      'ADSL.AGE',
      'ADSL.SEX',
    ]);
  });

  it('hiding a joined column removes it; "show all" does not show one; unknown names do nothing', () => {
    const s = withJoined(adae, s0, 'ADSL.SEX', true);
    const hidden = withHidden(adae, s, 'ADSL.SEX', true);
    expect(joinedColumns(adae, hidden)).toEqual([]);
    expect(hidden.hidden).toEqual([]);
    const all = withAllShown(withHidden(adae, s0, 'B', true));
    expect(shownColumns(adae, all)).toEqual(['USUBJID', 'A', 'B', 'C']);
    expect(shownColumns(adae, withAllShown(s))).toEqual(shownColumns(adae, s));
    expect(withJoined(adae, s0, 'ADSL.USUBJID', true)).toBe(s0);
    expect(withJoined(adae, s0, 'A', true)).toBe(s0);
    expect(withJoined(adae, s, 'ADSL.SEX', true)).toBe(s);
    expect(withJoined(adae, s0, 'ADSL.SEX', false)).toBe(s0);
    // a stored name the table cannot join is not shown
    expect(shownColumns(adae, { ...s0, joined: ['ADSL.NOPE', 'ADSL.AGE'] })).toEqual([
      'USUBJID',
      'A',
      'B',
      'C',
      'ADSL.AGE',
    ]);
    // a table without joinable columns shows none, whatever is stored
    expect(shownColumns(form, { ...s0, joined: ['ADSL.SEX'] })).toEqual(shownColumns(form, s0));
  });
});

describe('ADRS shows its results after the parameter; the CSV keeps the dataset order (D58 ⑤)', () => {
  const adrs = {
    layer: 'adam',
    table: 'ADRS',
    subjectKey: ['USUBJID'],
    columns: [
      'USUBJID',
      'STUDYID',
      'PARAMCD',
      'PARAM',
      'PARAMN',
      'AVISITN',
      'AVALC',
      'AVAL',
      'ADT',
    ].map(col),
    joinable: [{ name: 'ADSL.SEX', joined: 'SEX' } as ColumnMeta],
  } as unknown as TableMeta;
  const spec = adrs.columns.map((c) => c.name);
  const shown = [
    'USUBJID',
    'STUDYID',
    'PARAMCD',
    'PARAM',
    'AVALC',
    'AVAL',
    'PARAMN',
    'AVISITN',
    'ADT',
  ];

  it('the default display order', () => {
    expect(defaultOrder(adrs)).toEqual(shown);
    expect(shownColumns(adrs, s0)).toEqual(shown);
    // other tables keep the dataset order
    expect(defaultOrder({ ...adrs, table: 'ADTR' } as TableMeta)).toEqual(spec);
    expect(defaultOrder({ ...adrs, layer: 'sdtm' } as TableMeta)).toEqual(spec);
  });
  it('the CSV: the dataset order, hidden and joined columns as shown, until a column is moved', () => {
    expect(csvColumns(adrs, s0)).toEqual(spec);
    const h = withHidden(adrs, s0, 'PARAMN', true);
    expect(csvColumns(adrs, h)).toEqual(spec.filter((n) => n !== 'PARAMN'));
    // a joined column: still the default order (shown last, written last)
    const j = withJoined(adrs, s0, 'ADSL.SEX', true);
    expect(j.order).toBeNull();
    expect(shownColumns(adrs, j)).toEqual([...shown, 'ADSL.SEX']);
    expect(csvColumns(adrs, j)).toEqual([...spec, 'ADSL.SEX']);
    // a moved column: the CSV follows the screen
    const m = withMove(adrs, s0, 'ADT', 1);
    expect(csvColumns(adrs, m)).toEqual(shownColumns(adrs, m));
    expect(shownColumns(adrs, m).slice(0, 6)).toEqual([
      'USUBJID',
      'ADT',
      'STUDYID',
      'PARAMCD',
      'PARAM',
      'AVALC',
    ]);
  });
});
