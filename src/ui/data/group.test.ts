import { describe, expect, it } from 'vitest';
import { GROUP_KEY, storedGroupIsCustom } from '../group/boot';
import {
  DEFAULT_GROUP,
  GROUP_STORAGE_KEY,
  GROUP_STORAGE_VERSION,
  isCustomGroup,
  readStoredGroup,
  useGroup,
} from './group';

const wrap = (group: unknown, version: unknown = GROUP_STORAGE_VERSION) =>
  JSON.stringify({ state: { group }, version });
const RAS = {
  v: 1,
  population: 'ITT',
  where: { field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] },
};

describe('readStoredGroup: only a valid group of the current version is read back', () => {
  it('reads a valid group', () => {
    expect(readStoredGroup(wrap(RAS))).toEqual(RAS);
    expect(readStoredGroup(wrap(DEFAULT_GROUP))).toEqual(DEFAULT_GROUP);
  });
  it('nothing stored', () => expect(readStoredGroup(null)).toBeNull());
  it('not JSON', () => {
    expect(readStoredGroup('{')).toBeNull();
    expect(readStoredGroup('null')).toBeNull();
    expect(readStoredGroup('[]')).toBeNull();
  });
  it('another storage version', () => {
    expect(readStoredGroup(wrap(RAS, 0))).toBeNull();
    expect(readStoredGroup(wrap(RAS, 2))).toBeNull();
    expect(readStoredGroup(wrap(RAS, '1'))).toBeNull();
    expect(readStoredGroup(JSON.stringify({ state: { group: RAS } }))).toBeNull();
  });
  it('an unknown key in the envelope, the state or the group', () => {
    expect(readStoredGroup(JSON.stringify({ state: { group: RAS }, version: 1, x: 1 }))).toBeNull();
    expect(readStoredGroup(JSON.stringify({ state: { group: RAS, x: 1 }, version: 1 }))).toBeNull();
    expect(readStoredGroup(wrap({ ...RAS, extra: true }))).toBeNull();
  });
  it('a group the engine rejects', () => {
    expect(readStoredGroup(wrap({ ...RAS, v: 2 }))).toBeNull();
    expect(readStoredGroup(wrap({ ...RAS, population: 'ALL' }))).toBeNull();
    expect(
      readStoredGroup(wrap({ ...RAS, where: { field: 'ADSL.NOPE', op: 'in', value: ['X'] } })),
    ).toBeNull();
    expect(readStoredGroup(wrap({ v: 1, population: 'ITT' }))).toBeNull();
  });
});

describe('setGroup', () => {
  it('accepts a valid group and refuses an invalid one without changing the state', () => {
    const s = useGroup.getState();
    expect(s.group).toEqual(DEFAULT_GROUP);
    expect(s.setGroup(RAS)).toBe(true);
    expect(useGroup.getState().group).toEqual(RAS);
    expect(useGroup.getState().setGroup({ v: 1, population: 'ITT', where: { bad: 1 } })).toBe(
      false,
    );
    expect(useGroup.getState().group).toEqual(RAS);
    useGroup.getState().resetGroup();
    expect(useGroup.getState().group).toEqual(DEFAULT_GROUP);
  });
});

describe('the stored group is a frozen copy', () => {
  it('changing the caller’s object afterwards does not change the store', () => {
    const mine = structuredClone(RAS);
    expect(useGroup.getState().setGroup(mine)).toBe(true);
    (mine.where.value as string[])[0] = 'MUTANT';
    (mine as { population: string }).population = 'SAF';
    expect(useGroup.getState().group).toEqual(RAS);
    expect(useGroup.getState().group).not.toBe(mine);
    expect(Object.isFrozen(useGroup.getState().group)).toBe(true);
    expect(Object.isFrozen((useGroup.getState().group.where as { value: string[] }).value)).toBe(
      true,
    );
    useGroup.getState().resetGroup();
  });
  it('a group read back from storage and the default group are frozen', () => {
    const g = readStoredGroup(wrap(RAS))!;
    expect(Object.isFrozen(g)).toBe(true);
    expect(Object.isFrozen(g.where)).toBe(true);
    expect(() => {
      (g as { population: string }).population = 'SAF';
    }).toThrow();
    expect(Object.isFrozen(DEFAULT_GROUP.where)).toBe(true);
  });
});

describe("the head script's test of a stored group agrees with the store (D59 ①)", () => {
  it('reads the same key and envelope version', () => {
    expect(GROUP_KEY).toBe(GROUP_STORAGE_KEY);
    expect(GROUP_STORAGE_VERSION).toBe(1);
  });
  const SAF = { v: 1, population: 'SAF', where: { and: [] } };
  const stored = [
    wrap(DEFAULT_GROUP),
    // the default written another way: key order
    JSON.stringify({
      version: 1,
      state: { group: { where: { and: [] }, population: 'ITT', v: 1 } },
    }),
    wrap(RAS),
    wrap(SAF),
    wrap({ v: 1, population: 'ITT', where: { and: [RAS.where] } }),
    wrap({ v: 1, population: 'ITT', where: { or: [] } }),
    wrap({ v: 1, population: 'ITT', where: { and: [{ and: [] }] } }),
  ];
  it('every group the store reads back: chosen for one when chosen for the other', () => {
    for (const raw of stored) {
      const g = readStoredGroup(raw);
      expect(g, raw).not.toBeNull();
      expect(storedGroupIsCustom(raw), raw).toBe(isCustomGroup(g!));
    }
    expect(storedGroupIsCustom(wrap(DEFAULT_GROUP))).toBe(false);
    expect(storedGroupIsCustom(wrap(RAS))).toBe(true);
  });
  it('nothing stored, not JSON, another version, no group: the default (no mark)', () => {
    for (const raw of [
      null,
      '',
      '{',
      'null',
      '[]',
      '1',
      wrap(RAS, 2),
      '{"state":null,"version":1}',
    ])
      expect(storedGroupIsCustom(raw), String(raw)).toBe(false);
  });
});
