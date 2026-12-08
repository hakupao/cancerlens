/** Reserved tile heights (ViewTile `reserve`) and their CSS variables. No React, no chart code:
 * the overview's placeholders use it before the chart code is loaded. */
import type { CSSProperties } from 'react';

/** The reserved heights of a tile (`TileProps.reserve`). */
export interface Reserve {
  wide: number;
  mid: number;
  narrow: number;
  tablet?: number;
  /** 600–767 px, where it differs from `tablet` / `mid` (the stacked Sankey). */
  stack?: number;
}

/** The CSS variables of reserved heights (a tile's main part, the analysis page's placeholder). */
export const reserveStyle = (r: Reserve): CSSProperties =>
  ({
    '--reserve-wide': `${r.wide}px`,
    '--reserve-mid': `${r.mid}px`,
    '--reserve-narrow': `${r.narrow}px`,
    ...(r.tablet === undefined ? {} : { '--reserve-tablet': `${r.tablet}px` }),
    ...(r.stack === undefined ? {} : { '--reserve-stack': `${r.stack}px` }),
  }) as CSSProperties;
