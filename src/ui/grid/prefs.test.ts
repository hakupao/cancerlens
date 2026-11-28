import { describe, expect, it } from 'vitest';
import { prefsOf, useGridPrefs } from './prefs.ts';

describe('table preferences', () => {
  it('headers show labels by default; no sort, no grouping', () => {
    const s = useGridPrefs.getInitialState();
    expect(s.headers).toBe('label');
    expect(prefsOf(s.tables, 'adam:ADSL')).toEqual({ sort: null, groupBy: null, expanded: [] });
  });
});
