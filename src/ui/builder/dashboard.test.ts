import { readFileSync } from 'node:fs';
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
  addSpec,
  pinTile,
  dropHeld,
  exampleOf,
  ANALYSIS_VIEWS,
  CHARTS_VIEWS,
  DASHBOARD_VERSION,
  COHORT_VIEWS,
  RWD_CANCERS,
  RWD_CAUSES,
  RWD_SPLITS,
  cohortParams,
  findSpec,
  isCohort,
  type Dash,
  type Entry,
  type Store,
  type ChartTile,
  type Tile,
  type ViewRef,
} from './dashboard.ts';
import { DEFAULT_PRESET, PRESET_IDS, PRESETS, PRESETS_VERSION } from './presets.ts';
import { CANCERS } from '../../engine/analysis/rwd-overview.ts';
import { CAUSE, SPLIT_FIELDS } from '../../engine/analysis/rwd-endpoints.ts';

const GROUPED = { form: 'grouped', orientation: 'v' } as const;
const HIST = { form: 'histogram', orientation: 'v' } as const;
const LINE = { form: 'line', orientation: 'v' } as const;
/** A chart tile as read (version 3). */
const tile = (
  id: string,
  body: Body = ARM_BY_BOR,
  draw: ChartTile['draw'] = GROUPED,
): ChartTile => ({
  id,
  dataset: 'trial',
  view: 'chart',
  body,
  draw,
});
/** A chart tile as versions 1 and 2 stored it. */
const old = (id: string, body: Body = ARM_BY_BOR, draw: ChartTile['draw'] = GROUPED) => ({
  id,
  kind: 'aggregate',
  body,
  draw,
});
/** Distinct expressible charts: age by bin width 1, 2, 3, ... (5 with a histogram is the Charts
 * page's example, which is a view of its own). */
const ageBy = (w: number): Body => ({
  ...AGE_BINS,
  by: [{ field: 'ADSL.AGE', bins: { width: w } }],
});
/** Two other charts than the Charts page's examples. */
const AGE7 = ageBy(7);
const ENROL_Q: Body = { ...ENROLMENT, by: [{ field: 'ADSL.RANDDT', interval: 'quarter' }] };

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
const v3 = (tiles: unknown[], layout: unknown[], held?: unknown[]) =>
  JSON.stringify({ version: 3, tiles, layout, ...(held ? { held } : {}) });
const at = (id: string, x: number, y: number, w = 3, h = 11): Entry => ({ id, x, y, w, h });
const ids = (d: Dash) => d.tiles.map((t) => t.id);
const DEFAULT = presetDash(DEFAULT_PRESET);
/** The stored value of a dashboard (the layout as given, unchecked). */
const raw = (d: Dash) => JSON.stringify({ version: 3, tiles: d.tiles, layout: d.layout });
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
    expect(parseDashboard(v3([], []))).toEqual({
      dash: { tiles: [], layout: [], held: [] },
      stored: true,
      problem: null,
    });
  });

  it('a whole value that is bad is discarded and removed: the default preset (18 ways)', () => {
    for (const bad of [
      '{',
      'null',
      '[]',
      '"x"',
      '42',
      JSON.stringify({ version: 3.5, tiles: [], layout: [] }),
      JSON.stringify({ version: '3', tiles: [], layout: [] }),
      JSON.stringify({ version: 3, tiles: [] }),
      JSON.stringify({ version: 3, tiles: [], layout: {} }),
      JSON.stringify({ version: 3, tiles: {}, layout: [] }),
      JSON.stringify({ version: 3, tiles: [], layout: [], extra: 1 }),
      JSON.stringify({ version: 3, tiles: [], layout: [], held: {} }),
      JSON.stringify({ version: 2, tiles: [] }),
      JSON.stringify({ version: 2, tiles: [], layout: {} }),
      JSON.stringify({ version: 2, tiles: [], layout: [], extra: 1 }),
      JSON.stringify({ version: 2, tiles: [], layout: [], held: [] }),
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
    const old1 = v1([old('a'), old('b', AGE7, HIST), old('c', ENROL_Q, LINE)]);
    const r = parseDashboard(old1);
    expect(r.stored).toBe(true);
    expect(r.problem).toBeNull();
    expect(r.migrated).toBe(true);
    expect(r.dash.tiles).toEqual([tile('a'), tile('b', AGE7, HIST), tile('c', ENROL_Q, LINE)]);
    expect(r.dash.layout).toEqual([at('a', 0, 0), at('b', 3, 0), at('c', 0, 11)]);
    // a page other than the dashboard does not write it; the dashboard page writes version 3
    const { s, store } = memory(old1);
    loadDashboard(store, false);
    expect(s.value).toBe(old1);
    expect(s.writes).toBe(0);
    loadDashboard(store);
    expect(s.value).toBe(serializeDashboard(r.dash));
    expect(JSON.parse(s.value!).version).toBe(3);
    // the next change writes version 3 with the same places
    const other = memory(old1);
    addTile(other.store, 'd', ageBy(3), HIST);
    const now = JSON.parse(other.s.value!);
    expect(now.version).toBe(3);
    expect(now.tiles.map((t: Tile) => t.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(now.layout).toEqual([at('a', 0, 0), at('b', 3, 0), at('c', 0, 11), at('d', 3, 11)]);
  });

  it('single bad tiles are dropped, the others kept and written back (17 ways, all versions)', () => {
    const good = old('a');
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
      // a kind that is not a string is not an entry of another kind
      { ...good, id: 'd', kind: 3 },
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
      { ...good, id: 'j', body: ageBy(6), draw: { form: 'line', orientation: 'v' } },
      { ...good, id: 'k', body: ageBy(6), draw: { form: 'histogram', orientation: 'h' } },
      { ...good, id: 'm' },
    ];
    const last = old('n', ENROL_Q, LINE);
    // the same entries as version 3 tiles
    const three = (e: unknown) => {
      if (typeof e !== 'object' || e === null) return e;
      const { kind, ...rest } = e as Record<string, unknown>;
      return kind === 'aggregate' ? { ...rest, dataset: 'trial', view: 'chart' } : e;
    };
    for (const value of [
      v1([good, ...bad, last]),
      v2([good, ...bad, last], [at('a', 0, 0), at('n', 3, 0)]),
      v3([good, ...bad, last].map(three), [at('a', 0, 0), at('n', 3, 0)]),
    ]) {
      const r = parseDashboard(value);
      expect(ids(r.dash)).toEqual(['a', 'n']);
      expect(r.problem).toEqual({ kind: 'dropped', count: bad.length });
      const { s, store } = memory(value);
      expect(ids(loadDashboard(store).dash)).toEqual(['a', 'n']);
      expect(s.value).toBe(serializeDashboard(r.dash));
      expect(JSON.parse(s.value!).version).toBe(3);
    }
  });

  it('a version 3 tile of a known view that is not valid is dropped (12 ways)', () => {
    const t = (e: Record<string, unknown>) => ({ id: 'x', dataset: 'trial', ...e });
    const bad = [
      t({ view: 'chart', body: ARM_BY_BOR }),
      t({ view: 'chart', body: ARM_BY_BOR, draw: GROUPED, params: {} }),
      t({ view: 'km', params: { ep: 'DOR' } }),
      t({ view: 'km' }),
      t({ view: 'age', params: { width: 5 } }),
      t({ view: 'cutpoint', params: { cut: 52 } }),
      t({ view: 'cutpoint', params: { cut: 90 } }),
      t({ view: 'lollipop', params: { gene: 'ERBB2' } }),
      t({ view: 'cif', params: { cif: 'all' } }),
      t({ view: 'km', params: { ep: 'PFS' }, pinned: false }),
      { view: 'km', params: { ep: 'PFS' }, id: 'y' },
      t({ view: 'km', params: { ep: 'PFS' }, kind: 'view' }),
    ];
    const r = parseDashboard(v3([tile('a'), ...bad], []));
    expect(ids(r.dash)).toEqual(['a']);
    expect(r.problem).toEqual({ kind: 'dropped', count: bad.length });
    expect(r.dash.held).toEqual([]);
  });

  it('past the 24th tile: dropped', () => {
    const tiles = Array.from({ length: DASHBOARD_MAX + 3 }, (_, i) => tile(`t${i}`, ageBy(i + 6)));
    const r = parseDashboard(v3(tiles, []));
    expect(r.dash.tiles).toHaveLength(DASHBOARD_MAX);
    expect(r.dash.layout).toHaveLength(DASHBOARD_MAX);
    expect(r.problem).toEqual({ kind: 'dropped', count: 3 });
  });

  it('a bad place is not dropped: its tile is placed again, the others keep theirs (15 ways)', () => {
    const a = tile('a');
    const b = tile('b', AGE7, HIST);
    const h = tile('h', ENROL_Q, LINE);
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
      const r = parseDashboard(v3([a, h, b], [...good, place]));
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
    const r = parseDashboard(v3([a, h, b], [at('zz', 0, 0), ...good, at('b', 0, 40, 3, 12)]));
    expect(r.dash.layout[2]).toEqual(at('b', 0, 11, 3, 12));
  });

  it('storage that cannot be read: the default preset, unavailable, nothing thrown', () => {
    const { s, store } = memory(v3([tile('a')], [at('a', 0, 0)]));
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

describe('migration of the values phase 1 wrote (fixtures written by the old code)', () => {
  /** Each fixture was written by the dashboard.ts of an earlier version (the commit is in its
   * `source`), run on that version's own source tree: adding, moving and removing tiles and
   * applying presets as a reader would, then storing the value and that code's reading of it. */
  const fixture = (name: string) =>
    JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
  /** An old tile as version 3 reads it (a chart that is a Charts page example is the example). */
  const expected = (e: Record<string, unknown>): Tile => {
    if (e['kind'] === 'view')
      return { id: e['id'], dataset: 'trial', view: e['view'], params: e['params'] } as ViewRef;
    const ex = exampleOf(e['body'] as Body, e['draw'] as ChartTile['draw']);
    return ex
      ? { id: e['id'] as string, dataset: 'trial', view: ex, params: {} }
      : tile(e['id'] as string, e['body'] as Body, e['draw'] as ChartTile['draw']);
  };
  /** Read, write back, read again: the same dashboard, and the second write changes nothing. */
  function idempotent(rawOld: string) {
    const first = parseDashboard(rawOld);
    const written = serializeDashboard(first.dash);
    const again = parseDashboard(written);
    expect(again).toEqual({ dash: first.dash, stored: true, problem: null });
    expect(serializeDashboard(again.dash)).toBe(written);
    const { s, store } = memory(rawOld);
    loadDashboard(store);
    expect(s.value).toBe(written);
    loadDashboard(store);
    expect(s.writes).toBe(1);
    return first;
  }

  it('version 1 (5c900dc): every tile kept, in order, at the places phase 1 gave it', () => {
    const f = fixture('dashboard-v1-5c900dc');
    expect(f.errors).toEqual([]);
    const r = idempotent(f.raw);
    expect(r.problem).toBeNull();
    expect(r.dash.tiles).toEqual(f.parsed.map(expected));
    // the places: what the version 2 code made of the same value (two to a row)
    for (const rev of ['e9c7464', 'd91a891'])
      expect(r.dash.layout).toEqual(fixture(`dashboard-v2-${rev}`).v1read.parsed.layout);
    // the two Charts page examples became their views (16.1): the same chart, its own title
    expect(r.dash.tiles.find((t) => t.id === 'g-age')).toMatchObject({ view: 'age' });
    expect(r.dash.tiles.find((t) => t.id === 'g-enrol')).toMatchObject({ view: 'enrolment' });
    expect(r.dash.tiles.filter((t) => t.view === 'chart')).toHaveLength(5);
  });

  for (const rev of ['e9c7464', 'd91a891'])
    it(`version 2 (${rev}): every tile and place kept, for every preset and after changes`, () => {
      const f = fixture(`dashboard-v2-${rev}`);
      for (const k of ['efficacy', 'overview', 'patients', 'safety', 'emptied']) {
        const c = f[k];
        if (c.errors) expect(c.errors, k).toEqual([]);
        const r = idempotent(c.raw);
        expect(r.problem, k).toBeNull();
        expect(r.dash.tiles, k).toEqual(c.parsed.tiles.map(expected));
        expect(r.dash.layout, k).toEqual(c.parsed.layout);
        expect(r.dash.held, k).toEqual([]);
      }
      // the efficacy preset after changes: views, examples, a moved and resized chart
      const e = parseDashboard(f.efficacy.raw).dash;
      expect(e.tiles.map((t) => t.view)).toEqual([
        'km',
        'borbar',
        'km',
        'forest',
        'age',
        'enrolment',
        'chart',
      ]);
      expect(e.layout.find((l) => l.id === 'g-sex')).toEqual(at('g-sex', 2, 76, 4, 12));
      // a preset stored by phase 1 reads as the same preset now
      for (const id of ['overview', 'patients', 'safety'] as const)
        expect(parseDashboard(f[id].raw).dash).toEqual(presetDash(id));
    });

  it('an entry of a kind this version does not know is kept as it was, not shown', () => {
    const future = [
      { id: 'r1', dataset: 'rwd', view: 'km', params: { ep: 'OS' } },
      { id: 'r2', dataset: 'trial', view: 'swimmer', params: {} },
    ];
    const r = parseDashboard(v3([tile('a'), ...future], [at('a', 0, 0), at('r1', 3, 0)]));
    expect(ids(r.dash)).toEqual(['a']);
    expect(r.dash.held).toEqual(future);
    expect(r.problem).toBeNull();
    // the same from version 2 and version 1: another kind, or another view
    const oldFuture = [
      { id: 'o1', kind: 'cohort', view: 'km' },
      { id: 'o2', kind: 'view', view: 'swimmer', params: {} },
    ];
    for (const value of [v2([old('a'), ...oldFuture], []), v1([old('a'), oldFuture[0]])]) {
      const o = parseDashboard(value);
      expect(ids(o.dash)).toEqual(['a']);
      expect(o.dash.held).toEqual(oldFuture.slice(0, value.includes('o2') ? 2 : 1));
    }
    // written with every change, removed only on purpose (the dashboard page offers it)
    const { s, store } = memory(v3([tile('a'), ...future], []));
    expect(addTile(store, 'b', AGE7, HIST).ok).toBe(true);
    expect(JSON.parse(s.value!).held).toEqual(future);
    expect(replaceDash(store, presetDash('patients')).dash.held).toEqual(future);
    const d = dropHeld(store);
    expect(d.ok).toBe(true);
    expect('held' in JSON.parse(s.value!)).toBe(false);
    expect(dropHeld(store)).toMatchObject({ ok: false, error: 'missing' });
    // undo brings them back
    expect(undoChange(store, d.after, d.before).dash.held).toEqual(future);
    // at most 24 kept; more are dropped with the sentence
    const many = Array.from({ length: DASHBOARD_MAX + 2 }, (_, i) => ({
      ...future[0],
      id: `r${i}`,
    }));
    const m = parseDashboard(v3(many, []));
    expect(m.dash.held).toHaveLength(DASHBOARD_MAX);
    expect(m.problem).toEqual({ kind: 'dropped', count: 2 });
  });
});

describe('a value of a later version: read-only (round 2)', () => {
  const later = JSON.stringify({
    version: 4,
    tiles: [
      tile('a'),
      { id: 'r', dataset: 'rwd', view: 'km', params: { ep: 'OS' } },
      { id: 'b', dataset: 'trial', view: 'km', params: { ep: 'PFS' }, extra: 'a later key' },
    ],
    layout: [at('a', 3, 0)],
    something: 'new',
  });

  it('shows what this version can read, says nothing was dropped, never writes or removes', () => {
    const r = parseDashboard(later);
    expect(r.newer).toBe(true);
    expect(r.stored).toBe(true);
    expect(r.problem).toBeNull();
    expect(ids(r.dash)).toEqual(['a']);
    expect(r.dash.layout).toEqual([at('a', 3, 0)]);
    expect(r.dash.held).toHaveLength(2);
    const { s, store } = memory(later);
    loadDashboard(store);
    expect(s.value).toBe(later);
    expect(s.writes).toBe(0);
  });

  it('every change is refused and the value stays as it was', () => {
    const { s, store } = memory(later);
    for (const r of [
      addTile(store, 'x', AGE7, HIST),
      addSpec(store, 'y', { view: 'km', params: { ep: 'OS' } }),
      removeTile(store, 'a'),
      placeTiles(store, [at('a', 0, 0)]),
      pinTile(store, 'a', true),
      replaceDash(store, presetDash('patients')),
      dropHeld(store),
      restoreTile(store, tile('z', ageBy(9)), 0, { x: 0, y: 0, w: 3, h: 11 }),
    ])
      expect(r).toMatchObject({ ok: false, error: 'newer', newer: true });
    expect(s.value).toBe(later);
    expect(s.writes).toBe(0);
  });
});

describe('tiles and sizes', () => {
  it('a tile is a request the builder makes, valid, with a drawing it allows', () => {
    expect(tileProblem(ARM_BY_BOR, GROUPED)).toBeNull();
    expect(tileProblem(AGE_BINS, HIST)).toBeNull();
    expect(tileProblem(ENROLMENT, LINE)).toBeNull();
    expect(tileProblem({ ...ARM_BY_BOR, v: 2 }, GROUPED)).toBe('body');
    expect(tileProblem(ARM_BY_BOR, { form: 'pie', orientation: 'h' })).toBe('draw');
    expect(tileProblem(ARM_BY_BOR, { form: 'pie' })).toBe('draw');
  });

  it('sizes: the default fits the grid and is at least the minimum, for every view', () => {
    const views = [...CHARTS_VIEWS, ...ANALYSIS_VIEWS].map((v) => ({ view: v }));
    for (const t of [
      tile('a'),
      tile('b', ARM_BY_BOR, { form: 'grouped', orientation: 'h' }),
      ...views,
    ]) {
      const m = minSize(t);
      const d = defaultSize(t);
      expect(d.w).toBeGreaterThanOrEqual(m.w);
      expect(d.h).toBeGreaterThanOrEqual(m.h);
      expect(d.w).toBeLessThanOrEqual(GRID_COLS);
      expect(d.h).toBeLessThanOrEqual(GRID_MAX_H);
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
        if (t.view === 'chart') expect(tileProblem(t.body, t.draw), t.id).toBeNull();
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
      dataset: 'trial',
      view: 'km',
      params: { ep: 'PFS' },
    });
    expect(d.layout[0]).toEqual(at('overview-km-pfs', 0, 0, 6, 14));
    expect(d.tiles.slice(1).every((t) => t.view === 'chart')).toBe(true);
    expect(d.layout.slice(1).map((e) => e.y)).toEqual([14, 14, 25, 25]);
  });

  it('a preset is a copy', () => {
    const d = presetDash(DEFAULT_PRESET);
    ((d.tiles.find((t) => t.view === 'chart') as ChartTile).body['by'] as unknown[]).length = 0;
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
      // a third of the layouts with pinned tiles (the grid's static items), compacted among
      // themselves first, as the dashboard keeps them
      const pinned = new Set(n % 3 ? [] : placed.filter((_, i) => i % 3 === 0).map((e) => e.id));
      const start = pinned.size ? compact(placed, pinned) : placed;
      const mine = compact(start, pinned);
      const theirs = verticalCompactor
        .compact(
          start.map((e) => ({
            i: e.id,
            x: e.x,
            y: e.y,
            w: e.w,
            h: e.h,
            ...(pinned.has(e.id) ? { static: true } : {}),
          })),
          GRID_COLS,
        )
        .map((l) => ({ id: l.i, x: l.x, y: l.y, w: l.w, h: l.h }));
      expect(mine).toEqual(theirs);
      // a compacted layout is compacted again unchanged, also by the grid
      expect(compact(mine, pinned)).toEqual(mine);
      if (pinned.size) expect(start).toEqual(mine);
      mine.forEach((e, i) => mine.slice(i + 1).forEach((f) => expect(overlaps(e, f)).toBe(false)));
    }
  });

  it('arrange keeps good places, places the rest at the first free place, compacted', () => {
    const tiles = [tile('a'), tile('b', AGE7), tile('c', ENROL_Q)];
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
    const r = addTile(store, 'a', ageBy(3), HIST);
    expect(r).toMatchObject({ ok: true, stored: true, before: null });
    expect(ids(r.dash)).toEqual([...ids(DEFAULT), 'a']);
    expect(r.after).toBe(s.value);
    expect(JSON.parse(s.value!).version).toBe(DASHBOARD_VERSION);
    // the default preset's charts are on the dashboard for a reader who never opened it
    const first = DEFAULT.tiles.find((t) => t.view === 'chart') as ChartTile;
    expect(addTile(memory().store, 'x', first.body, first.draw)).toMatchObject({
      ok: false,
      error: 'duplicate',
    });
  });

  it('add at the end and the first free place, the drawing normalized; remove compacts', () => {
    const { s, store } = memory(v3([], []));
    let r = addTile(store, 'a', ARM_BY_BOR, { form: 'pie', orientation: 'h' });
    expect(r.ok).toBe(true);
    expect(r.dash.tiles).toEqual([tile('a', ARM_BY_BOR, { form: 'pie', orientation: 'v' })]);
    r = addTile(store, 'b', AGE7, HIST);
    r = addTile(store, 'c', ENROL_Q, LINE);
    expect(ids(r.dash)).toEqual(['a', 'b', 'c']);
    expect(r.dash.layout).toEqual([at('a', 0, 0), at('b', 3, 0), at('c', 0, 11)]);
    r = removeTile(store, 'a');
    expect(ids(r.dash)).toEqual(['b', 'c']);
    expect(r.dash.layout).toEqual([at('b', 3, 0), at('c', 0, 0)]);
    expect(s.value).toBe(serializeDashboard(r.dash));
    expect(removeTile(store, 'a')).toMatchObject({ ok: false, error: 'missing' });
  });

  it('the same chart only once (canonical request and normalized drawing)', () => {
    const { s, store } = memory(v3([], []));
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
    const r = parseDashboard(v3([tile('x'), tile('y')], []));
    expect(ids(r.dash)).toEqual(['x']);
  });

  it('16.1: the Charts page’s examples are views; the same chart from the builder is the same', () => {
    const { s, store } = memory(v3([], []));
    const r = addSpec(store, 'e1', { view: 'age', params: {} });
    expect(r.ok).toBe(true);
    expect(JSON.parse(s.value!).tiles).toEqual([
      { id: 'e1', dataset: 'trial', view: 'age', params: {} },
    ]);
    // the builder's chart with the same request and drawing is that tile
    expect(find(r.dash.tiles, AGE_BINS, HIST)!.id).toBe('e1');
    expect(addTile(store, 'b1', AGE_BINS, HIST)).toMatchObject({ ok: false, error: 'duplicate' });
    // a chart added from the builder that is an example is stored as the example
    const b = addTile(store, 'b2', ENROLMENT, LINE);
    expect(b.dash.tiles[1]).toEqual({ id: 'b2', dataset: 'trial', view: 'enrolment', params: {} });
    expect(addSpec(store, 'e2', { view: 'enrolment', params: {} })).toMatchObject({
      ok: false,
      error: 'duplicate',
    });
    // another width is another chart, with its title from its request
    expect(addTile(store, 'b3', ageBy(10), HIST).dash.tiles[2]).toEqual(
      tile('b3', ageBy(10), HIST),
    );
    // a stored chart that is an example reads as the example
    expect(parseDashboard(v3([tile('z', AGE_BINS, HIST)], [])).dash.tiles).toEqual([
      { id: 'z', dataset: 'trial', view: 'age', params: {} },
    ]);
  });

  it('at most 24, the default preset’s tiles counted: the 25th is refused, nothing changes', () => {
    const { s, store } = memory(
      v3(
        Array.from({ length: DASHBOARD_MAX }, (_, i) => tile(`t${i}`, ageBy(i + 6))),
        [],
      ),
    );
    const before = s.value;
    expect(addTile(store, 'z', ARM_BY_BOR, GROUPED)).toMatchObject({ ok: false, error: 'full' });
    expect(addSpec(store, 'k', { view: 'km', params: { ep: 'OS' } })).toMatchObject({
      ok: false,
      error: 'full',
    });
    expect(s.value).toBe(before);
    // never opened: the default preset's tiles take room too
    const fresh = memory();
    for (let i = 0; i < DASHBOARD_MAX - DEFAULT.tiles.length; i++)
      expect(addTile(fresh.store, `n${i}`, ageBy(i + 6), GROUPED).ok).toBe(true);
    expect(addTile(fresh.store, 'z', ARM_BY_BOR, GROUPED)).toMatchObject({
      ok: false,
      error: 'full',
    });
  });

  it('an invalid request, drawing or view is refused', () => {
    const { store } = memory(v3([], []));
    expect(addTile(store, 'a', { ...ARM_BY_BOR, where: {} }, GROUPED)).toMatchObject({
      ok: false,
      error: 'invalid',
    });
    addTile(store, 'a', ARM_BY_BOR, GROUPED);
    expect(addTile(store, 'a', AGE7, GROUPED)).toMatchObject({ ok: false, error: 'invalid' });
    expect(
      addSpec(store, 'k', { view: 'km', params: { ep: 'DOR' } } as unknown as Parameters<
        typeof addSpec
      >[2]),
    ).toMatchObject({ ok: false, error: 'invalid' });
  });

  it('storage full or unavailable: the change fails, nothing changes', () => {
    const { s, store } = memory(v3([tile('a')], []));
    const before = s.value;
    s.fail = 'quota';
    const full = addTile(store, 'b', AGE7, GROUPED);
    expect(full).toMatchObject({ ok: false, error: 'quota' });
    // the dashboard handed back is the stored one, unchanged
    expect(ids(full.dash)).toEqual(['a']);
    s.fail = 'set';
    expect(addTile(store, 'b', AGE7, GROUPED)).toMatchObject({
      ok: false,
      error: 'unavailable',
    });
    const gone = removeTile(store, 'a');
    expect(gone).toMatchObject({ ok: false, error: 'unavailable' });
    expect(ids(gone.dash)).toEqual(['a']);
    expect(placeTiles(store, [at('a', 3, 0)])).toMatchObject({ ok: false, error: 'unavailable' });
    expect(pinTile(store, 'a', true)).toMatchObject({ ok: false, error: 'unavailable' });
    s.fail = 'get';
    expect(addTile(store, 'b', AGE7, GROUPED)).toMatchObject({
      ok: false,
      error: 'unavailable',
    });
    expect(s.value).toBe(before);
  });

  it('another tab writes in between: its change is kept', () => {
    const { s, store } = memory(v3([], []));
    addTile(store, 'a', ARM_BY_BOR, GROUPED);
    // the other tab adds b
    const d = parseDashboard(s.value).dash;
    const tiles = [...d.tiles, tile('b', AGE7)];
    s.value = serializeDashboard({ tiles, layout: arrange(tiles, d.layout), held: [] });
    const r = addTile(store, 'c', ENROL_Q, LINE);
    expect(ids(r.dash)).toEqual(['a', 'b', 'c']);
    // the other tab removes a; removing it here says so and keeps the rest
    const e = parseDashboard(s.value).dash;
    s.value = serializeDashboard({
      tiles: e.tiles.filter((t) => t.id !== 'a'),
      layout: e.layout.filter((l) => l.id !== 'a'),
      held: [],
    });
    expect(removeTile(store, 'a')).toMatchObject({ ok: false, error: 'missing' });
    expect(ids(parseDashboard(s.value).dash)).toEqual(['b', 'c']);
  });

  it('places from the grid: kept; a tile added elsewhere meanwhile is placed after them', () => {
    const { s, store } = memory(v3([tile('a'), tile('b', AGE7)], []));
    // this page moved b to the top, full width; another tab added c in the meantime
    const d = parseDashboard(s.value).dash;
    const c = tile('c', ENROL_Q, LINE);
    s.value = serializeDashboard({
      tiles: [...d.tiles, c],
      layout: arrange([...d.tiles, c], d.layout),
      held: [],
    });
    const r = placeTiles(store, [at('a', 0, 11), at('b', 0, 0, 6, 11)]);
    expect(r.ok).toBe(true);
    expect(r.dash.layout).toEqual([at('a', 0, 11), at('b', 0, 0, 6, 11), at('c', 3, 11)]);
    // one removed elsewhere stays removed; a place under the minimum is not taken
    s.value = serializeDashboard({ tiles: [tile('a')], layout: [at('a', 0, 0)], held: [] });
    expect(placeTiles(store, [at('a', 0, 0, 1, 1), at('b', 3, 0)]).dash).toEqual({
      tiles: [tile('a')],
      layout: [at('a', 0, 0)],
      held: [],
    });
    // the same places again: nothing written
    const writes = s.writes;
    expect(placeTiles(store, [at('a', 0, 0)]).ok).toBe(true);
    expect(s.writes).toBe(writes);
  });

  it('a removed tile comes back at its index and place; the tiles there move down', () => {
    const a = tile('a');
    const b = tile('b', AGE7);
    const c = tile('c', ENROL_Q);
    const { store } = memory(v3([a, b, c], [at('a', 0, 0), at('b', 3, 0), at('c', 0, 11)]));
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
    const old2 = v2([old('a')], [at('a', 1, 0)]);
    const { s, store } = memory(old2);
    const r = replaceDash(store, presetDash('patients'));
    expect(ids(r.dash)).toEqual(ids(presetDash('patients')));
    expect(r.before).toBe(old2);
    const u = undoChange(store, r.after, r.before);
    expect(u.ok).toBe(true);
    // the value of version 2 itself is put back, and read as version 3
    expect(s.value).toBe(old2);
    expect(u.dash).toEqual(parseDashboard(old2).dash);
    expect(u.dash.tiles).toEqual([tile('a')]);
  });

  it('undo back to "never changed" removes the value; a later change elsewhere is kept', () => {
    const { s, store } = memory();
    const r = replaceDash(store, presetDash(DEFAULT_PRESET));
    expect(r.before).toBeNull();
    expect(undoChange(store, r.after, r.before)).toMatchObject({ ok: true, stored: false });
    expect(s.value).toBeNull();
    // the other tab changed it after the change: the undo does not overwrite it
    const p = replaceDash(store, presetDash('safety'));
    const other = v3([tile('z')], [at('z', 0, 0)]);
    s.value = other;
    expect(undoChange(store, p.after, p.before)).toMatchObject({ ok: false, error: 'changed' });
    expect(s.value).toBe(other);
  });

  it('the stored tile is a copy', () => {
    const { store } = memory(v3([], []));
    const body = structuredClone(AGE7);
    const r = addTile(store, 'a', body, GROUPED);
    (body['by'] as { bins: { width: number } }[])[0]!.bins.width = 99;
    expect(
      ((r.dash.tiles[0] as ChartTile).body['by'] as { bins: { width: number } }[])[0]!.bins.width,
    ).toBe(7);
  });

  it('a write reports what the stored value had wrong (the read alone does not clean)', () => {
    const value = v3([tile('a'), { ...tile('x'), view: 'chart', draw: null }], [at('a', 0, 0)]);
    const { s, store } = memory(value);
    // a page other than the dashboard reads without writing back
    expect(loadDashboard(store, false).problem).toEqual({ kind: 'dropped', count: 1 });
    expect(s.value).toBe(value);
    // adding keeps the good tiles and says how many went
    const r = addTile(store, 'b', AGE7, GROUPED);
    expect(r).toMatchObject({ ok: true, problem: { kind: 'dropped', count: 1 } });
    expect(ids(parseDashboard(s.value).dash)).toEqual(['a', 'b']);
    // a whole value that cannot be read: the default preset with the new tile
    const broken = memory('{');
    const b = addTile(broken.store, 'b', AGE7, GROUPED);
    expect(b).toMatchObject({ ok: true, problem: { kind: 'discarded' } });
    expect(ids(b.dash)).toEqual([...ids(DEFAULT), 'b']);
    // nothing wrong: no problem
    expect(addTile(memory().store, 'b', AGE7, GROUPED).problem).toBeNull();
  });

  it('the stored value has the layout in the tiles’ order and nothing else', () => {
    const d = presetDash('safety');
    expect(JSON.parse(serializeDashboard(d))).toEqual({
      version: 3,
      tiles: d.tiles,
      layout: d.layout,
    });
    // extra keys on a layout entry (the grid adds `moved`) are not written
    const moved = { ...d, layout: d.layout.map((e) => ({ ...e, moved: false, static: false })) };
    expect(serializeDashboard(moved)).toBe(raw(d));
  });
});

describe('pinned tiles', () => {
  const four = () =>
    memory(
      v3(
        [tile('a'), tile('b', AGE7), tile('c', ENROL_Q), tile('d', ageBy(8))],
        [at('a', 0, 0), at('b', 3, 0), at('c', 0, 11), at('d', 3, 11)],
      ),
    );

  it('a tile pinned goes to the top left, keeps its size; the others move down around it', () => {
    const { s, store } = four();
    let r = pinTile(store, 'd', true);
    expect(r.ok).toBe(true);
    expect(r.dash.tiles.find((t) => t.id === 'd')).toEqual({
      ...tile('d', ageBy(8)),
      pinned: true,
    });
    expect(JSON.parse(s.value!).tiles[3]).toEqual({ ...tile('d', ageBy(8)), pinned: true });
    // d at the top left; a moved down under it, b stays beside it
    expect(r.dash.layout).toEqual([at('a', 0, 11), at('b', 3, 0), at('c', 0, 22), at('d', 0, 0)]);
    // a second pinned tile takes the next free place among the pinned: beside d
    r = pinTile(store, 'c', true);
    expect(r.dash.layout).toEqual([at('a', 0, 11), at('b', 3, 11), at('c', 3, 0), at('d', 0, 0)]);
    // pinning it again changes nothing
    const writes = s.writes;
    expect(pinTile(store, 'c', true).ok).toBe(true);
    expect(s.writes).toBe(writes);
    // unpinned, it stays where it is
    r = pinTile(store, 'c', false);
    expect(r.dash.tiles.find((t) => t.id === 'c')).toEqual(tile('c', ENROL_Q));
    expect(r.dash.layout.find((e) => e.id === 'c')).toEqual(at('c', 3, 0));
    expect(pinTile(store, 'zz', true)).toMatchObject({ ok: false, error: 'missing' });
  });

  it('pinned tiles stay at the top through removes, places, adds and reading', () => {
    const { store } = four();
    pinTile(store, 'c', true);
    // a full-width tile placed at the top by the grid goes under the pinned tile
    let r = placeTiles(store, [
      at('a', 0, 0, 6, 11),
      at('b', 3, 11),
      at('c', 0, 0),
      at('d', 0, 22),
    ]);
    expect(r.dash.layout.find((e) => e.id === 'c')).toEqual(at('c', 0, 0));
    expect(r.dash.layout.find((e) => e.id === 'a')!.y).toBe(11);
    // removing the tile above leaves the pinned one where it is (it is already at the top)
    r = removeTile(store, 'a');
    expect(r.dash.layout.find((e) => e.id === 'c')).toEqual(at('c', 0, 0));
    // a new tile goes to the first free place, the pinned one where it was
    r = addTile(store, 'e', ageBy(9), HIST);
    expect(r.dash.layout).toEqual([at('b', 3, 0), at('c', 0, 0), at('d', 0, 11), at('e', 3, 11)]);
    // a pinned tile stored under another stays where it is on reading (the grid's static item)
    const odd = parseDashboard(
      v3([tile('x'), { ...tile('y', AGE7), pinned: true }], [at('x', 0, 0, 6, 11), at('y', 0, 11)]),
    );
    expect(odd.dash.layout).toEqual([at('x', 0, 0, 6, 11), at('y', 0, 11)]);
    // a pinned tile without a place goes to the top left, among the pinned, with no gap beside
    const lost = parseDashboard(
      v3(
        [tile('a'), { ...tile('b', AGE7), pinned: true }, { ...tile('c', ENROL_Q), pinned: true }],
        [],
      ),
    );
    expect(lost.dash.layout).toEqual([at('a', 0, 11), at('b', 0, 0), at('c', 3, 0)]);
    // a removed tile is not put back over a pinned one: it goes to the first free place
    const { store: st } = memory(v3([tile('p'), tile('q', AGE7)], [at('p', 0, 0), at('q', 3, 0)]));
    removeTile(st, 'q');
    pinTile(st, 'p', true);
    placeTiles(st, [at('p', 0, 0, 6, 11)]);
    const back = restoreTile(st, tile('q', AGE7), 1, { x: 3, y: 0, w: 3, h: 11 });
    expect(back.dash.layout).toEqual([at('p', 0, 0, 6, 11), at('q', 0, 11)]);
  });
});

describe('pinned tiles: unpinning and removing (round 2)', () => {
  it('unpinning one of two leaves both where they are (M2)', () => {
    const forest = { id: 'f', dataset: 'trial', view: 'forest', params: { ep: 'PFS' } } as const;
    const km = { id: 'k', dataset: 'trial', view: 'km', params: { ep: 'PFS' } } as const;
    const { store } = memory(v3([forest, km, tile('a')], []));
    pinTile(store, 'f', true);
    let r = pinTile(store, 'k', true);
    const before = r.dash.layout;
    expect(before.find((e) => e.id === 'f')).toEqual(at('f', 0, 0, 6, 26));
    expect(before.find((e) => e.id === 'k')).toEqual(at('k', 0, 26, 4, 14));
    r = pinTile(store, 'f', false);
    // the forest plot stays at the top, the KM tile stays under it, still pinned
    expect(r.dash.layout.find((e) => e.id === 'f')).toEqual(at('f', 0, 0, 6, 26));
    expect(r.dash.layout.find((e) => e.id === 'k')).toEqual(at('k', 0, 26, 4, 14));
    // the same the other way round
    pinTile(store, 'f', true);
    r = pinTile(store, 'k', false);
    expect(r.dash.layout.find((e) => e.id === 'f')).toEqual(at('f', 0, 0, 6, 26));
    expect(r.dash.layout.find((e) => e.id === 'k')).toEqual(at('k', 0, 26, 4, 14));
  });

  it('removing a pinned tile: the other pinned tiles close up at the top', () => {
    const { store } = memory(v3([tile('a'), tile('b', AGE7), tile('c', ENROL_Q)], []));
    pinTile(store, 'a', true);
    pinTile(store, 'b', true);
    let r = placeTiles(store, [at('a', 0, 0, 6, 11), at('b', 0, 11), at('c', 3, 11)]);
    expect(r.dash.layout).toEqual([at('a', 0, 0, 6, 11), at('b', 0, 11), at('c', 3, 11)]);
    r = removeTile(store, 'a');
    expect(r.dash.layout).toEqual([at('b', 0, 0), at('c', 3, 0)]);
  });
});

describe('the fixed views', () => {
  const view = (id: string, v: string, params: unknown) => ({ id, kind: 'view', view: v, params });
  const view3 = (id: string, v: string, params: unknown) => ({
    id,
    dataset: 'trial',
    view: v,
    params,
  });
  /** Phase 1's four views, as version 2 stored them. */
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
  const as3 = (e: (typeof GOOD)[number]) => view3(e.id, e.view, e.params);
  /** Every view of version 3 with each of its parameters. */
  const EVERY = [
    view3('n1', 'age', {}),
    view3('n2', 'enrolment', {}),
    view3('n3', 'tte', { ep: 'PFS' }),
    view3('n4', 'tte', { ep: 'OS' }),
    view3('n5', 'response', {}),
    view3('n6', 'flow', {}),
    ...['pfs', 'pd', 'ae', 'other'].map((c) => view3(`c-${c}`, 'cif', { cif: c })),
    ...[20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80].map((c) =>
      view3(`u${c}`, 'cutpoint', { cut: c }),
    ),
    view3('n7', 'oncoprint', {}),
    ...['KRAS', 'NRAS', 'BRAF', 'APC', 'TP53', 'PIK3CA', 'SMAD4', 'FBXW7'].map((g) =>
      view3(`l-${g}`, 'lollipop', { gene: g }),
    ),
  ];

  it('phase 1’s views are read, their places checked against their own minimum', () => {
    const r = parseDashboard(v2([old('agg'), ...GOOD], []));
    expect(r.problem).toBeNull();
    expect(r.dash.tiles).toEqual([tile('agg'), ...GOOD.map(as3)]);
    for (const t of r.dash.tiles) {
      const e = r.dash.layout.find((l) => l.id === t.id)!;
      expect(placeFits(t, e), t.id).toBe(true);
    }
    expect(minSize({ view: 'km' })).toEqual({ w: 4, h: 14 });
    expect(minSize({ view: 'forest' })).toEqual({ w: 6, h: 26 });
    expect(minSize({ view: 'borbar' })).toEqual({ w: 3, h: 10 });
    expect(minSize({ view: 'aebutterfly' })).toEqual({ w: 6, h: 17 });
    // a KM tile three columns wide is under its minimum: placed again at its own size
    const narrow = parseDashboard(v2([GOOD[0]], [at('k1', 0, 0, 3, 14)]));
    expect(narrow.dash.layout).toEqual([at('k1', 0, 0, 4, 14)]);
  });

  it('every view of version 3 with every parameter is read (the closed sets)', () => {
    const tiles = [...GOOD.map(as3), ...EVERY].slice(0, DASHBOARD_MAX);
    const rest = [...GOOD.map(as3), ...EVERY].slice(DASHBOARD_MAX);
    for (const list of [tiles, rest]) {
      const r = parseDashboard(v3(list, []));
      expect(r.problem).toBeNull();
      expect(r.dash.tiles).toEqual(list);
      for (const t of list) expect(viewParams(t.view, t.params), t.id).toEqual(t.params);
    }
  });

  it('another parameter or value drops the tile with the sentence (11 ways)', () => {
    const bad = [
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
    expect(r.dash.held).toEqual([]);
    expect(viewParams('km', { ep: 'PFS' })).toEqual({ ep: 'PFS' });
    expect(viewParams('nope', { ep: 'PFS' })).toBeNull();
  });

  it('a view tile is added, found by view and parameters, removed and put back like a chart', () => {
    const value = v3([tile('a'), ...GOOD.slice(0, 2).map(as3)], []);
    const { store } = memory(value);
    const dash = parseDashboard(value).dash;
    expect(findView(dash.tiles, { view: 'km', params: { ep: 'OS' } })!.id).toBe('k2');
    expect(findView(dash.tiles, { view: 'forest', params: { ep: 'OS' } })).toBeNull();
    const place = dash.layout.find((e) => e.id === 'k1')!;
    removeTile(store, 'k1');
    const k1 = parseDashboard(value).dash.tiles[1] as ViewRef;
    const r = restoreTile(store, k1, 1, place);
    expect(r.ok).toBe(true);
    expect(r.dash.tiles[1]).toEqual(as3(GOOD[0]!));
    expect(r.dash.layout.find((e) => e.id === 'k1')).toEqual(place);
    expect(restoreTile(store, { ...k1, id: 'k9' }, 0, place)).toMatchObject({
      ok: false,
      error: 'duplicate',
    });
    // a chart is never confused with a view
    expect(find(r.dash.tiles, ARM_BY_BOR, GROUPED)!.id).toBe('a');
    // added: at the first free place at its own size
    const c = addSpec(store, 'cut', { view: 'cutpoint', params: { cut: 65 } });
    expect(c.dash.tiles.at(-1)).toEqual(view3('cut', 'cutpoint', { cut: 65 }));
    expect(c.dash.layout.at(-1)).toMatchObject(minSize({ view: 'cutpoint' }));
    expect(addSpec(store, 'cut2', { view: 'cutpoint', params: { cut: 65 } })).toMatchObject({
      ok: false,
      error: 'duplicate',
    });
    expect(addSpec(store, 'cut3', { view: 'cutpoint', params: { cut: 70 } }).ok).toBe(true);
  });
});

describe('the cohort’s tiles (Step 44b, D85): dataset `rwd`, still version 3', () => {
  const rwd = (id: string, view: string, params: unknown, pinned = false) => ({
    id,
    dataset: 'rwd',
    view,
    params,
    ...(pinned ? { pinned: true } : {}),
  });
  /** Every cohort view with each of its parameters (the splits: none and two of them). */
  const EVERY = [
    rwd('o1', 'rwSurvival', {}),
    rwd('o2', 'rwCancers', {}),
    rwd('o3', 'rwYears', {}),
    rwd('o4', 'rwCompleteness', {}),
    rwd('d1', 'rwAge', {}),
    rwd('d2', 'rwStage', {}),
    rwd('d3', 'rwEcog', {}),
    rwd('d4', 'rwMarkers', {}),
    rwd('d5', 'rwTesting', {}),
    ...RWD_CANCERS.map((c) => rwd(`f-${c}`, 'rwFlow', { cancer: c })),
    ...(['rwos', 'rwttnt'] as const).flatMap((ep) =>
      [null, 'ADSL.SEX', 'ADSL.EGFR'].map((by) => rwd(`k-${ep}-${by}`, 'rwKm', { ep, by })),
    ),
    rwd('c0', 'rwCif', { by: null, cause: 'nextLine' }),
    rwd('c1', 'rwCif', { by: 'ADSL.SEX', cause: 'nextLine' }),
  ];
  const MORE = [
    rwd('c2', 'rwCif', { by: 'ADSL.SEX', cause: 'death' }),
    rwd('c3', 'rwCif', { by: 'ADSL.CANCTYPE', cause: 'death' }),
  ];

  it('the constants are the engine’s own lists (the trial’s pages carry none of its code)', () => {
    expect([...RWD_CANCERS]).toEqual([...CANCERS]);
    expect([...RWD_SPLITS]).toEqual(SPLIT_FIELDS.map((f) => f.id));
    expect([...RWD_CAUSES].sort()).toEqual(Object.keys(CAUSE).sort());
    expect(DASHBOARD_VERSION).toBe(3);
  });

  it('every cohort view with every parameter is read; sizes fit the grid', () => {
    for (const list of [EVERY.slice(0, DASHBOARD_MAX), [...EVERY.slice(DASHBOARD_MAX), ...MORE]]) {
      const r = parseDashboard(v3(list, []));
      expect(r.problem).toBeNull();
      expect(r.dash.tiles).toEqual(list);
      expect(r.dash.held).toEqual([]);
      for (const t of list) expect(cohortParams(t.view, t.params), t.id).toEqual(t.params);
    }
    for (const v of COHORT_VIEWS) {
      const m = minSize({ view: v });
      expect(m.w).toBeGreaterThanOrEqual(3);
      expect(m.w).toBeLessThanOrEqual(GRID_COLS);
      expect(defaultSize({ view: v })).toEqual(m);
    }
  });

  it('a cohort view with another key, parameter or value is dropped with the sentence (12 ways + a duplicate)', () => {
    const bad = [
      rwd('x1', 'rwFlow', { cancer: 'COLON' }),
      rwd('x2', 'rwFlow', {}),
      rwd('x3', 'rwKm', { ep: 'os', by: null }),
      rwd('x4', 'rwKm', { ep: 'rwos' }),
      rwd('x5', 'rwKm', { ep: 'rwos', by: 'ADSL.AGE' }),
      rwd('x6', 'rwCif', { by: null, cause: 'death' }),
      rwd('x7', 'rwCif', { by: 'ADSL.SEX', cause: 'other' }),
      rwd('x8', 'rwAge', { by: null }),
      { ...rwd('x9', 'rwEcog', {}), extra: 1 },
      { ...rwd('x10', 'rwMarkers', {}), pinned: 'yes' },
      { ...rwd('x11', 'rwYears', {}), pinned: false },
      { id: 'x12', dataset: 'rwd', view: 'rwStage' },
    ];
    const r = parseDashboard(v3([rwd('a', 'rwAge', {}), ...bad], []));
    expect(ids(r.dash)).toEqual(['a']);
    expect(r.problem).toEqual({ kind: 'dropped', count: bad.length });
    expect(r.dash.held).toEqual([]);
    // each on its own, with nothing it could duplicate: dropped for its own fault
    for (const e of bad) {
      const one = parseDashboard(v3([e], []));
      expect(one.dash.tiles, e.id).toEqual([]);
      expect(one.problem, e.id).toEqual({ kind: 'dropped', count: 1 });
    }
    // the same view with the same parameters twice: the first is kept
    const dup = parseDashboard(v3([rwd('a', 'rwAge', {}), rwd('b', 'rwAge', {}, true)], []));
    expect(ids(dup.dash)).toEqual(['a']);
    expect(dup.problem).toEqual({ kind: 'dropped', count: 1 });
  });

  it('another dataset, or a view its dataset does not have, is held as before', () => {
    const later = [
      { id: 'h1', dataset: 'registry', view: 'km', params: {} },
      { id: 'h2', dataset: 'rwd', view: 'chart', body: ARM_BY_BOR, draw: GROUPED },
      { id: 'h3', dataset: 'rwd', view: 'km', params: { ep: 'OS' } },
      { id: 'h4', dataset: 'trial', view: 'rwKm', params: { ep: 'rwos', by: null } },
    ];
    const r = parseDashboard(v3([tile('a'), rwd('b', 'rwAge', {}), ...later], []));
    expect(ids(r.dash)).toEqual(['a', 'b']);
    expect(r.dash.held).toEqual(later);
    expect(r.problem).toBeNull();
  });

  it('both datasets in one value: read, written and read again the same (idempotent)', () => {
    const value = v3(
      [tile('a'), rwd('b', 'rwKm', { ep: 'rwos', by: 'ADSL.SEX' }, true), rwd('c', 'rwAge', {})],
      [at('a', 0, 20), at('b', 0, 0, 4, 15), at('c', 3, 20, 3, 11)],
    );
    const first = parseDashboard(value);
    expect(first.problem).toBeNull();
    expect(first.migrated).toBeUndefined();
    const written = serializeDashboard(first.dash);
    expect(parseDashboard(written)).toEqual({ dash: first.dash, stored: true, problem: null });
    expect(serializeDashboard(parseDashboard(written).dash)).toBe(written);
    const { s, store } = memory(written);
    loadDashboard(store);
    loadDashboard(store);
    expect(s.writes).toBe(0);
    expect(JSON.parse(written).version).toBe(3);
    expect(JSON.parse(written).tiles[1]).toEqual(
      rwd('b', 'rwKm', { ep: 'rwos', by: 'ADSL.SEX' }, true),
    );
  });

  it('Step 43 held the cohort’s tiles: now read as tiles, written back once, idempotent', () => {
    const held = [
      rwd('r1', 'rwSurvival', {}),
      { id: 'o1', kind: 'cohort', view: 'km' },
      rwd('r2', 'rwFlow', { cancer: 'COLON' }),
      { id: 'h3', dataset: 'rwd', view: 'km', params: { ep: 'OS' } },
      rwd('r3', 'rwKm', { ep: 'rwttnt', by: null }),
    ];
    const value = v3([tile('a')], [at('a', 0, 0)], held);
    const r = parseDashboard(value);
    expect(ids(r.dash)).toEqual(['a', 'r1', 'r3']);
    // a kind this version knows that is not valid: dropped with the sentence; others stay held
    expect(r.problem).toEqual({ kind: 'dropped', count: 1 });
    expect(r.dash.held).toEqual([held[1], held[3]]);
    for (const t of r.dash.tiles) {
      const e = r.dash.layout.find((l) => l.id === t.id)!;
      expect(placeFits(t, e), t.id).toBe(true);
    }
    // the dashboard page writes it back once; the other pages leave it
    const other = memory(value);
    loadDashboard(other.store, false);
    expect(other.s.value).toBe(value);
    const { s, store } = memory(value);
    loadDashboard(store);
    expect(s.writes).toBe(1);
    const again = parseDashboard(s.value);
    expect(again.dash).toEqual(r.dash);
    expect(again.problem).toBeNull();
    loadDashboard(store);
    expect(s.writes).toBe(1);
  });

  it('a held cohort tile stays held while the dashboard is full; its id or content taken: dropped', () => {
    const full = Array.from({ length: DASHBOARD_MAX }, (_, i) => tile(`t${i}`, ageBy(i + 7)));
    const h = rwd('r1', 'rwAge', {});
    const r = parseDashboard(v3(full, [], [h]));
    expect(r.dash.tiles).toHaveLength(DASHBOARD_MAX);
    expect(r.dash.held).toEqual([h]);
    expect(r.problem).toBeNull();
    const clash = parseDashboard(
      v3([rwd('r1', 'rwYears', {}), rwd('x', 'rwAge', {})], [], [h, rwd('r9', 'rwAge', {})]),
    );
    expect(ids(clash.dash)).toEqual(['r1', 'x']);
    expect(clash.dash.held).toEqual([]);
    expect(clash.problem).toEqual({ kind: 'dropped', count: 2 });
  });

  it('added, found by view and parameters, counted in the 24, removed, put back, pinned', () => {
    const { store } = memory(v3([tile('a')], []));
    const spec = { dataset: 'rwd', view: 'rwKm', params: { ep: 'rwos', by: 'ADSL.SEX' } } as const;
    const r = addSpec(store, 'k', spec);
    expect(r.ok).toBe(true);
    expect(r.dash.tiles.at(-1)).toEqual(rwd('k', 'rwKm', spec.params));
    expect(r.dash.layout.at(-1)).toMatchObject(minSize({ view: 'rwKm' }));
    expect(findSpec(r.dash.tiles, spec)!.id).toBe('k');
    expect(addSpec(store, 'k2', spec)).toMatchObject({ ok: false, error: 'duplicate' });
    // another split or endpoint is another tile
    expect(addSpec(store, 'k3', { ...spec, params: { ep: 'rwos', by: null } }).ok).toBe(true);
    expect(addSpec(store, 'k4', { ...spec, params: { ep: 'rwttnt', by: 'ADSL.SEX' } }).ok).toBe(
      true,
    );
    // not valid: refused
    expect(
      addSpec(store, 'k5', {
        dataset: 'rwd',
        view: 'rwCif',
        params: { by: null, cause: 'death' },
      }),
    ).toMatchObject({ ok: false, error: 'invalid' });
    // never confused with the trial's views
    expect(findView(r.dash.tiles, { view: 'km', params: { ep: 'OS' } })).toBeNull();
    // pinned like any tile
    const p = pinTile(store, 'k', true);
    expect(p.dash.tiles.find((t) => t.id === 'k')!.pinned).toBe(true);
    expect(p.dash.layout.find((e) => e.id === 'k')).toMatchObject({ x: 0, y: 0 });
    // removed and put back pinned
    const place = p.dash.layout.find((e) => e.id === 'k')!;
    const before = p.dash.tiles.find((t) => t.id === 'k')!;
    removeTile(store, 'k');
    const back = restoreTile(store, before, 1, place);
    expect(back.ok).toBe(true);
    expect(back.dash.tiles.find((t) => t.id === 'k')).toEqual(before);
    // the 24 count both datasets
    const full = memory(
      v3(
        Array.from({ length: DASHBOARD_MAX }, (_, i) => tile(`t${i}`, ageBy(i + 7))),
        [],
      ),
    );
    expect(addSpec(full.store, 'z', { dataset: 'rwd', view: 'rwAge', params: {} })).toMatchObject({
      ok: false,
      error: 'full',
    });
  });

  it('group isolation: no tile keeps a group; each dataset counts its own current group', () => {
    const { s, store } = memory(null);
    addSpec(store, 'r', { dataset: 'rwd', view: 'rwFlow', params: { cancer: 'RCC' } });
    addSpec(store, 'k', { view: 'km', params: { ep: 'OS' } });
    expect(s.value).not.toMatch(/"group"|"where"|"population"|cl-group|cl-rwd-group/);
    expect(Object.keys(JSON.parse(s.value!))).toEqual(['version', 'tiles', 'layout']);
  });

  it('a preset or a reset keeps the held entries and drops the cohort’s tiles like any other', () => {
    const { store } = memory(v3([rwd('a', 'rwAge', {})], [], [{ id: 'h', dataset: 'x' }]));
    const r = replaceDash(store, presetDash(DEFAULT_PRESET));
    expect(r.dash.tiles.some((t) => t.dataset === 'rwd')).toBe(false);
    expect(r.dash.held).toEqual([{ id: 'h', dataset: 'x' }]);
    expect(isCohort({ view: 'rwAge' })).toBe(true);
    expect(isCohort({ view: 'km' })).toBe(false);
  });
});
