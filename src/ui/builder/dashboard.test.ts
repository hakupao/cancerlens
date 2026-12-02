import { verticalCompactor } from 'react-grid-layout';
import { describe, expect, it } from 'vitest';
import { AGE_BINS, ARM_BY_BOR, ENROLMENT } from '../pages/requests.ts';
import type { Body } from '../views/registry.ts';
import {
  addTile,
  arrange,
  compact,
  DASHBOARD_MAX,
  defaultSize,
  find,
  GRID_COLS,
  GRID_MAX_H,
  loadDashboard,
  minSize,
  overlaps,
  parseDashboard,
  placeFits,
  placeTiles,
  presetDash,
  removeTile,
  replaceDash,
  restoreTile,
  serializeDashboard,
  tileProblem,
  undoChange,
  viewParams,
  findView,
  type Dash,
  type Entry,
  type Store,
  type AggTile,
  type Tile,
  type ViewRef,
} from './dashboard.ts';
import { DEFAULT_PRESET, PRESET_IDS, PRESETS, PRESETS_VERSION } from './presets.ts';

const GROUPED = { form: 'grouped', orientation: 'v' } as const;
const tile = (id: string, body: Body = ARM_BY_BOR, draw: AggTile['draw'] = GROUPED): AggTile => ({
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
      s.writes++;
      s.value = null;
    },
  };
  return { s, store };
}
const v1 = (tiles: unknown[]) => JSON.stringify({ version: 1, tiles });
const v2 = (tiles: unknown[], layout: unknown[]) => JSON.stringify({ version: 2, tiles, layout });
const at = (id: string, x: number, y: number, w = 3, h = 11): Entry => ({ id, x, y, w, h });
const ids = (d: Dash) => d.tiles.map((t) => t.id);
const DEFAULT = presetDash(DEFAULT_PRESET);
/** The stored value of a dashboard (the layout as given, unchecked). */
const raw = (d: Dash) => JSON.stringify({ version: 2, tiles: d.tiles, layout: d.layout });
/** A small seeded generator for the layout comparisons. */
function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe('reading', () => {
  it('nothing stored: the default preset, not the reader’s own, no problem', () => {
    const r = parseDashboard(null);
    expect(r).toEqual({ dash: DEFAULT, stored: false, problem: null });
    expect(ids(r.dash).length).toBeGreaterThan(0);
  });

  it('an emptied dashboard is the reader’s own and has no tiles', () => {
    expect(parseDashboard(v2([], []))).toEqual({
      dash: { tiles: [], layout: [] },
      stored: true,
      problem: null,
    });
  });

  it('a whole value that is bad is discarded and removed: the default preset (14 ways)', () => {
    for (const bad of [
      '{',
      'null',
      '[]',
      '"x"',
      '42',
      JSON.stringify({ version: 3, tiles: [], layout: [] }),
      JSON.stringify({ version: '2', tiles: [], layout: [] }),
      JSON.stringify({ version: 2, tiles: [] }),
      JSON.stringify({ version: 2, tiles: [], layout: {} }),
      JSON.stringify({ version: 2, tiles: {}, layout: [] }),
      JSON.stringify({ version: 2, tiles: [], layout: [], extra: 1 }),
      JSON.stringify({ version: 1 }),
      JSON.stringify({ version: 1, tiles: {} }),
      JSON.stringify({ version: 1, tiles: [], layout: [] }),
    ]) {
      expect(parseDashboard(bad), bad).toEqual({
        dash: DEFAULT,
        stored: false,
        problem: { kind: 'discarded' },
      });
      const { s, store } = memory(bad);
      expect(loadDashboard(store).problem).toEqual({ kind: 'discarded' });
      expect(s.value).toBeNull();
    }
  });

  it('version 1 is migrated, not cleared: the tiles in their order, two to a row', () => {
    const tiles = [
      tile('a'),
      tile('b', AGE_BINS, { form: 'histogram', orientation: 'v' }),
      tile('c', ENROLMENT, { form: 'line', orientation: 'v' }),
    ];
    const old = v1(tiles);
    const r = parseDashboard(old);
    expect(r.stored).toBe(true);
    expect(r.problem).toBeNull();
    expect(r.dash.tiles).toEqual(tiles);
    expect(r.dash.layout).toEqual([at('a', 0, 0), at('b', 3, 0), at('c', 0, 11)]);
    // reading does not write it; the next change writes version 2 with the same places
    const { s, store } = memory(old);
    loadDashboard(store);
    expect(s.value).toBe(old);
    expect(s.writes).toBe(0);
    addTile(store, 'd', ageBy(3), { form: 'histogram', orientation: 'v' });
    const now = JSON.parse(s.value!);
    expect(now.version).toBe(2);
    expect(now.tiles.map((t: Tile) => t.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(now.layout).toEqual([at('a', 0, 0), at('b', 3, 0), at('c', 0, 11), at('d', 3, 11)]);
  });

  it('single bad tiles are dropped, the others kept and written back (17 ways, both versions)', () => {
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
      { ...good, id: 'm' },
    ];
    const last = tile('n', ENROLMENT, { form: 'line', orientation: 'v' });
    for (const value of [
      v1([good, ...bad, last]),
      v2([good, ...bad, last], [at('a', 0, 0), at('n', 3, 0)]),
    ]) {
      const r = parseDashboard(value);
      expect(ids(r.dash)).toEqual(['a', 'n']);
      expect(r.problem).toEqual({ kind: 'dropped', count: bad.length });
      const { s, store } = memory(value);
      expect(ids(loadDashboard(store).dash)).toEqual(['a', 'n']);
      expect(s.value).toBe(serializeDashboard(r.dash));
      expect(JSON.parse(s.value!).version).toBe(2);
    }
  });

  it('past the 24th tile: dropped', () => {
    const tiles = Array.from({ length: DASHBOARD_MAX + 3 }, (_, i) => tile(`t${i}`, ageBy(i + 1)));
    const r = parseDashboard(v2(tiles, []));
    expect(r.dash.tiles).toHaveLength(DASHBOARD_MAX);
    expect(r.dash.layout).toHaveLength(DASHBOARD_MAX);
    expect(r.problem).toEqual({ kind: 'dropped', count: 3 });
  });

  it('a bad place is not dropped: its tile is placed again, the others keep theirs (15 ways)', () => {
    const a = tile('a');
    const b = tile('b', AGE_BINS, { form: 'histogram', orientation: 'v' });
    const h = tile('h', ENROLMENT, { form: 'line', orientation: 'v' });
    const good = [at('a', 0, 0, 3, 11), at('h', 3, 0, 3, 13)];
    for (const place of [
      null,
      'x',
      { id: 'b', x: 0, y: 9, w: 3 },
      { id: 'b', x: 0, y: 9, w: 3, h: 10, z: 1 },
      at('b', 0.5, 9),
      at('b', -1, 9),
      at('b', 4, 9),
      at('b', 0, 9, 1, 10),
      at('b', 0, 9, 3, 10),
      at('b', 0, 9, 3, GRID_MAX_H + 1),
      at('b', 0, 9, 7, 10),
      at('b', 0, 1e9),
      { id: 'b', x: '0', y: 9, w: 3, h: 10 },
      // over a place before it
      at('b', 1, 5),
      // the same id twice: the first place counts
      at('a', 3, 30),
    ]) {
      const r = parseDashboard(v2([a, h, b], [...good, place]));
      expect(r.problem, JSON.stringify(place)).toBeNull();
      expect(ids(r.dash)).toEqual(['a', 'h', 'b']);
      // b at the first free place at its default size: under a
      expect(r.dash.layout, JSON.stringify(place)).toEqual([
        at('a', 0, 0, 3, 11),
        at('h', 3, 0, 3, 13),
        at('b', 0, 11),
      ]);
    }
    // a place of a tile that is not there is ignored; a gap above a tile is closed
    const r = parseDashboard(v2([a, h, b], [at('zz', 0, 0), ...good, at('b', 0, 40, 3, 12)]));
    expect(r.dash.layout[2]).toEqual(at('b', 0, 11, 3, 12));
  });

  it('storage that cannot be read: the default preset, unavailable, nothing thrown', () => {
    const { s, store } = memory(v2([tile('a')], [at('a', 0, 0)]));
    s.fail = 'get';
    expect(loadDashboard(store)).toEqual({
      dash: DEFAULT,
      stored: false,
      problem: null,
      failure: 'unavailable',
      raw: null,
    });
  });
});

describe('tiles and sizes', () => {
  it('a tile is a request the builder makes, valid, with a drawing it allows', () => {
    expect(tileProblem(ARM_BY_BOR, GROUPED)).toBeNull();
    expect(tileProblem(AGE_BINS, { form: 'histogram', orientation: 'v' })).toBeNull();
    expect(tileProblem(ENROLMENT, { form: 'line', orientation: 'v' })).toBeNull();
    expect(tileProblem({ ...ARM_BY_BOR, v: 2 }, GROUPED)).toBe('body');
    expect(tileProblem(ARM_BY_BOR, { form: 'pie', orientation: 'h' })).toBe('draw');
    expect(tileProblem(ARM_BY_BOR, { form: 'pie' })).toBe('draw');
  });

  it('sizes: the default fits the grid and is at least the minimum', () => {
    for (const t of [tile('a'), tile('b', ARM_BY_BOR, { form: 'grouped', orientation: 'h' })]) {
      const m = minSize(t);
      const d = defaultSize(t);
      expect(d.w).toBeGreaterThanOrEqual(m.w);
      expect(d.h).toBeGreaterThanOrEqual(m.h);
      expect(d.w).toBeLessThanOrEqual(GRID_COLS);
      expect(placeFits(t, { x: 0, y: 0, ...d })).toBe(true);
      expect(placeFits(t, { x: 0, y: 0, w: m.w - 1, h: m.h })).toBe(false);
      expect(placeFits(t, { x: 0, y: 0, w: m.w, h: m.h - 1 })).toBe(false);
    }
  });
});

describe('presets', () => {
  it('each preset reads back as stored tiles, with its own places, no overlap, within 24', () => {
    expect(PRESETS_VERSION).toBe(3);
    expect(Object.keys(PRESETS)).toEqual([...PRESET_IDS]);
    expect(PRESET_IDS).toContain(DEFAULT_PRESET);
    for (const id of PRESET_IDS) {
      const d = presetDash(id);
      expect(d.tiles.length).toBeGreaterThan(0);
      expect(d.tiles.length).toBeLessThanOrEqual(DASHBOARD_MAX);
      for (const t of d.tiles)
        if (t.kind === 'aggregate') expect(tileProblem(t.body, t.draw), t.id).toBeNull();
        else expect(viewParams(t.view, t.params), t.id).toEqual(t.params);
      // the stored value reads back the same, nothing dropped or placed again
      expect(parseDashboard(serializeDashboard(d))).toEqual({
        dash: d,
        stored: true,
        problem: null,
      });
      expect(d.layout).toEqual(
        PRESETS[id].map((p) => ({ id: p.id, x: p.at[0], y: p.at[1], w: p.at[2], h: p.at[3] })),
      );
      d.layout.forEach((e, i) => {
        expect(placeFits(d.tiles[i]!, e), e.id).toBe(true);
        d.layout.slice(i + 1).forEach((f) => expect(overlaps(e, f), `${e.id} ${f.id}`).toBe(false));
      });
    }
    // tile ids are unique across presets, so a tile's place is never confused between them
    const all = PRESET_IDS.flatMap((id) => PRESETS[id].map((p) => p.id));
    expect(new Set(all).size).toBe(all.length);
  });

  it('D44: the default preset opens with the KM curves of PFS across the whole width', () => {
    const d = presetDash(DEFAULT_PRESET);
    expect(d.tiles[0]).toEqual({
      id: 'overview-km-pfs',
      kind: 'view',
      view: 'km',
      params: { ep: 'PFS' },
    });
    expect(d.layout[0]).toEqual(at('overview-km-pfs', 0, 0, 6, 14));
    expect(d.tiles.slice(1).every((t) => t.kind === 'aggregate')).toBe(true);
    expect(d.layout.slice(1).map((e) => e.y)).toEqual([14, 14, 25, 25]);
  });

  it('a preset is a copy', () => {
    const d = presetDash(DEFAULT_PRESET);
    ((d.tiles.find((t) => t.kind === 'aggregate') as AggTile).body['by'] as unknown[]).length = 0;
    expect(presetDash(DEFAULT_PRESET)).toEqual(DEFAULT);
  });
});

describe('layout', () => {
  it('compaction is what the grid draws (react-grid-layout’s vertical compactor), 400 layouts', () => {
    const rnd = lcg(18);
    for (let n = 0; n < 400; n++) {
      // tiles dropped one by one at random places, skipping those that would overlap
      const placed: Entry[] = [];
      const count = 1 + Math.floor(rnd() * 12);
      for (let i = 0; i < count * 3 && placed.length < count; i++) {
        const w = 1 + Math.floor(rnd() * GRID_COLS);
        const e = at(`t${i}`, Math.floor(rnd() * (GRID_COLS - w + 1)), Math.floor(rnd() * 60), w);
        e.h = 1 + Math.floor(rnd() * 12);
        if (!placed.some((p) => overlaps(p, e))) placed.push(e);
      }
      const mine = compact(placed);
      const theirs = verticalCompactor
        .compact(
          placed.map((e) => ({ i: e.id, x: e.x, y: e.y, w: e.w, h: e.h })),
          GRID_COLS,
        )
        .map((l) => ({ id: l.i, x: l.x, y: l.y, w: l.w, h: l.h }));
      expect(mine).toEqual(theirs);
      // a compacted layout is compacted again unchanged
      expect(compact(mine)).toEqual(mine);
    }
  });

  it('arrange keeps good places, places the rest at the first free place, compacted', () => {
    const tiles = [tile('a'), tile('b', AGE_BINS), tile('c', ENROLMENT)];
    expect(arrange(tiles, [])).toEqual([at('a', 0, 0), at('b', 3, 0), at('c', 0, 11)]);
    expect(arrange(tiles, [at('c', 0, 0, 6, 12)])).toEqual([
      at('a', 0, 12),
      at('b', 3, 12),
      at('c', 0, 0, 6, 12),
    ]);
  });
});

describe('writing', () => {
  it('the first change writes the default preset with it', () => {
    const { s, store } = memory();
    const r = addTile(store, 'a', ageBy(3), { form: 'histogram', orientation: 'v' });
    expect(r).toMatchObject({ ok: true, stored: true, before: null });
    expect(ids(r.dash)).toEqual([...ids(DEFAULT), 'a']);
    expect(r.after).toBe(s.value);
    // the default preset's charts are on the dashboard for a reader who never opened it
    const first = DEFAULT.tiles.find((t) => t.kind === 'aggregate') as AggTile;
    expect(addTile(memory().store, 'x', first.body, first.draw)).toMatchObject({
      ok: false,
      error: 'duplicate',
    });
  });

  it('add at the end and the first free place, the drawing normalized; remove compacts', () => {
    const { s, store } = memory(v2([], []));
    let r = addTile(store, 'a', ARM_BY_BOR, { form: 'pie', orientation: 'h' });
    expect(r.ok).toBe(true);
    expect(r.dash.tiles).toEqual([tile('a', ARM_BY_BOR, { form: 'pie', orientation: 'v' })]);
    r = addTile(store, 'b', AGE_BINS, { form: 'histogram', orientation: 'v' });
    r = addTile(store, 'c', ENROLMENT, { form: 'line', orientation: 'v' });
    expect(ids(r.dash)).toEqual(['a', 'b', 'c']);
    expect(r.dash.layout).toEqual([at('a', 0, 0), at('b', 3, 0), at('c', 0, 11)]);
    r = removeTile(store, 'a');
    expect(ids(r.dash)).toEqual(['b', 'c']);
    expect(r.dash.layout).toEqual([at('b', 3, 0), at('c', 0, 0)]);
    expect(s.value).toBe(serializeDashboard(r.dash));
    expect(removeTile(store, 'a')).toMatchObject({ ok: false, error: 'missing' });
  });

  it('the same chart only once (canonical request and normalized drawing)', () => {
    const { s, store } = memory(v2([], []));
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
    const list = parseDashboard(s.value).dash.tiles;
    expect(find(list, same, { form: 'pie', orientation: 'h' })!.id).toBe('a');
    // a duplicate in storage is dropped on reading
    const r = parseDashboard(v2([tile('x'), tile('y')], []));
    expect(ids(r.dash)).toEqual(['x']);
  });

  it('at most 24, the default preset’s tiles counted: the 25th is refused, nothing changes', () => {
    const { s, store } = memory(
      v2(
        Array.from({ length: DASHBOARD_MAX }, (_, i) => tile(`t${i}`, ageBy(i + 1))),
        [],
      ),
    );
    const before = s.value;
    expect(addTile(store, 'z', ARM_BY_BOR, GROUPED)).toMatchObject({ ok: false, error: 'full' });
    expect(s.value).toBe(before);
    // never opened: the default preset's tiles take room too
    const fresh = memory();
    for (let i = 0; i < DASHBOARD_MAX - DEFAULT.tiles.length; i++)
      expect(addTile(fresh.store, `n${i}`, ageBy(i + 1), GROUPED).ok).toBe(true);
    expect(addTile(fresh.store, 'z', ARM_BY_BOR, GROUPED)).toMatchObject({
      ok: false,
      error: 'full',
    });
  });

  it('an invalid request or drawing is refused', () => {
    const { store } = memory(v2([], []));
    expect(addTile(store, 'a', { ...ARM_BY_BOR, where: {} }, GROUPED)).toMatchObject({
      ok: false,
      error: 'invalid',
    });
    addTile(store, 'a', ARM_BY_BOR, GROUPED);
    expect(addTile(store, 'a', AGE_BINS, GROUPED)).toMatchObject({ ok: false, error: 'invalid' });
  });

  it('storage full or unavailable: the change fails, nothing changes', () => {
    const { s, store } = memory(v2([tile('a')], []));
    const before = s.value;
    s.fail = 'quota';
    const full = addTile(store, 'b', AGE_BINS, GROUPED);
    expect(full).toMatchObject({ ok: false, error: 'quota' });
    // the dashboard handed back is the stored one, unchanged
    expect(ids(full.dash)).toEqual(['a']);
    s.fail = 'set';
    expect(addTile(store, 'b', AGE_BINS, GROUPED)).toMatchObject({
      ok: false,
      error: 'unavailable',
    });
    const gone = removeTile(store, 'a');
    expect(gone).toMatchObject({ ok: false, error: 'unavailable' });
    expect(ids(gone.dash)).toEqual(['a']);
    expect(placeTiles(store, [at('a', 3, 0)])).toMatchObject({ ok: false, error: 'unavailable' });
    s.fail = 'get';
    expect(addTile(store, 'b', AGE_BINS, GROUPED)).toMatchObject({
      ok: false,
      error: 'unavailable',
    });
    expect(s.value).toBe(before);
  });

  it('another tab writes in between: its change is kept', () => {
    const { s, store } = memory(v2([], []));
    addTile(store, 'a', ARM_BY_BOR, GROUPED);
    // the other tab adds b
    const d = parseDashboard(s.value).dash;
    s.value = serializeDashboard({
      tiles: [...d.tiles, tile('b', AGE_BINS)],
      layout: arrange([...d.tiles, tile('b', AGE_BINS)], d.layout),
    });
    const r = addTile(store, 'c', ENROLMENT, { form: 'line', orientation: 'v' });
    expect(ids(r.dash)).toEqual(['a', 'b', 'c']);
    // the other tab removes a; removing it here says so and keeps the rest
    const e = parseDashboard(s.value).dash;
    s.value = serializeDashboard({
      tiles: e.tiles.filter((t) => t.id !== 'a'),
      layout: e.layout.filter((l) => l.id !== 'a'),
    });
    expect(removeTile(store, 'a')).toMatchObject({ ok: false, error: 'missing' });
    expect(ids(parseDashboard(s.value).dash)).toEqual(['b', 'c']);
  });

  it('places from the grid: kept; a tile added elsewhere meanwhile is placed after them', () => {
    const { s, store } = memory(v2([tile('a'), tile('b', AGE_BINS)], []));
    // this page moved b to the top, full width; another tab added c in the meantime
    const d = parseDashboard(s.value).dash;
    const c = tile('c', ENROLMENT, { form: 'line', orientation: 'v' });
    s.value = serializeDashboard({
      tiles: [...d.tiles, c],
      layout: arrange([...d.tiles, c], d.layout),
    });
    const r = placeTiles(store, [at('a', 0, 11), at('b', 0, 0, 6, 11)]);
    expect(r.ok).toBe(true);
    expect(r.dash.layout).toEqual([at('a', 0, 11), at('b', 0, 0, 6, 11), at('c', 3, 11)]);
    // one removed elsewhere stays removed; a place under the minimum is not taken
    s.value = serializeDashboard({ tiles: [tile('a')], layout: [at('a', 0, 0)] });
    expect(placeTiles(store, [at('a', 0, 0, 1, 1), at('b', 3, 0)]).dash).toEqual({
      tiles: [tile('a')],
      layout: [at('a', 0, 0)],
    });
    // the same places again: nothing written
    const writes = s.writes;
    expect(placeTiles(store, [at('a', 0, 0)]).ok).toBe(true);
    expect(s.writes).toBe(writes);
  });

  it('a removed tile comes back at its index and place; the tiles there move down', () => {
    const a = tile('a');
    const b = tile('b', AGE_BINS);
    const c = tile('c', ENROLMENT);
    const { store } = memory(v2([a, b, c], [at('a', 0, 0), at('b', 3, 0), at('c', 0, 11)]));
    removeTile(store, 'b');
    // meanwhile c was made full width at the top
    placeTiles(store, [at('a', 0, 11), at('c', 0, 0, 6, 11)]);
    const r = restoreTile(store, b, 1, { x: 3, y: 0, w: 3, h: 11 });
    expect(ids(r.dash)).toEqual(['a', 'b', 'c']);
    // c (full width, above a) moves down under b, a under c
    expect(r.dash.layout).toEqual([at('a', 0, 22), at('b', 3, 0), at('c', 0, 11, 6, 11)]);
    for (const e of r.dash.layout)
      for (const f of r.dash.layout) if (e !== f) expect(overlaps(e, f)).toBe(false);
    // an index past the end puts it last
    removeTile(store, 'c');
    expect(ids(restoreTile(store, c, 9, { x: 0, y: 0, w: 3, h: 11 }).dash)).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('a preset replaces the dashboard; undo puts back the exact stored value', () => {
    const old = v2([tile('a')], [at('a', 1, 0)]);
    const { s, store } = memory(old);
    const r = replaceDash(store, presetDash('patients'));
    expect(ids(r.dash)).toEqual(ids(presetDash('patients')));
    expect(r.before).toBe(old);
    const u = undoChange(store, r.after, r.before);
    expect(u.ok).toBe(true);
    expect(s.value).toBe(old);
    expect(u.dash).toEqual(parseDashboard(old).dash);
  });

  it('undo back to "never changed" removes the value; a later change elsewhere is kept', () => {
    const { s, store } = memory();
    const r = replaceDash(store, presetDash(DEFAULT_PRESET));
    expect(r.before).toBeNull();
    expect(undoChange(store, r.after, r.before)).toMatchObject({ ok: true, stored: false });
    expect(s.value).toBeNull();
    // the other tab changed it after the change: the undo does not overwrite it
    const p = replaceDash(store, presetDash('safety'));
    const other = v2([tile('z')], [at('z', 0, 0)]);
    s.value = other;
    expect(undoChange(store, p.after, p.before)).toMatchObject({ ok: false, error: 'changed' });
    expect(s.value).toBe(other);
  });

  it('the stored tile is a copy', () => {
    const { store } = memory(v2([], []));
    const body = structuredClone(AGE_BINS);
    const r = addTile(store, 'a', body, GROUPED);
    (body['by'] as { bins: { width: number } }[])[0]!.bins.width = 99;
    expect(
      ((r.dash.tiles[0] as AggTile).body['by'] as { bins: { width: number } }[])[0]!.bins.width,
    ).toBe(5);
  });

  it('a write reports what the stored value had wrong (the read alone does not clean)', () => {
    const value = v2([tile('a'), { ...tile('x'), kind: 'km' }], [at('a', 0, 0)]);
    const { s, store } = memory(value);
    // a page other than the dashboard reads without writing back
    expect(loadDashboard(store, false).problem).toEqual({ kind: 'dropped', count: 1 });
    expect(s.value).toBe(value);
    // adding keeps the good tiles and says how many went
    const r = addTile(store, 'b', AGE_BINS, GROUPED);
    expect(r).toMatchObject({ ok: true, problem: { kind: 'dropped', count: 1 } });
    expect(ids(parseDashboard(s.value).dash)).toEqual(['a', 'b']);
    // a whole value that cannot be read: the default preset with the new tile
    const broken = memory('{');
    const b = addTile(broken.store, 'b', AGE_BINS, GROUPED);
    expect(b).toMatchObject({ ok: true, problem: { kind: 'discarded' } });
    expect(ids(b.dash)).toEqual([...ids(DEFAULT), 'b']);
    // nothing wrong: no problem
    expect(addTile(memory().store, 'b', AGE_BINS, GROUPED).problem).toBeNull();
  });

  it('the stored value has the layout in the tiles’ order and nothing else', () => {
    const d = presetDash('safety');
    expect(JSON.parse(serializeDashboard(d))).toEqual({
      version: 2,
      tiles: d.tiles,
      layout: d.layout,
    });
    // extra keys on a layout entry (the grid adds `moved`) are not written
    const moved = { ...d, layout: d.layout.map((e) => ({ ...e, moved: false, static: false })) };
    expect(serializeDashboard(moved)).toBe(raw(d));
  });
});

describe('fixed views of the Analysis page', () => {
  const view = (id: string, v: string, params: unknown) => ({ id, kind: 'view', view: v, params });
  const GOOD = [
    view('k1', 'km', { ep: 'PFS' }),
    view('k2', 'km', { ep: 'OS' }),
    view('f1', 'forest', { ep: 'PFS' }),
    view('f2', 'forest', { ep: 'OS' }),
    view('b1', 'borbar', { cbor: false }),
    view('b2', 'borbar', { cbor: true }),
    view('a1', 'aebutterfly', { g3: false }),
    view('a2', 'aebutterfly', { g3: true }),
  ];

  it('every view with every parameter is read, its place checked against its own minimum', () => {
    const r = parseDashboard(v2([tile('agg'), ...GOOD], []));
    expect(r.problem).toBeNull();
    expect(r.dash.tiles).toEqual([tile('agg'), ...GOOD]);
    for (const t of r.dash.tiles) {
      const e = r.dash.layout.find((l) => l.id === t.id)!;
      expect(placeFits(t, e), t.id).toBe(true);
    }
    expect(minSize(GOOD[0] as ViewRef)).toEqual({ w: 4, h: 14 });
    expect(minSize(GOOD[2] as ViewRef)).toEqual({ w: 6, h: 26 });
    expect(minSize(GOOD[4] as ViewRef)).toEqual({ w: 3, h: 10 });
    expect(minSize(GOOD[6] as ViewRef)).toEqual({ w: 6, h: 17 });
    // a KM tile three columns wide is under its minimum: placed again at its own size
    const narrow = parseDashboard(v2([GOOD[0]], [at('k1', 0, 0, 3, 14)]));
    expect(narrow.dash.layout).toEqual([at('k1', 0, 0, 4, 14)]);
  });

  it('another view, parameter or value drops the tile with the sentence (12 ways)', () => {
    const bad = [
      view('x1', 'tte', { ep: 'PFS' }),
      view('x2', 'km', { ep: 'DOR' }),
      // (OS: not a duplicate of the kept PFS tile, so only its extra key can drop it)
      view('x3', 'km', { ep: 'OS', by: 'ADSL.SEX' }),
      view('x4', 'km', {}),
      view('x5', 'km', null),
      view('x6', 'forest', { cbor: true }),
      view('x7', 'borbar', { cbor: 'yes' }),
      view('x8', 'aebutterfly', { g3: 1 }),
      { ...view('x9', 'km', { ep: 'OS' }), extra: 1 },
      { id: 'x10', kind: 'view', view: 'km' },
      // the same view with the same parameters twice: the first is kept
      view('x11', 'km', { ep: 'PFS' }),
      // an aggregate tile with a view's keys
      { id: 'x12', kind: 'aggregate', view: 'km', params: { ep: 'PFS' } },
    ];
    const r = parseDashboard(v2([GOOD[0], ...bad], []));
    expect(ids(r.dash)).toEqual(['k1']);
    expect(r.problem).toEqual({ kind: 'dropped', count: bad.length });
    expect(viewParams('km', { ep: 'PFS' })).toEqual({ ep: 'PFS' });
    expect(viewParams('nope', { ep: 'PFS' })).toBeNull();
  });

  it('a view tile is found by view and parameters, removed and put back like a chart', () => {
    const { store } = memory(v2([tile('a'), ...GOOD.slice(0, 2)], []));
    const dash = parseDashboard(v2([tile('a'), ...GOOD.slice(0, 2)], [])).dash;
    expect(
      findView(dash.tiles, { id: 'z', kind: 'view', view: 'km', params: { ep: 'OS' } })!.id,
    ).toBe('k2');
    expect(
      findView(dash.tiles, { id: 'z', kind: 'view', view: 'forest', params: { ep: 'OS' } }),
    ).toBeNull();
    const place = dash.layout.find((e) => e.id === 'k1')!;
    removeTile(store, 'k1');
    const r = restoreTile(store, GOOD[0] as ViewRef, 1, place);
    expect(r.ok).toBe(true);
    expect(r.dash.tiles[1]).toEqual(GOOD[0]);
    expect(r.dash.layout.find((e) => e.id === 'k1')).toEqual(place);
    expect(restoreTile(store, { ...(GOOD[0] as ViewRef), id: 'k9' }, 0, place)).toMatchObject({
      ok: false,
      error: 'duplicate',
    });
    // a chart is never confused with a view
    expect(find(r.dash.tiles, ARM_BY_BOR, GROUPED)!.id).toBe('a');
  });
});
