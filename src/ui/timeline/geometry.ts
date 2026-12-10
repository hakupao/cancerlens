/**
 * Where the parts of a lane are drawn, in pixels (pure). A lane is LANE_H high, the row height of
 * the data table. Every part has an anchor x that is the scale of its day:
 * - a bar runs from the x of its first day to the x of its last day, at least 2 px wide; an open
 *   bar (still going on at the data cut-off) ends in an arrow whose tip is that last x, and is at
 *   least OPEN_MIN wide (14 px of body, then the arrow);
 * - the first progression is centred on its day, in the upper half of the lane;
 * - the end mark (death or last known alive) starts at its day and is drawn to the right, so a
 *   first progression on the same day stays visible.
 */
import type { TimeScale } from './scale.ts';

export const LANE_H = 32;
/** The bar band and the follow-up line (its middle). */
export const BAR_Y = 14;
export const BAR_H = 10;
export const MID_Y = BAR_Y + BAR_H / 2;
export const MIN_BAR = 2;
/** The open end: an arrow this long, 3 px taller than the bar above and below. */
export const ARROW_W = 7;
/** An open bar keeps at least this much body before its arrow, so its fill (arm colour, outline,
 * hatch) shows however short it is: at least OPEN_MIN px in all. */
export const OPEN_BODY = 14;
export const OPEN_MIN = OPEN_BODY + ARROW_W;
export const ARROW_OVER = 3;
/** The first progression: a diamond of this half-size, centred at PD_Y. */
export const PD_HALF = 5;
export const PD_Y = 8;
/** The end marks, drawn from their day to the right. */
export const END_W = 10;
/** Half the widest stroke drawn (the death cross, 2.5 px). */
export const STROKE_OUT = 1.25;
/** A response label of the panel: 14 px mono, two letters, 4 px padding each side. */
export const LABEL_W = 26;
export const LABEL_H = 18;
/** The panel's response labels: the least room between two on one row, and a row's height. */
export const LABEL_GAP = 2;
export const LABEL_ROW = LABEL_H + 4;
/** Room kept right of the domain's last day: the widest part that can start there is an open
 * bar (OPEN_MIN), then the strokes; an end mark (END_W) or a label half fits in it too. */
export const PAD_RIGHT = OPEN_MIN + 2;
/** Room kept left of the domain's first day: half a diamond (list); half a label (panel). */
export const PAD_LEFT = PD_HALF + 3;
export const PANEL_PAD_LEFT = LABEL_W / 2 + 2;

export interface BarBox {
  x0: number;
  x1: number;
  /** SVG path of the bar's outline. */
  d: string;
}

const r = (v: number) => Math.round(v * 100) / 100;

/** A bar from day `a` to day `b`, closed (square end) or open (arrow end). */
export function barBox(s: TimeScale, a: number, b: number, open: boolean): BarBox {
  const x0 = s.x(a);
  const x1 = Math.max(s.x(b), x0 + (open ? OPEN_MIN : MIN_BAR));
  const y0 = BAR_Y;
  const y1 = BAR_Y + BAR_H;
  if (!open) return { x0, x1, d: `M${r(x0)} ${y0}H${r(x1)}V${y1}H${r(x0)}Z` };
  const neck = x1 - ARROW_W;
  return {
    x0,
    x1,
    d:
      `M${r(x0)} ${y0}H${r(neck)}V${y0 - ARROW_OVER}L${r(x1)} ${MID_Y}` +
      `L${r(neck)} ${y1 + ARROW_OVER}V${y1}H${r(x0)}Z`,
  };
}

/** The first progression's diamond, centred on x. */
export const pdPath = (x: number): string =>
  `M${r(x)} ${PD_Y - PD_HALF}L${r(x + PD_HALF)} ${PD_Y}L${r(x)} ${PD_Y + PD_HALF}L${r(x - PD_HALF)} ${PD_Y}Z`;

/** Death: a cross from x to x + END_W. */
export const deathPath = (x: number): string =>
  `M${r(x)} ${BAR_Y}L${r(x + END_W)} ${BAR_Y + END_W}M${r(x)} ${BAR_Y + END_W}L${r(x + END_W)} ${BAR_Y}`;

/** Last known alive: an open square from x to x + END_W − 1. */
export const aliveBox = (x: number) => ({ x, y: BAR_Y + 0.5, width: END_W - 1, height: END_W - 1 });

/** Where a part of a lane is drawn, left and right edge in pixels, strokes included. `anchor`
 * is the x of its day (its first day for a bar). */
export function partExtent(
  kind:
    'trt' | 'line2' | 'line3' | 'lot' | 'pd' | 'death' | 'alive' | 'last' | 'response' | 'visit',
  s: TimeScale,
  day: number,
  endDay = day,
  open = false,
): [number, number] {
  const x = s.x(day);
  if (kind === 'trt' || kind === 'line2' || kind === 'line3' || kind === 'lot') {
    const b = barBox(s, day, endDay, open);
    const out = kind === 'trt' ? 0 : 0.75;
    return [b.x0 - out, b.x1 + out];
  }
  if (kind === 'pd') return [x - PD_HALF, x + PD_HALF];
  if (kind === 'death') return [x - STROKE_OUT, x + END_W + STROKE_OUT];
  if (kind === 'alive' || kind === 'last') return [x - 0.75, x + END_W - 1 + 0.75];
  if (kind === 'response') return [x - LABEL_W / 2 - 0.5, x + LABEL_W / 2 + 0.5];
  return [x - 1, x + 1];
}

/** Click areas of ticks at the given x (in order): each reaches half way to its neighbours, at
 * most `half` px each side, so the tick nearest the pointer is the one hit. Of ticks on the same
 * x the first takes the area and the others get none (the keys and the event table reach them). */
export function tickHits(xs: readonly number[], half = 5): [number, number][] {
  return xs.map((x, i) => {
    if (i > 0 && xs[i - 1] === x) return [x, x];
    let p = i - 1;
    while (p >= 0 && xs[p] === x) p--;
    let n = i + 1;
    while (n < xs.length && xs[n] === x) n++;
    const prev = xs[p];
    const next = xs[n];
    const l = prev === undefined ? x - half : Math.max(x - half, (prev + x) / 2);
    const r = next === undefined ? x + half : Math.min(x + half, (x + next) / 2);
    return [l, r];
  });
}
