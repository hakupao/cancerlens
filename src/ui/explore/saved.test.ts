import { describe, expect, it } from 'vitest';
import type { Group } from '../../engine/query/index.ts';
import {
  createSaved,
  loadSaved,
  nameProblem,
  parseSaved,
  removeSaved,
  renameSaved,
  SAVED_MAX,
  sameAs,
  serialize,
  updateSaved,
  type Saved,
  type Store,
} from './saved.ts';

const g = (where: unknown, population = 'ITT') => ({ v: 1, population, where }) as Group;
const SEX = g({ field: 'ADSL.SEX', op: 'in', value: ['F'] });
const RAS = g({ field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] });
const LEFT = g({ field: 'ADSL.PRIMSIDE', op: 'in', value: ['LEFT'] });
const item = (
  id: string,
  name: string,
  group: Group = g({ field: 'ADSL.AGE', op: 'gt', value: Number(id.slice(1)) || 1 }),
): Saved => ({ id, name, group });

/** An in-memory store; `fail` makes the next calls throw. */
function memory(initial: string | null = null) {
  const s = {
    value: initial,
    fail: null as null | 'get' | 'quota' | 'set',
    writes: 0,
  };
  const quota = () => {
    const e = new Error('full');
    e.name = 'QuotaExceededError';
    return e;
  };
  const store: Store = {
    get: () => {
      if (s.fail === 'get') throw new Error('SecurityError');
      return s.value;
    },
    set: (v) => {
      if (s.fail === 'quota') throw quota();
      if (s.fail === 'set') throw new Error('blocked');
      s.writes++;
      s.value = v;
    },
    remove: () => {
      if (s.fail === 'set') throw new Error('blocked');
      s.value = null;
    },
  };
  return { s, store };
}

describe('reading', () => {
  it('nothing stored: an empty list, no problem', () => {
    expect(parseSaved(null)).toEqual({ list: [], problem: null });
  });

  it('a whole value that is not JSON, of another version or shape is discarded and removed', () => {
    for (const raw of [
      '{',
      'null',
      '[]',
      '"x"',
      JSON.stringify({ version: 2, groups: [] }),
      JSON.stringify({ version: 1 }),
      JSON.stringify({ version: 1, groups: {} }),
      JSON.stringify({ version: 1, groups: [], extra: 1 }),
    ]) {
      expect(parseSaved(raw), raw).toEqual({ list: [], problem: { kind: 'discarded' } });
      const { s, store } = memory(raw);
      expect(loadSaved(store).problem).toEqual({ kind: 'discarded' });
      expect(s.value).toBeNull();
    }
  });

  it('a bad entry is dropped, the others kept, and the cleaned list written back', () => {
    const good = [item('a1', 'Women', SEX), item('a2', 'RAS', RAS)];
    const raw = JSON.stringify({
      version: 1,
      groups: [
        good[0],
        { id: 'b1', name: 'Gone field', group: g({ field: 'ADSL.NOPE', op: 'in', value: ['x'] }) },
        { id: 'b2', name: '', group: SEX },
        { id: 'b3', name: ' padded ', group: SEX },
        { id: 'a1', name: 'Same id', group: LEFT },
        { id: 'b4', name: 'women', group: LEFT },
        { id: 'b5', name: 'Extra', group: LEFT, note: 1 },
        { id: 7, name: 'Number id', group: LEFT },
        'junk',
        good[1],
      ],
    });
    expect(parseSaved(raw)).toEqual({ list: good, problem: { kind: 'dropped', count: 8 } });
    const { s, store } = memory(raw);
    expect(loadSaved(store).list).toEqual(good);
    expect(JSON.parse(s.value!)).toEqual({ version: 1, groups: good });
  });

  it('more than 50 entries: the first 50 are kept', () => {
    const many = Array.from({ length: 53 }, (_, i) => item(`i${i + 1}`, `G${i + 1}`));
    const r = parseSaved(serialize(many));
    expect(r.list).toHaveLength(SAVED_MAX);
    expect(r.problem).toEqual({ kind: 'dropped', count: 3 });
  });

  it('storage that cannot be read is reported, not thrown', () => {
    const { s, store } = memory(serialize([item('a1', 'A')]));
    s.fail = 'get';
    expect(loadSaved(store)).toEqual({ list: [], problem: null, failure: 'unavailable' });
  });

  it('a cleaned list that cannot be written back is still returned', () => {
    const raw = JSON.stringify({ version: 1, groups: [item('a1', 'A'), 'junk'] });
    const { s, store } = memory(raw);
    s.fail = 'set';
    const r = loadSaved(store);
    expect(r.list.map((x) => x.id)).toEqual(['a1']);
    expect(r.problem).toEqual({ kind: 'dropped', count: 1 });
  });
});

describe('names', () => {
  const list = [item('a1', 'Women')];
  it('trimmed, 1 to 80 code points, unique without regard to case', () => {
    expect(nameProblem('  ', list)).toBe('nameEmpty');
    expect(nameProblem('x'.repeat(80), list)).toBeNull();
    expect(nameProblem(` ${'x'.repeat(80)} `, list)).toBeNull();
    expect(nameProblem('x'.repeat(81), list)).toBe('nameLong');
    // 80 characters outside the BMP are 160 UTF-16 units and still allowed
    expect(nameProblem('😀'.repeat(80), list)).toBeNull();
    expect(nameProblem('😀'.repeat(81), list)).toBe('nameLong');
    expect(nameProblem('WOMEN', list)).toBe('nameTaken');
    expect(nameProblem(' women ', list)).toBe('nameTaken');
    expect(nameProblem('WOMEN', list, 'a1')).toBeNull();
  });
});

describe('writing', () => {
  it('create, update, rename, remove; every change reads the store again first', () => {
    const { s, store } = memory();
    let r = createSaved(store, 'a1', ' Women ', SEX);
    expect(r).toEqual({ ok: true, list: [item('a1', 'Women', SEX)] });
    // another tab adds one in the meantime: kept
    s.value = serialize([...r.list, item('t1', 'From the other tab', LEFT)]);
    r = createSaved(store, 'a2', 'RAS', RAS);
    expect(r.ok && r.list.map((x) => x.name)).toEqual(['Women', 'From the other tab', 'RAS']);
    r = updateSaved(store, 'a1', g({ field: 'ADSL.SEX', op: 'in', value: ['M'] }));
    expect(r.ok && r.list[0]!.group).toEqual(g({ field: 'ADSL.SEX', op: 'in', value: ['M'] }));
    // a new name is trimmed as a new group's is: stored untrimmed, it would be dropped when read
    r = renameSaved(store, 'a1', '  Men  ');
    expect(r.ok && r.list[0]!.name).toBe('Men');
    expect(parseSaved(s.value).list[0]!.name).toBe('Men');
    r = removeSaved(store, 't1');
    expect(r.ok && r.list.map((x) => x.id)).toEqual(['a1', 'a2']);
    expect(parseSaved(s.value).list.map((x) => x.id)).toEqual(['a1', 'a2']);
  });

  it('the stored group is a copy: changing the caller object later changes nothing', () => {
    const { store } = memory();
    const mine = structuredClone(SEX) as { where: { value: string[] } };
    const r = createSaved(store, 'a1', 'Women', mine);
    mine.where.value.push('M');
    expect(r.ok && r.list[0]!.group).toEqual(SEX);
  });

  it('name problems, a full list, a duplicate, an invalid group, a missing id', () => {
    const { store } = memory(serialize([item('a1', 'Women', SEX)]));
    expect(createSaved(store, 'x', '', RAS)).toMatchObject({ ok: false, error: 'nameEmpty' });
    expect(createSaved(store, 'x', 'y'.repeat(81), RAS)).toMatchObject({ error: 'nameLong' });
    expect(createSaved(store, 'x', 'WOMEN', RAS)).toMatchObject({ error: 'nameTaken' });
    expect(createSaved(store, 'x', 'Again', { ...SEX })).toMatchObject({
      error: 'duplicate',
      name: 'Women',
    });
    expect(createSaved(store, 'x', 'Bad', g({ and: [{}] }))).toMatchObject({ error: 'invalid' });
    expect(updateSaved(store, 'zz', RAS)).toMatchObject({ error: 'missing' });
    expect(renameSaved(store, 'zz', 'Q')).toMatchObject({ error: 'missing' });
    expect(removeSaved(store, 'zz')).toMatchObject({ error: 'missing' });
    // renaming to its own name in another case is allowed
    expect(renameSaved(store, 'a1', 'WOMEN')).toMatchObject({ ok: true });
    // updating with the conditions it already has is allowed; with another saved group's, not
    expect(updateSaved(store, 'a1', SEX)).toMatchObject({ ok: true });
    const full = memory(
      serialize(Array.from({ length: 50 }, (_, i) => item(`i${i + 1}`, `G${i + 1}`))),
    );
    expect(createSaved(full.store, 'x', 'One more', RAS)).toMatchObject({ error: 'full' });
    expect(
      updateSaved(
        full.store,
        'i1',
        full.store.get() && parseSaved(full.store.get()).list[1]!.group,
      ),
    ).toMatchObject({
      error: 'duplicate',
      name: 'G2',
    });
  });

  it('quota exceeded or unavailable storage: the change fails, the stored list is unchanged', () => {
    const before = serialize([item('a1', 'Women', SEX)]);
    for (const fail of ['quota', 'set'] as const) {
      const { s, store } = memory(before);
      s.fail = fail;
      const r = createSaved(store, 'a2', 'RAS', RAS);
      expect(r).toEqual({
        ok: false,
        list: [item('a1', 'Women', SEX)],
        error: fail === 'quota' ? 'quota' : 'unavailable',
      });
      expect(s.value).toBe(before);
    }
    const { s, store } = memory(before);
    s.fail = 'get';
    expect(removeSaved(store, 'a1')).toEqual({ ok: false, list: [], error: 'unavailable' });
  });

  it('the saved group with the same canonical form', () => {
    const list = [item('a1', 'Women', SEX), item('a2', 'RAS', RAS)];
    const shuffled = {
      where: { value: ['F'], op: 'in', field: 'ADSL.SEX' },
      population: 'ITT',
      v: 1,
    };
    expect(sameAs(list, shuffled)?.name).toBe('Women');
    expect(sameAs(list, shuffled, 'a1')).toBeNull();
    expect(sameAs(list, g({ and: [{}] }))).toBeNull();
  });
});
