/**
 * The time scale of the swimmer plot and its month ticks (pure). A domain of days [d0, d1] is
 * mapped linearly onto [x0, x0 + width] pixels; values outside the domain are not clamped (they
 * land outside the range, so a mistake shows instead of piling up on the edge). Months are
 * days / 30.4375 (docs/data-spec.md §1); month 0 is day 1, the day of randomization.
 */
export const DAYS_PER_MONTH = 30.4375;
/** Month steps a tick may take, the finest first. */
export const MONTH_STEPS = [1, 3, 6, 12] as const;
/** The smallest distance between two ticks, in pixels. */
export const MIN_TICK_GAP = 56;

export interface TimeScale {
  d0: number;
  d1: number;
  /** Pixel of d0. */
  x0: number;
  width: number;
  x: (day: number) => number;
}

export function timeScale(d0: number, d1: number, width: number, x0 = 0): TimeScale {
  const w = Math.max(0, width);
  const span = d1 - d0;
  return {
    d0,
    d1,
    x0,
    width: w,
    x: (day) => (span > 0 ? x0 + ((day - d0) / span) * w : x0),
  };
}

/** The day of a month mark (month 0 = day 1). */
export const monthDay = (month: number): number => 1 + month * DAYS_PER_MONTH;

export interface MonthTicks {
  /** Months between ticks; null when the scale has no width or no span. */
  step: number | null;
  ticks: { month: number; day: number; x: number }[];
}

/** Ticks every 1, 3, 6 or 12 months: the finest step whose ticks are at least `gap` px apart
 * (12 when none is), on the months of the domain that are multiples of the step. */
export function monthTicks(s: TimeScale, gap = MIN_TICK_GAP): MonthTicks {
  const span = s.d1 - s.d0;
  if (!(s.width > 0) || !(span > 0)) return { step: null, ticks: [] };
  const perMonth = (DAYS_PER_MONTH / span) * s.width;
  const step = MONTH_STEPS.find((k) => k * perMonth >= gap) ?? MONTH_STEPS[MONTH_STEPS.length - 1]!;
  const first = Math.ceil((s.d0 - 1) / DAYS_PER_MONTH / step) * step;
  const ticks: MonthTicks['ticks'] = [];
  for (let m = first; monthDay(m) <= s.d1 + 1e-9; m += step) {
    // -0 prints as 0
    const month = m === 0 ? 0 : m;
    ticks.push({ month, day: monthDay(month), x: s.x(monthDay(month)) });
  }
  return { step, ticks };
}
