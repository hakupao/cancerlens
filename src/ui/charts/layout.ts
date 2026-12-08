/**
 * Geometry for the builders: positions and axis ranges in pixels or axis units. Nothing here is
 * a statistic of the data; the builders (./build/) do no arithmetic on results of their own.
 */

/** 45°, the angle of the NE hatch. */
export const HATCH_ROTATION = Math.PI / 4;

/** Centres of `n` pies side by side, as percentages of the width. */
export function pieCenters(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `${((i + 0.5) * 100) / n}%`);
}

/** Pie radius as a percentage, smaller when several pies share the row. */
export function pieRadius(n: number): [string, string] {
  const outer = Math.max(18, Math.min(62, 120 / Math.max(1, n)));
  return [`${Math.round(outer * 0.55)}%`, `${Math.round(outer)}%`];
}

/** A log2 axis range covering every value, in whole powers of two, at least [0.25, 4]. */
export function logRange(values: number[]): { min: number; max: number } {
  const finite = values.filter((v) => Number.isFinite(v) && v > 0);
  let lo = 0.25;
  let hi = 4;
  for (const v of finite) {
    while (v < lo && lo > 2 ** -10) lo /= 2;
    while (v > hi && hi < 2 ** 10) hi *= 2;
  }
  return { min: lo, max: hi };
}

/** x position (px) of the column of step `i` of a Sankey drawn from `left` to `width - right`. */
export function sankeyColumn(
  i: number,
  steps: number,
  width: number,
  right: number,
  nodeWidth: number,
): number {
  if (steps < 2) return 0;
  return (i * (width - right - nodeWidth)) / (steps - 1);
}

/** Upper end of a count axis with a little head room, on a round step. */
export function niceMax(max: number): number {
  if (max <= 0) return 1;
  const step = 10 ** Math.floor(Math.log10(max));
  return Math.ceil(max / step) * step;
}

/** The last x of a time axis in months: one step past the last time, rounded up. */
export function monthsAxisMax(lastMonths: number, step: number): number {
  return Math.max(step, Math.ceil(lastMonths / step) * step);
}

/**
 * Ticks of a histogram: bin edges only. All of them when there are at most 13; otherwise the
 * edges that fall on the smallest round step (1, 2, 2.5 or 5 × 10^k) giving at most 12 ticks,
 * or, when no round step meets the edges, every k-th edge.
 */
export function histTicks(edges: number[]): number[] {
  if (edges.length <= 13) return edges;
  const lo = edges[0]!;
  const hi = edges[edges.length - 1]!;
  const span = hi - lo;
  const onStep = (v: number, step: number) => {
    const q = v / step;
    return Math.abs(q - Math.round(q)) < 1e-6;
  };
  for (let e = Math.floor(Math.log10(span / 12)) - 1; e <= Math.ceil(Math.log10(span)); e++)
    for (const m of [1, 2, 2.5, 5]) {
      const step = m * 10 ** e;
      if (span / step > 12) continue;
      const ticks = edges.filter((v) => onStep(v, step));
      if (ticks.length >= 2) return ticks;
    }
  const k = Math.ceil((edges.length - 1) / 12);
  return edges.filter((_, i) => i % k === 0);
}

/** Offsets (px) from a category's centre of `k` marks side by side in a band `band` px wide:
 * 80% of the band shared out, at most `max` px apart, centred. */
export function bandOffsets(band: number, k: number, max = 28): number[] {
  const step = Math.min(max, (band * 0.8) / Math.max(1, k));
  return Array.from({ length: k }, (_, i) => (i - (k - 1) / 2) * step);
}

/** The number of intervals (ECharts `splitNumber`) a value axis `px` wide has room for: one per
 * 56 px (a tick label of up to four digits and a gap), from 1 to 5. */
export function tickCount(px: number): number {
  return Math.max(1, Math.min(5, Math.floor(px / 56)));
}

/** The Kaplan-Meier chart of the analysis page: its height (px) and its grid's top and bottom. */
export const KM_HEIGHT = 360;
export const KM_GRID = { top: 30, bottom: 44 } as const;
/** The size of a curve's name on that chart (px). */
export const KM_NAME_FONT = 14;

/** One curve name's height on the survival scale (0–1): the text and a little space, over the
 * plot's height. Names in the column right of the plot are at least this far apart. */
export function kmNameGap(fontPx = KM_NAME_FONT, chartPx = KM_HEIGHT): number {
  return (fontPx + 5) / (chartPx - KM_GRID.top - KM_GRID.bottom);
}

/** Whether two guide lines of a KM chart cross, each from a curve's end (x, y) to its name at
 * (`at`, h): at the later of the two ends, the guide of the curve ending first passes on the
 * other side of that end than its name is of the other name. */
export function guidesCross(
  a: [x: number, y: number, h: number],
  b: [x: number, y: number, h: number],
  at: number,
): boolean {
  if (a[0] > b[0]) return guidesCross(b, a, at);
  const y = a[1] + ((a[2] - a[1]) * (b[0] - a[0])) / Math.max(1e-9, at - a[0]);
  return (y - b[1]) * (a[2] - b[2]) < 0;
}
