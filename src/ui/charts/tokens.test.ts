import { describe, expect, it } from 'vitest';
import { categoryStyle, fixedToken, hasFixedColours, inkOn, OUTLINED } from './tokens';

describe('ordered categories take a ramp of one hue (D71 B-1)', () => {
  it('stage, performance status and adverse event grade: low to high along their ramp', () => {
    expect(['I', 'II', 'III', 'IV'].map((k) => fixedToken('ADSL.STAGEDX', k))).toEqual([
      'ord-1',
      'ord-2',
      'ord-3',
      'ord-4',
    ]);
    for (const f of ['ADSL.ECOGBL', 'ADSL.STRAT3R', 'ADTTE.STRAT3R', 'F08.STRATECO']) {
      expect(fixedToken(f, 0)).toBe('ord-1');
      expect(fixedToken(f, '1')).toBe('ord-2');
    }
    for (const f of ['ADAE.ATOXGRN', 'DERIVED.AEWORST']) {
      expect(hasFixedColours(f)).toBe(true);
      expect([1, 2, 3, 4, 5].map((k) => categoryStyle(f, k, k - 1))).toEqual(
        [1, 2, 3, 4, 5].map((k) => ({ token: `grd-${k}`, pattern: 0 })),
      );
    }
  });
  it('a missing value stays the neutral missing colour; categories without fixed colours keep the ramp', () => {
    expect(categoryStyle('ADAE.ATOXGRN', null, 5)).toEqual({ token: 'data-na', pattern: 0 });
    expect(categoryStyle('ADSL.STAGEDX', undefined, 4)).toEqual({ token: 'data-na', pattern: 0 });
    expect(categoryStyle('ADSL.SEX', 'F', 0)).toEqual({ token: 'data-1', pattern: 0 });
    expect(categoryStyle('ADSL.SEX', 'M', 1)).toEqual({ token: 'data-2', pattern: 0 });
    // an ordinal without fixed colours (age groups) keeps the neutral ramp too
    expect(categoryStyle('ADSL.AGEGR1', '>=65', 1)).toEqual({ token: 'data-2', pattern: 0 });
  });
  it('the lightest blue-grey step is outlined; every step has an ink for labels', () => {
    expect(OUTLINED.has('ord-1')).toBe(true);
    expect(inkOn('ord-1', 'light')).toBe('on-fill-dark');
    expect(inkOn('grd-5', 'light')).toBe('on-fill-light');
    expect(inkOn('grd-5', 'dark')).toBe('on-fill-dark');
  });
});
