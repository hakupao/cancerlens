import { describe, expect, it } from 'vitest';
import { AGE_BINS, ARM_BY_BOR, ENROLMENT } from '../pages/requests.ts';
import type { Body } from '../views/registry.ts';
import {
  addTile,
  DASHBOARD_MAX,
  find,
  loadDashboard,
  parseDashboard,
  removeTile,
  serializeDashboard,
  tileProblem,
  type Store,
  type Tile,
} from './dashboard.ts';

const GROUPED = { form: 'grouped', orientation: 'v' } as const;
const tile = (id: string, body: Body = ARM_BY_BOR, draw: Tile['draw'] = GROUPED): Tile => ({
  id,
  kind: 'aggregate',
  body,
  draw,
});
/** Distinct expressible charts: age by bin width 1, 2, 3, ... */
const ageBy = (w: number): Body => ({
  ...AGE_BINS,
  by: [{ field: 'ADSL.AGE', bins: { width: w } }],
});

function memory(initial: string | null = null) {
  const s = { value: initial, fail: null as null | 'get' | 'quota' | 'set', writes: 0 };
  const store: Store = {
    get: () => {
      if (s.fail === 'get') throw new Error('SecurityError');
      return s.value;
    },
    set: (v) => {
      if (s.fail === 'quota') {
        const e = new Error('full');
        e.name = 'QuotaExceededError';
        throw e;
      }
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
const stored = (tiles: unknown[]) => JSON.stringify({ version: 1, tiles });

describe('reading', () => {
  it('nothing stored: empty, no problem', () => {
    expect(parseDashboard(null)).toEqual({ list: [], problem: null });
  });

  it('a whole value that is bad is discarded and removed (9 ways)', () => {
    for (const raw of [
      '{',
      'null',
      '[]',
      '"x"',
      '42',
      JSON.stringify({ version: 2, tiles: [] }),
      JSON.stringify({ version: '1', tiles: [] }),
      JSON.stringify({ version: 1 }),
      JSON.stringify({ version: 1, tiles: {} }),
      JSON.stringify({ version: 1, tiles: [], layout: [] }),
    ]) {
      expect(parseDashboard(raw), raw).toEqual({ list: [], problem: { kind: 'discarded' } });
      const { s, store } = memory(raw);
      expect(loadDashboard(store).problem).toEqual({ kind: 'discarded' });
      expect(s.value).toBeNull();
    }
  });

  it('single bad tiles are dropped, the others kept and written back (14 ways)', () => {
    const good = tile('a');
    const bad: unknown[] = [
      null,
      'x',
      // another chart (not a duplicate of `good`), with a key a tile does not have
      { ...good, id: 'b', body: ageBy(9), extra: 1 },
      { id: 'c', kind: 'aggregate', body: ageBy(2) },
      { ...good, id: '' },
      { ...good, id: 7 },
      { ...good, id: 'x'.repeat(65) },
      { ...good, id: 'a', body: ageBy(3) },
      { ...good, id: 'd', kind: 'km' },
      {
        ...good,
        id: 'e',
        body: { ...ARM_BY_BOR, group: { v: 1, population: 'ITT', where: { and: [] } } },
      },
      {
        ...good,
        id: 'f',
        body: { ...ARM_BY_BOR, where: { field: 'ADSL.SEX', op: 'in', value: ['F'] } },
      },
      {
        ...good,
        id: 'g',
        body: { ...AGE_BINS, by: [{ field: 'ADSL.AGE', bins: { breaks: [40, 60] } }] },
      },
      { ...good, id: 'h', body: { ...ARM_BY_BOR, by: [{ field: 'ADSL.NOPE' }] } },
      { ...good, id: 'i', body: ageBy(4), draw: { form: 'pie', orientation: 'v', x: 1 } },
      { ...good, id: 'j', body: ageBy(5), draw: { form: 'line', orientation: 'v' } },
      { ...good, id: 'k', body: ageBy(6), draw: { form: 'histogram', orientation: 'h' } },
      { ...good, id: 'l', body: ageBy(7), draw: { form: 'grouped', orientation: 'up' } },
      { ...good, id: 'm' },
    ];
    const raw = stored([good, ...bad, tile('n', ENROLMENT, { form: 'line', orientation: 'v' })]);
    const r = parseDashboard(raw);
    expect(r.list.map((t) => t.id)).toEqual(['a', 'n']);
    expect(r.problem).toEqual({ kind: 'dropped', count: bad.length });
    const { s, store } = memory(raw);
    expect(loadDashboard(store).list.map((t) => t.id)).toEqual(['a', 'n']);
    expect(JSON.parse(s.value!)).toEqual({ version: 1, tiles: r.list });
  });

  it('past the 24th tile: dropped', () => {
    const tiles = Array.from({ length: DASHBOARD_MAX + 3 }, (_, i) => tile(`t${i}`, ageBy(i + 1)));
    const r = parseDashboard(stored(tiles));
    expect(r.list).toHaveLength(DASHBOARD_MAX);
    expect(r.problem).toEqual({ kind: 'dropped', count: 3 });
  });

  it('storage that cannot be read: unavailable, nothing thrown', () => {
    const { s, store } = memory(stored([tile('a')]));
    s.fail = 'get';
    expect(loadDashboard(store)).toEqual({ list: [], problem: null, failure: 'unavailable' });
  });
});

describe('tiles', () => {
  it('a tile is a request the builder makes, valid, with a drawing it allows', () => {
    expect(tileProblem(ARM_BY_BOR, GROUPED)).toBeNull();
    expect(tileProblem(AGE_BINS, { form: 'histogram', orientation: 'v' })).toBeNull();
    expect(tileProblem(ENROLMENT, { form: 'line', orientation: 'v' })).toBeNull();
    expect(tileProblem({ ...ARM_BY_BOR, v: 2 }, GROUPED)).toBe('body');
    expect(tileProblem(ARM_BY_BOR, { form: 'pie', orientation: 'h' })).toBe('draw');
    expect(tileProblem(ARM_BY_BOR, { form: 'pie' })).toBe('draw');
  });
});

describe('writing', () => {
  it('add at the end, the drawing normalized; remove', () => {
    const { s, store } = memory();
    let r = addTile(store, 'a', ARM_BY_BOR, { form: 'pie', orientation: 'h' });
    expect(r.ok).toBe(true);
    expect(r.list).toEqual([tile('a', ARM_BY_BOR, { form: 'pie', orientation: 'v' })]);
    r = addTile(store, 'b', AGE_BINS, { form: 'histogram', orientation: 'v' });
    expect(r.list.map((t) => t.id)).toEqual(['a', 'b']);
    r = removeTile(store, 'a');
    expect(r.list.map((t) => t.id)).toEqual(['b']);
    expect(JSON.parse(s.value!)).toEqual({ version: 1, tiles: r.list });
    expect(removeTile(store, 'a')).toMatchObject({ ok: false, error: 'missing' });
  });

  it('the same chart only once (canonical request and normalized drawing)', () => {
    const { store } = memory();
    addTile(store, 'a', ARM_BY_BOR, { form: 'pie', orientation: 'v' });
    // the same request written differently, the same pie in another (meaningless) direction
    const same = {
      metric: { count: 'subjects' },
      by: ARM_BY_BOR['by'],
      source: 'ADSL',
      type: 'aggregate',
      v: 1,
    };
    expect(addTile(store, 'b', same, { form: 'pie', orientation: 'h' })).toMatchObject({
      ok: false,
      error: 'duplicate',
    });
    // another form is another chart
    expect(addTile(store, 'c', ARM_BY_BOR, GROUPED).ok).toBe(true);
    expect(find(parseDashboard(memory().s.value).list, ARM_BY_BOR, GROUPED)).toBeNull();
    const list = loadDashboard(store).list;
    expect(find(list, same, { form: 'pie', orientation: 'h' })!.id).toBe('a');
    // a duplicate in storage is dropped on reading
    const r = parseDashboard(stored([tile('x'), tile('y')]));
    expect(r.list.map((t) => t.id)).toEqual(['x']);
  });

  it('at most 24: the 25th is refused, the list unchanged', () => {
    const { s, store } = memory(
      stored(Array.from({ length: DASHBOARD_MAX }, (_, i) => tile(`t${i}`, ageBy(i + 1)))),
    );
    const before = s.value;
    expect(addTile(store, 'z', ARM_BY_BOR, GROUPED)).toMatchObject({ ok: false, error: 'full' });
    expect(s.value).toBe(before);
  });

  it('an invalid request or drawing is refused', () => {
    const { store } = memory();
    expect(addTile(store, 'a', { ...ARM_BY_BOR, where: {} }, GROUPED)).toMatchObject({
      ok: false,
      error: 'invalid',
    });
    addTile(store, 'a', ARM_BY_BOR, GROUPED);
    expect(addTile(store, 'a', AGE_BINS, GROUPED)).toMatchObject({ ok: false, error: 'invalid' });
  });

  it('storage full or unavailable: the change fails, nothing changes', () => {
    const { s, store } = memory(stored([tile('a')]));
    const before = s.value;
    s.fail = 'quota';
    const full = addTile(store, 'b', AGE_BINS, GROUPED);
    expect(full).toMatchObject({ ok: false, error: 'quota' });
    // the list handed back is the stored one, unchanged
    expect(full.list.map((t) => t.id)).toEqual(['a']);
    s.fail = 'set';
    expect(addTile(store, 'b', AGE_BINS, GROUPED)).toMatchObject({
      ok: false,
      error: 'unavailable',
    });
    const gone = removeTile(store, 'a');
    expect(gone).toMatchObject({ ok: false, error: 'unavailable' });
    expect(gone.list.map((t) => t.id)).toEqual(['a']);
    s.fail = 'get';
    expect(addTile(store, 'b', AGE_BINS, GROUPED)).toMatchObject({
      ok: false,
      error: 'unavailable',
    });
    expect(s.value).toBe(before);
  });

  it('another tab writes in between: its change is kept', () => {
    const { s, store } = memory();
    addTile(store, 'a', ARM_BY_BOR, GROUPED);
    // the other tab adds b
    s.value = serializeDashboard([...parseDashboard(s.value).list, tile('b', AGE_BINS)]);
    const r = addTile(store, 'c', ENROLMENT, { form: 'line', orientation: 'v' });
    expect(r.list.map((t) => t.id)).toEqual(['a', 'b', 'c']);
    // the other tab removes a; removing it here says so and keeps the rest
    s.value = serializeDashboard(parseDashboard(s.value).list.filter((t) => t.id !== 'a'));
    expect(removeTile(store, 'a')).toMatchObject({ ok: false, error: 'missing' });
    expect(parseDashboard(s.value).list.map((t) => t.id)).toEqual(['b', 'c']);
  });

  it('undo puts a tile back at its place (clamped to the list as it is now)', () => {
    const { store } = memory();
    addTile(store, 'a', ARM_BY_BOR, GROUPED);
    addTile(store, 'b', AGE_BINS, GROUPED);
    addTile(store, 'c', ENROLMENT, GROUPED);
    removeTile(store, 'b');
    expect(addTile(store, 'b', AGE_BINS, GROUPED, 1).list.map((t) => t.id)).toEqual([
      'a',
      'b',
      'c',
    ]);
    removeTile(store, 'c');
    removeTile(store, 'a');
    expect(addTile(store, 'c', ENROLMENT, GROUPED, 5).list.map((t) => t.id)).toEqual(['b', 'c']);
  });

  it('the stored tile is a copy', () => {
    const { store } = memory();
    const body = structuredClone(AGE_BINS);
    const r = addTile(store, 'a', body, GROUPED);
    (body['by'] as { bins: { width: number } }[])[0]!.bins.width = 99;
    expect((r.list[0]!.body['by'] as { bins: { width: number } }[])[0]!.bins.width).toBe(5);
  });

  it('a write reports what the stored value had wrong (the read alone does not clean)', () => {
    const raw = stored([tile('a'), { ...tile('x'), kind: 'km' }]);
    const { s, store } = memory(raw);
    // a page other than the dashboard reads without writing back
    expect(loadDashboard(store, false).problem).toEqual({ kind: 'dropped', count: 1 });
    expect(s.value).toBe(raw);
    // adding keeps the good tiles and says how many went
    const r = addTile(store, 'b', AGE_BINS, GROUPED);
    expect(r).toMatchObject({ ok: true, problem: { kind: 'dropped', count: 1 } });
    expect(parseDashboard(s.value).list.map((t) => t.id)).toEqual(['a', 'b']);
    // a whole value that cannot be read
    const broken = memory('{');
    expect(addTile(broken.store, 'b', AGE_BINS, GROUPED)).toMatchObject({
      ok: true,
      problem: { kind: 'discarded' },
    });
    // nothing wrong: no problem
    expect(addTile(memory().store, 'b', AGE_BINS, GROUPED).problem).toBeNull();
  });
});
