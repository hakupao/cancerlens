import { describe, expect, it } from 'vitest';
import type { ColumnMeta, TableMeta } from './columns.ts';
import {
  MAX_WIDTH,
  MIN_WIDTH,
  NONE,
  shownColumns,
  withHidden,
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
} as TableMeta;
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
