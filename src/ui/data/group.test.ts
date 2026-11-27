import { describe, expect, it } from 'vitest';
import { DEFAULT_GROUP, GROUP_STORAGE_VERSION, readStoredGroup, useGroup } from './group';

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
