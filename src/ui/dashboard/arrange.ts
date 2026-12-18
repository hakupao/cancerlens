/**
 * The dashboard's moves and resizes by keyboard (the Dashboard page only: this is the one module
 * besides the grid that imports react-grid-layout). A step works on the layout as drawn and
 * gives the layout to keep, or null when it would change nothing:
 * - a move swaps the tile with its neighbour in that direction: left / right, the nearest tile on
 *   that side whose rows overlap the tile's (side by side, even with other heights or top edges),
 *   the two keeping the span they shared across and exchanging their top rows; up / down, the
 *   nearest tile above / below that shares a column with it, the two exchanging their places. The layout is
 *   then compacted as the grid draws it (react-grid-layout's vertical compactor), so a move
 *   leaves no gap and no tile off the columns. No neighbour: null (the page says why). A drag
 *   keeps the library's own rule;
 * - a size changes by one column or row, within the tile's minimum size and the grid; the tile
 *   keeps its place and the tiles it would cover move down. A tile at the right edge grows to
 *   the left.
 * A pinned tile (`pinned`) never moves: it is a static item of the compactor, a move that would
 * swap with it and a size that would cover it are refused ('pinned'), and a pinned tile itself
 * takes no step (the page offers "Unpin" instead).
 */
import { cloneLayout, verticalCompactor, type Layout, type LayoutItem } from 'react-grid-layout';
import {
  GRID_COLS,
  GRID_MAX_H,
  minSize,
  overlaps,
  type Entry,
  type Tile,
} from '../builder/dashboard.ts';

/** The grid's row height and gaps (px): every tile's height is a whole number of pixels. */
export const ROW_PX = 40;
export const GAP_PX = 12;

export const STEPS = [
  'left',
  'right',
  'up',
  'down',
  'wider',
  'narrower',
  'taller',
  'shorter',
] as const;
export type Step = (typeof STEPS)[number];
export const isMove = (s: Step) => s === 'left' || s === 'right' || s === 'up' || s === 'down';

const toItems = (layout: readonly Entry[], pinned: ReadonlySet<string>): LayoutItem[] =>
  layout.map(({ id, x, y, w, h }) => ({
    i: id,
    x,
    y,
    w,
    h,
    ...(pinned.has(id) ? { static: true } : {}),
  }));
export const toEntries = (items: Layout): Entry[] =>
  items.map(({ i, x, y, w, h }) => ({ id: i, x, y, w, h }));
const same = (a: readonly Entry[], b: readonly Entry[]) =>
  a.length === b.length &&
  a.every((e, i) => {
    const f = b[i]!;
    return e.id === f.id && e.x === f.x && e.y === f.y && e.w === f.w && e.h === f.h;
  });

/** The layout with two tiles at new columns and rows, compacted (overlaps resolved downwards). */
function place(
  layout: readonly Entry[],
  at: Record<string, { x: number; y: number }>,
  pinned: ReadonlySet<string>,
): Entry[] {
  const items = cloneLayout(toItems(layout, pinned)).map((i) =>
    at[i.i] ? { ...i, ...at[i.i] } : i,
  );
  return toEntries(verticalCompactor.compact(items, GRID_COLS));
}

const sharesColumn = (a: Entry, b: Entry) => a.x < b.x + b.w && b.x < a.x + a.w;
const overlap = (a: Entry, b: Entry) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
const sharesRow = (a: Entry, b: Entry) => a.y < b.y + b.h && b.y < a.y + a.h;
const rows = (a: Entry, b: Entry) => Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);

/** The tile a move swaps with, or null. */
export function neighbour(layout: readonly Entry[], e: Entry, s: Step): Entry | null {
  const others = layout.filter((l) => l.id !== e.id);
  const pick = (c: Entry[], better: (a: Entry, b: Entry) => number) =>
    c.length ? [...c].sort(better)[0]! : null;
  switch (s) {
    case 'left':
      return pick(
        others.filter((l) => sharesRow(l, e) && l.x + l.w <= e.x),
        (a, b) => b.x + b.w - (a.x + a.w) || rows(b, e) - rows(a, e) || a.y - b.y,
      );
    case 'right':
      return pick(
        others.filter((l) => sharesRow(l, e) && l.x >= e.x + e.w),
        (a, b) => a.x - b.x || rows(b, e) - rows(a, e) || a.y - b.y,
      );
    case 'up':
      return pick(
        others.filter((l) => l.y < e.y && sharesColumn(l, e)),
        (a, b) => b.y - a.y || overlap(b, e) - overlap(a, e) || a.x - b.x,
      );
    case 'down':
      return pick(
        others.filter((l) => l.y > e.y && sharesColumn(l, e)),
        (a, b) => a.y - b.y || overlap(b, e) - overlap(a, e) || a.x - b.x,
      );
    default:
      return null;
  }
}

function swap(
  layout: readonly Entry[],
  e: Entry,
  n: Entry,
  s: Step,
  pinned: ReadonlySet<string>,
): Entry[] {
  if (s === 'left' || s === 'right') {
    // the two keep the span they share across, in the other order, and exchange their top rows
    const [l, r] = s === 'left' ? [n, e] : [e, n];
    const gap = r.x - (l.x + l.w);
    return place(
      layout,
      { [r.id]: { x: l.x, y: l.y }, [l.id]: { x: l.x + r.w + gap, y: r.y } },
      pinned,
    );
  }
  const clampX = (x: number, w: number) => Math.min(x, GRID_COLS - w);
  // up / down: the two exchange their places; the one moving up is put just above the other
  // so the compactor keeps it first
  const [hi, lo] = s === 'up' ? [n, e] : [e, n];
  return place(
    layout,
    {
      [lo.id]: { x: clampX(hi.x, lo.w), y: hi.y },
      [hi.id]: { x: clampX(lo.x, hi.w), y: Math.max(lo.y, hi.y + lo.h) },
    },
    pinned,
  );
}

function resize(
  layout: readonly Entry[],
  id: string,
  x: number,
  w: number,
  h: number,
  pinned: ReadonlySet<string>,
): Entry[] | 'pinned' {
  const e = { id, x, y: layout.find((l) => l.id === id)!.y, w, h };
  if (layout.some((l) => pinned.has(l.id) && l.id !== id && overlaps(l, e))) return 'pinned';
  // the tile held in place while the others are compacted around it, then all compacted
  const items = cloneLayout(toItems(layout, pinned)).map((i) =>
    i.i === id ? { ...i, x, w, h, static: true } : i,
  );
  const held = verticalCompactor
    .compact(items, GRID_COLS)
    .map((i) => ({ ...i, static: pinned.has(i.i) }));
  return toEntries(verticalCompactor.compact(held, GRID_COLS));
}

/** The layout after a step, null when it would change nothing, or 'pinned' when a pinned tile
 * is in the way. */
export function step(
  layout: readonly Entry[],
  tile: Tile,
  s: Step,
  pinned: ReadonlySet<string> = new Set(),
): Entry[] | null | 'pinned' {
  const e = layout.find((l) => l.id === tile.id);
  if (!e || pinned.has(tile.id)) return null;
  const min = minSize(tile);
  const changed = (next: Entry[] | 'pinned') =>
    next === 'pinned' ? next : same(next, layout) ? null : next;
  switch (s) {
    case 'left':
    case 'right':
    case 'up':
    case 'down': {
      const n = neighbour(layout, e, s);
      if (n && pinned.has(n.id)) return 'pinned';
      return n ? changed(swap(layout, e, n, s, pinned)) : null;
    }
    case 'wider':
      if (e.w >= GRID_COLS) return null;
      return changed(
        e.x + e.w < GRID_COLS
          ? resize(layout, tile.id, e.x, e.w + 1, e.h, pinned)
          : resize(layout, tile.id, e.x - 1, e.w + 1, e.h, pinned),
      );
    case 'narrower':
      return e.w <= min.w ? null : changed(resize(layout, tile.id, e.x, e.w - 1, e.h, pinned));
    case 'taller':
      return e.h >= GRID_MAX_H ? null : changed(resize(layout, tile.id, e.x, e.w, e.h + 1, pinned));
    case 'shorter':
      return e.h <= min.h ? null : changed(resize(layout, tile.id, e.x, e.w, e.h - 1, pinned));
  }
}

/** Where a tile is, as read out: its row (counting the different top edges above it, from 1)
 * and column (from 1), and its size in columns and rows. */
export function where(layout: readonly Entry[], id: string) {
  const e = layout.find((l) => l.id === id)!;
  const tops = [...new Set(layout.map((l) => l.y))].sort((a, b) => a - b);
  return { row: tops.indexOf(e.y) + 1, col: e.x + 1, w: e.w, h: e.h };
}

/** The columns left empty beside a tile, in the grid row at its top (no tile covers them there):
 * after a move the status line says that "Wider" can fill them (D53 ①; a move never changes a
 * size). */
export function freeColumns(layout: readonly Entry[], id: string): number {
  const e = layout.find((l) => l.id === id);
  if (!e) return 0;
  const taken = new Set<number>();
  for (const t of layout)
    if (t.y <= e.y && e.y < t.y + t.h) for (let c = t.x; c < t.x + t.w; c++) taken.add(c);
  return GRID_COLS - taken.size;
}

/** The tiles in reading order (the pinned ones first, then top to bottom, left to right): the
 * order of the one column on a narrow page. */
export function readingOrder<T extends { id: string; pinned?: true }>(
  tiles: readonly T[],
  layout: readonly Entry[],
) {
  const at = new Map(layout.map((e) => [e.id, e]));
  return [...tiles].sort((a, b) => {
    const p = at.get(a.id)!;
    const q = at.get(b.id)!;
    return Number(!!b.pinned) - Number(!!a.pinned) || p.y - q.y || p.x - q.x;
  });
}
