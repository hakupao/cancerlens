import { describe, expect, it } from 'vitest';
import { groupProblems, type Expected } from './consistency-groups.ts';

const e = (n: number, byPopulation: Record<string, number>): Expected => ({
  n,
  arms: [0, 0],
  safArms: [0, 0],
  byPopulation,
});
const JAPAN = { SCREENED: 83, ITT: 63, SAF: 61, RSEVAL: 63 };
const ROWS = [
  { name: 'ITT, Japan', population: 'ITT', e: e(63, JAPAN) },
  { name: 'SAF, Japan', population: 'SAF', e: e(61, JAPAN) },
  { name: 'RSEVAL, Japan', population: 'RSEVAL', e: e(63, JAPAN) },
  { name: 'SCREENED, Japan', population: 'SCREENED', e: e(83, JAPAN) },
  {
    name: 'small: ITT, age',
    population: 'ITT',
    e: e(10, { SCREENED: 11, ITT: 10, SAF: 10, RSEVAL: 10 }),
  },
  {
    name: 'empty: ITT, age',
    population: 'ITT',
    e: e(0, { SCREENED: 0, ITT: 0, SAF: 0, RSEVAL: 0 }),
  },
];

describe('groupProblems', () => {
  it('accepts groups whose populations differ, a small one and an empty one; notes ITT = RSEVAL', () => {
    const r = groupProblems(ROWS);
    expect(r.problems).toEqual([]);
    expect(r.notes).toHaveLength(4);
  });
  it('fails when a population group cannot tell ITT from SAF', () => {
    const same = { ...JAPAN, SAF: 63 };
    const r = groupProblems(
      ROWS.map((x) => (x.name === 'SAF, Japan' ? { ...x, e: e(63, same) } : x)),
    );
    expect(r.problems).toEqual([
      'SAF, Japan: ITT and SAF both count 63: a swap between them would not show',
    ]);
  });
  it('reads the population a group runs in, not its name (a "SAF" group that runs in ITT)', () => {
    const r = groupProblems(
      ROWS.map((x) => (x.name === 'SAF, Japan' ? { ...x, population: 'ITT', e: e(63, JAPAN) } : x)),
    );
    expect(r.problems).toEqual(['no group in population SAF']);
  });
  it('fails without groups, without a population, or with a non-empty "empty" group', () => {
    expect(groupProblems([]).problems[0]).toBe('no groups');
    expect(groupProblems(ROWS.filter((x) => !x.name.startsWith('SAF'))).problems).toEqual([
      'no group in population SAF',
    ]);
    expect(
      groupProblems(
        ROWS.map((x) =>
          x.name.startsWith('empty') ? { ...x, e: e(2, { ...x.e.byPopulation, ITT: 2 }) } : x,
        ),
      ).problems,
    ).toEqual(['empty: ITT, age: N = 2, not 0']);
  });
});
