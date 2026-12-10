'use client';

/**
 * The dashboard's grid on a wide page (the Dashboard page only; the Charts page never loads
 * react-grid-layout): 6 columns, rows of 40 px and gaps of 12 px, so every tile's height is a
 * whole number of pixels. A tile moves by its handle (`.cl-dash__grip`, in its title bar) and is
 * resized by its lower right corner; a pinned tile is a static item, which stays at its place.
 * The grid only reports the layout when the reader lets go
 * (`onDragStop`, `onResizeStop`); it never writes on its own (no `onLayoutChange`: the grid calls
 * it on mount and whenever its props change). Its CSS is the site's own (`globals.css`).
 */
import { useMemo, type ReactNode } from 'react';
import {
  GridLayout,
  useContainerWidth,
  verticalCompactor,
  type Layout,
  type LayoutItem,
} from 'react-grid-layout';
import { GRID_COLS, GRID_MAX_H, minSize, type Entry, type Tile } from '../builder/dashboard.ts';
import { toEntries } from './arrange.ts';

export const ROW_PX = 40;
export const GAP_PX = 12;

const GRID = {
  cols: GRID_COLS,
  rowHeight: ROW_PX,
  margin: [GAP_PX, GAP_PX] as const,
  containerPadding: [0, 0] as const,
};
// the handle's touchstart is not cancelled (a tap then opens its steps); the handle's CSS
// `touch-action: none` keeps a touch drag on it from scrolling the page
const DRAG = { enabled: true, handle: '.cl-dash__grip', threshold: 3, allowMobileScroll: true };
const RESIZE = {
  enabled: true,
  handles: ['se'] as const,
  handleComponent: (axis: string, ref: React.Ref<HTMLElement>) => (
    <span
      ref={ref as React.Ref<HTMLSpanElement>}
      className={`cl-dash__resize react-resizable-handle react-resizable-handle-${axis}`}
      aria-hidden="true"
    />
  ),
};

export function DashboardGrid({
  tiles,
  layout,
  gen,
  render,
  onPlace,
  onDragStart,
}: {
  tiles: readonly Tile[];
  layout: readonly Entry[];
  /** Counts the refused writes. The grid keeps its own copy of the layout, which a refused drag
   * has already changed, and takes the layout given again only when that value changes: each
   * refused write gives it a value that differs (a flag that changes nothing), so the tiles go
   * back to their places without the grid being mounted again (the focus stays where it was). */
  gen: number;
  render: (tile: Tile) => ReactNode;
  /** The layout after a drag or a resize (the reader let go). */
  onPlace: (layout: Entry[], how: 'drag' | 'resize', id: string) => void;
  onDragStart: () => void;
}) {
  const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true });
  const items: LayoutItem[] = useMemo(
    () =>
      layout.map((e) => {
        const tile = tiles.find((t) => t.id === e.id)!;
        const m = minSize(tile);
        const item = { i: e.id, x: e.x, y: e.y, w: e.w, h: e.h, minW: m.w, minH: m.h };
        // a pinned tile is a static item: it is neither dragged nor resized, nor pushed by others
        const pin = tile.pinned ? { static: true } : {};
        const flag = gen % 2 ? { isDraggable: !tile.pinned } : {};
        return { ...item, maxH: GRID_MAX_H, ...pin, ...flag };
      }),
    [tiles, layout, gen],
  );
  const stop =
    (how: 'drag' | 'resize') => (l: Layout, _old: LayoutItem | null, item: LayoutItem | null) => {
      if (item) onPlace(toEntries(l), how, item.i);
    };
  return (
    <div ref={containerRef} className="cl-dash-wrap">
      {mounted ? (
        <GridLayout
          className="cl-dash-grid"
          width={width}
          layout={items}
          gridConfig={GRID}
          dragConfig={DRAG}
          resizeConfig={RESIZE}
          compactor={verticalCompactor}
          onDragStart={onDragStart}
          onDragStop={stop('drag')}
          onResizeStop={stop('resize')}
        >
          {tiles.map((t) => (
            <div key={t.id} className="cl-dash__cell" data-testid={`dash-cell-${t.id}`}>
              {render(t)}
            </div>
          ))}
        </GridLayout>
      ) : null}
    </div>
  );
}
