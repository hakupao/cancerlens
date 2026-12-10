import { describe, expect, it } from 'vitest';
import {
  compact,
  GRID_COLS,
  GRID_MAX_H,
  minSize,
  overlaps,
  presetDash,
  type Entry,
  type Tile,
} from '../builder/dashboard.ts';
import { PRESET_IDS } from '../builder/presets.ts';
import { AGE_BINS } from '../pages/requests.ts';
import {
  freeColumns,
  readingOrder,
  step as stepOrPinned,
  STEPS,
  where,
  type Step,
} from './arrange.ts';

const tile = (id: string): Tile => ({
  id,
  dataset: 'trial',
  view: 'chart',
  body: AGE_BINS,
  draw: { form: 'histogram', orientation: 'v' },
});
/** A step without pinned tiles (never 'pinned'). */
function step(layout: readonly Entry[], t: Tile, s: Step): Entry[] | null {
  const r = stepOrPinned(layout, t, s);
  if (r === 'pinned') throw new Error('pinned');
  return r;
}
const at = (id: string, x: number, y: number, w = 3, h = 11): Entry => ({ id, x, y, w, h });
const T = { a: tile('a'), b: tile('b'), c: tile('c'), d: tile('d') };
/** Two by two: a b / c d. */
const GRID = [at('a', 0, 0), at('b', 3, 0), at('c', 0, 11), at('d', 3, 11)];
const of = (l: Entry[] | null, id: string) => l!.find((e) => e.id === id)!;

/** What every step must keep: all tiles, no overlap, on the grid, within the sizes, compacted. */
function valid(before: readonly Entry[], after: Entry[], tiles?: readonly Tile[]) {
  expect(after.map((e) => e.id).sort()).toEqual(before.map((e) => e.id).sort());
  after.forEach((e, i) => {
    expect(e.x).toBeGreaterThanOrEqual(0);
    expect(e.x + e.w).toBeLessThanOrEqual(GRID_COLS);
    const t = tiles?.find((x) => x.id === e.id);
    const min = t ? minSize(t) : { w: 3, h: 11 };
    expect(e.w).toBeGreaterThanOrEqual(min.w);
    expect(e.h).toBeGreaterThanOrEqual(min.h);
    expect(e.h).toBeLessThanOrEqual(GRID_MAX_H);
    after.slice(i + 1).forEach((f) => expect(overlaps(e, f), `${e.id} ${f.id}`).toBe(false));
  });
  expect(compact(after)).toEqual(after);
}

describe('free columns beside a tile (D53 ①)', () => {
  it('a half-width tile moved above a full-width one leaves three columns', () => {
    // w full width on top, c half width under it: c up takes the top row alone
    const l = [at('w', 0, 0, 6, 14), at('c', 0, 14)];
    const up = step(l, tile('c'), 'up')!;
    expect(of(up, 'c')).toMatchObject({ x: 0, y: 0, w: 3 });
    expect(of(up, 'w')).toMatchObject({ w: 6 });
    expect(freeColumns(up, 'c')).toBe(3);
    expect(freeColumns(up, 'w')).toBe(0);
  });
  it('a tall tile reaching down from the row above fills its columns there (N5)', () => {
    // a is 22 rows tall: at row 11 it still covers columns 1-3 beside c
    const l = [at('a', 0, 0, 3, 22), at('b', 3, 0), at('c', 3, 11)];
    expect(freeColumns(l, 'c')).toBe(0);
    expect(freeColumns([at('a', 0, 0, 3, 22), at('c', 3, 11, 2, 11)], 'c')).toBe(1);
  });
  it('none in a full row; a tile of another height beside it still fills its columns', () => {
    expect(freeColumns(GRID, 'a')).toBe(0);
    expect(freeColumns([at('a', 0, 0, 3, 11), at('b', 3, 0, 3, 20)], 'a')).toBe(0);
    expect(freeColumns([at('a', 0, 0, 4, 11)], 'a')).toBe(2);
    expect(freeColumns(GRID, 'x')).toBe(0);
  });
});

describe('keyboard steps', () => {
  it('moves swap with the neighbour in that direction; null without one', () => {
    expect(step(GRID, T.a, 'left')).toBeNull();
    expect(step(GRID, T.a, 'up')).toBeNull();
    expect(step(GRID, T.b, 'right')).toBeNull();
    expect(step(GRID, T.d, 'down')).toBeNull();
    // right: a and b change places, nothing else moves
    const right = step(GRID, T.a, 'right')!;
    valid(GRID, right);
    expect(right).toEqual([at('a', 3, 0), at('b', 0, 0), at('c', 0, 11), at('d', 3, 11)]);
    expect(step(GRID, T.b, 'left')).toEqual(right);
    // up: c takes a's place, a goes under it
    const up = step(GRID, T.c, 'up')!;
    valid(GRID, up);
    expect(up).toEqual([at('a', 0, 11), at('b', 3, 0), at('c', 0, 0), at('d', 3, 11)]);
    expect(step(GRID, T.a, 'down')).toEqual(up);
  });

  it('a swap in a row keeps the span: no half columns, no gap', () => {
    // a 4 wide, b 2 wide: swapped, b starts the row and a follows it
    const row = [at('a', 0, 0, 4), at('b', 4, 0, 2), at('c', 0, 11, 6)];
    expect(step(row, T.a, 'right')).toEqual([
      at('a', 2, 0, 4),
      at('b', 0, 0, 2),
      at('c', 0, 11, 6),
    ]);
    // a full-width tile below two halves swaps with the nearest one above that shares a column
    const two = [at('a', 0, 0), at('b', 3, 0), at('c', 0, 11, 6)];
    const up = step(two, T.c, 'up')!;
    valid(two, up);
    expect(of(up, 'c')).toEqual(at('c', 0, 0, 6));
    expect(of(up, 'a')).toEqual(at('a', 0, 11));
    expect(of(up, 'b')).toEqual(at('b', 3, 11));
    // three rows: up and down go to the next row, not the farthest
    const three = [at('a', 0, 0), at('b', 0, 11), at('c', 0, 22)];
    expect(of(step(three, T.c, 'up'), 'b')).toEqual(at('b', 0, 22));
    expect(of(step(three, T.a, 'down'), 'b')).toEqual(at('b', 0, 0));
    // L3: side by side with other heights: a chart of 14 rows beside a response bar of 10 (its
    // minimum) and a chart under the bar; the lower right chart's left neighbour is the tall one
    // (a KM tile is 4 columns at least, so it never has a bar beside it in 6 columns)
    const bar = {
      id: 'b',
      dataset: 'trial',
      view: 'borbar',
      params: { cbor: false },
    } as const;
    const kinds = [T.a, bar, T.c];
    const tall = [at('a', 0, 0, 3, 14), at('b', 3, 0, 3, 10), at('c', 3, 10, 3, 11)];
    const left = step(tall, T.c, 'left')!;
    valid(tall, left, kinds);
    expect(of(left, 'c')).toEqual(at('c', 0, 0, 3, 11));
    // the tall chart takes the other's top row (under the bar); the bar beside them stays put
    expect(of(left, 'a')).toEqual(at('a', 3, 10, 3, 14));
    expect(of(left, 'b')).toEqual(at('b', 3, 0, 3, 10));
    valid(tall, step(tall, T.a, 'right')!, kinds);
    // the reviewer's case: A(0,0,3,11), B(3,0,3,14), C(0,11,3,11), D(3,14,3,11): C and D are side
    // by side in rows 14-21, so C moves right by swapping with D (B is nearer only in rows 11-13)
    const rv = [
      at('a', 0, 0, 3, 11),
      at('b', 3, 0, 3, 14),
      at('c', 0, 11, 3, 11),
      at('d', 3, 14, 3, 11),
    ];
    const cr = step(rv, T.c, 'right')!;
    valid(rv, cr);
    expect(of(cr, 'c').x).toBe(3);
    expect(of(cr, 'a')).toEqual(at('a', 0, 0, 3, 11));
    // a tile with nothing beside it in its row has no left or right neighbour
    expect(step(two, T.c, 'left')).toBeNull();
    expect(step(two, T.c, 'right')).toBeNull();
  });

  it('sizes: one column or row, the tile keeps its place, the others move down', () => {
    const wider = step(GRID, T.a, 'wider')!;
    valid(GRID, wider);
    expect(of(wider, 'a')).toEqual(at('a', 0, 0, 4, 11));
    // b would be covered: it moves down
    expect(of(wider, 'b').y).toBeGreaterThanOrEqual(11);
    // at the right edge a tile grows to the left
    const left = step(GRID, T.b, 'wider')!;
    valid(GRID, left);
    expect(of(left, 'b')).toEqual(at('b', 2, 0, 4, 11));
    expect(of(left, 'a').y).toBeGreaterThanOrEqual(11);
    expect(step(GRID, T.a, 'narrower')).toBeNull();
    expect(step(wider, T.a, 'narrower')!).toEqual(expect.arrayContaining([at('a', 0, 0, 3, 11)]));
    const taller = step(GRID, T.a, 'taller')!;
    valid(GRID, taller);
    expect(of(taller, 'a')).toEqual(at('a', 0, 0, 3, 12));
    expect(of(taller, 'c').y).toBe(12);
    expect(step(GRID, T.a, 'shorter')).toBeNull();
    expect(of(step(taller, T.a, 'shorter'), 'a')).toEqual(at('a', 0, 0, 3, 11));
    const full = [at('a', 0, 0, 6, GRID_MAX_H)];
    expect(step(full, T.a, 'taller')).toBeNull();
    expect(step(full, T.a, 'wider')).toBeNull();
    expect(minSize(T.a)).toEqual({ w: 3, h: 11 });
  });

  it('2,000 random steps from every preset keep the layout valid', () => {
    let s = 18;
    const rnd = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 2 ** 32;
    };
    for (const id of PRESET_IDS) {
      const d = presetDash(id);
      let layout = d.layout;
      for (let i = 0; i < 2000 / PRESET_IDS.length; i++) {
        const t = d.tiles[Math.floor(rnd() * d.tiles.length)]!;
        const st = STEPS[Math.floor(rnd() * STEPS.length)] as Step;
        const next = step(layout, t, st);
        if (next) {
          valid(layout, next, d.tiles);
          expect(next).not.toEqual(layout);
          layout = next;
        }
      }
    }
  });

  it('where and the reading order (pinned tiles first)', () => {
    const l = [at('a', 3, 0), at('b', 0, 0), at('c', 0, 11, 6)];
    expect(where(l, 'a')).toEqual({ row: 1, col: 4, w: 3, h: 11 });
    expect(where(l, 'c')).toEqual({ row: 2, col: 1, w: 6, h: 11 });
    expect(readingOrder([T.a, T.b, T.c], l).map((t) => t.id)).toEqual(['b', 'a', 'c']);
    const pinnedA = { ...T.a, pinned: true as const };
    expect(readingOrder([pinnedA, T.b, T.c], l).map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('a pinned tile takes no step and is never moved by another’s step', () => {
    // a pinned at the top left: b beside it, c and d under them
    const pin = new Set(['a']);
    expect(stepOrPinned(GRID, T.a, 'right', pin)).toBeNull();
    expect(stepOrPinned(GRID, T.a, 'wider', pin)).toBeNull();
    // a move that would swap with it, or a size that would cover it: refused
    expect(stepOrPinned(GRID, T.b, 'left', pin)).toBe('pinned');
    expect(stepOrPinned(GRID, T.c, 'up', pin)).toBe('pinned');
    expect(stepOrPinned(GRID, T.b, 'wider', pin)).toBe('pinned');
    // other steps work around it and leave it in place
    for (const [t, s] of [
      [T.c, 'right'],
      [T.d, 'up'],
      [T.c, 'taller'],
      [T.d, 'wider'],
      [T.b, 'taller'],
    ] as const) {
      const next = stepOrPinned(GRID, t, s, pin);
      expect(Array.isArray(next), `${t.id} ${s}`).toBe(true);
      const l = next as Entry[];
      valid(GRID, l);
      expect(of(l, 'a')).toEqual(at('a', 0, 0));
      expect(compact(l, pin)).toEqual(l);
    }
  });
});
