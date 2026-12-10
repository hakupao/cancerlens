import { describe, expect, it } from 'vitest';
import { pageOf, sectionOf, STUDY_CODE } from '../shell/pages.ts';
import { GROUP_STORAGE_KEY } from './group.ts';
import {
  engineGroup,
  readRwdGroup,
  RWD_ALL,
  RWD_GROUP_STORAGE_KEY,
  storedRwdGroup,
} from './rwd-group.ts';
import { compareRwdHashes } from './rwd-start.ts';

/** The cohort's part of the data layer (Steps 44a, 44c): its own group key, read strictly; its
 * fingerprints compared like the trial's; the section of a path. */
describe('the cohort group (cl-rwd-group)', () => {
  const stored = (group: unknown, version = 1) => JSON.stringify({ state: { group }, version });
  it('has a key of its own, never the trial group key', () => {
    expect(RWD_GROUP_STORAGE_KEY).toBe('cl-rwd-group');
    expect(RWD_GROUP_STORAGE_KEY).not.toBe(GROUP_STORAGE_KEY);
  });
  it('reads every patient, and a group of conditions on the cohort fields (Step 44c)', () => {
    expect(readRwdGroup(stored({ v: 1, where: { and: [] } }))).toBe(RWD_ALL);
    const rcc = { v: 1, where: { and: [{ field: 'ADSL.CANCTYPE', op: 'in', value: ['RCC'] }] } };
    expect(readRwdGroup(stored(rcc))).toEqual(rcc);
    expect(
      readRwdGroup(stored({ v: 1, where: { field: 'ADSL.AGE', op: 'gt', value: 70 } })),
    ).toEqual({ v: 1, where: { field: 'ADSL.AGE', op: 'gt', value: 70 } });
  });
  it('ignores anything else: nothing stored, not JSON, a trial group, another version, a field or value the cohort does not have', () => {
    for (const raw of [
      null,
      '{',
      stored({ v: 1, population: 'ITT', where: { and: [] } }),
      stored({ v: 1, population: 'ALL', where: { and: [] } }),
      stored({ v: 1, where: { and: [] } }, 2),
      stored({ v: 1, where: { field: 'ADSL.ITTFL', op: 'is', value: 'Y' } }),
      stored({ v: 1, where: { field: 'ADSL.CANCTYPE', op: 'in', value: ['COLON'] } }),
      stored({ v: 1, where: { field: 'ADSL.NLOT', op: 'gt', value: 1 } }),
      stored({ v: 1, where: { and: [{ field: 'ADSL.CANCTYPE', op: 'in', value: [] }] } }),
      stored({ v: 1, where: { and: [] }, extra: 1 }),
      JSON.stringify({ state: { group: { v: 1, where: { and: [] } } }, version: 1, x: 1 }),
    ])
      expect(readRwdGroup(raw), String(raw)).toBeNull();
  });
  it('the stored form reads back as the same group', () => {
    const g = { v: 1 as const, where: { field: 'ADSL.SEX', op: 'in' as const, value: ['F'] } };
    expect(readRwdGroup(storedRwdGroup(g))).toEqual(g);
    expect(engineGroup(g)).toEqual({ ...g, population: 'ALL' });
  });
});

describe('the cohort fingerprints', () => {
  const H = (c: string) => c.repeat(64);
  const same = { src: H('1'), cdm: H('2'), anl: H('3') };
  it('match only the committed value, layer by layer', () => {
    expect(compareRwdHashes(same, same).map((c) => c.match)).toEqual([true, true, true]);
    expect(compareRwdHashes(same, { ...same, cdm: H('9') }).map((c) => c.match)).toEqual([
      true,
      false,
      true,
    ]);
    expect(compareRwdHashes(same, {}).every((c) => !c.match)).toBe(true);
  });
});

describe('sections', () => {
  it('the cohort pages are under /rwd; every other page is the trial', () => {
    expect(sectionOf('/rwd')).toBe('rwd');
    expect(sectionOf('/rwd/')).toBe('rwd');
    expect(sectionOf('/rwd/explore/')).toBe('rwd');
    for (const p of ['/', '/data/', '/explore', '/rwdx', '/pipeline/'])
      expect(sectionOf(p)).toBe('trial');
    expect(pageOf('/rwd/')).toBe('rwd');
    expect(pageOf('/rwd/explore/')).toBe('rwdExplore');
    expect(pageOf('/rwd/endpoints/')).toBe('rwdEndpoints');
    expect(pageOf('/')).toBe('home');
    expect(STUDY_CODE).toEqual({ trial: 'ORVANTA-301', rwd: 'OSKELAN-RW' });
  });
});
