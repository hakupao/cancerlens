import { describe, expect, it } from 'vitest';
import {
  barBox,
  MIN_BAR,
  OPEN_MIN,
  PAD_LEFT,
  PAD_RIGHT,
  PANEL_PAD_LEFT,
  partExtent,
  tickHits,
} from './geometry.ts';
import { DAYS_PER_MONTH, monthDay, monthTicks, timeScale } from './scale.ts';

describe('time scale', () => {
  it('maps the domain linearly onto the width, from x0', () => {
    const s = timeScale(1, 101, 500, 8);
    expect(s.x(1)).toBe(8);
    expect(s.x(101)).toBe(508);
    expect(s.x(51)).toBe(258);
  });
  it('does not clamp values outside the domain', () => {
    const s = timeScale(1, 101, 500);
    expect(s.x(-19)).toBe(-100);
    expect(s.x(201)).toBe(1000);
  });
  it('a domain that does not start on day 1', () => {
    const s = timeScale(-20, 80, 200);
    expect(s.x(-20)).toBe(0);
    expect(s.x(1)).toBe(42);
  });
  it('a width of 0 (or less) or an empty span puts everything on x0', () => {
    expect(timeScale(1, 100, 0, 5).x(50)).toBe(5);
    expect(timeScale(1, 100, -10).width).toBe(0);
    expect(timeScale(1, 1, 300, 3).x(1)).toBe(3);
  });
});

describe('month ticks', () => {
  const months = (d1: number, w: number, d0 = 1) =>
    monthTicks(timeScale(d0, d1, w)).ticks.map((t) => t.month);
  it('month 0 is day 1; a month is 30.4375 days', () => {
    expect(monthDay(0)).toBe(1);
    expect(monthDay(12)).toBe(1 + 12 * DAYS_PER_MONTH);
  });
  it('takes the finest of 1, 3, 6, 12 months whose ticks are at least 56 px apart', () => {
    // 797 days ≈ 26.2 months
    const s = (w: number) => monthTicks(timeScale(1, 797, w)).step;
    expect(s(26.2 * 56)).toBe(1);
    expect(s(1000)).toBe(3);
    expect(s(480)).toBe(6);
    expect(s(200)).toBe(12);
    // none is wide enough: 12
    expect(s(60)).toBe(12);
    expect(months(797, 480)).toEqual([0, 6, 12, 18, 24]);
    expect(months(797, 1000)).toEqual([0, 3, 6, 9, 12, 15, 18, 21, 24]);
  });
  it('the step is the smallest with a gap of 56 px or more (exactly 56 counts)', () => {
    const w = (56 / DAYS_PER_MONTH) * 100;
    expect(monthTicks(timeScale(1, 101, w)).step).toBe(1);
    expect(monthTicks(timeScale(1, 101, w - 0.01)).step).toBe(3);
  });
  it('tick x is the scale of its day', () => {
    const sc = timeScale(1, 797, 480, 8);
    for (const t of monthTicks(sc).ticks) expect(t.x).toBe(sc.x(monthDay(t.month)));
  });
  it('a domain before day 1 has negative months only when it reaches them', () => {
    expect(months(400, 500, -20)).toEqual([0, 3, 6, 9, 12]);
    expect(months(400, 500, -100)[0]).toBe(-3);
  });
  it('no width or no span: no tick', () => {
    expect(monthTicks(timeScale(1, 797, 0))).toEqual({ step: null, ticks: [] });
    expect(monthTicks(timeScale(5, 5, 300))).toEqual({ step: null, ticks: [] });
  });
});

describe('bar geometry', () => {
  const s = timeScale(1, 101, 500);
  it('a closed bar runs from the x of its first day to its last day, at least 2 px', () => {
    expect([barBox(s, 1, 51, false).x0, barBox(s, 1, 51, false).x1]).toEqual([0, 250]);
    expect(barBox(s, 11, 11, false).x1 - barBox(s, 11, 11, false).x0).toBe(MIN_BAR);
  });
  it('an open bar keeps 14 px of body before its 7 px arrow, however short', () => {
    expect(OPEN_MIN).toBe(21);
    const b = barBox(s, 11, 11, true);
    expect(b.x1 - b.x0).toBe(21);
    expect(barBox(s, 1, 51, true).x1).toBe(250);
  });
});

describe('room on the right', () => {
  it('an open bar, an end mark or a label that starts on the last day stays inside', () => {
    const s = timeScale(1, 101, 500, 8);
    const w = 508 + PAD_RIGHT;
    for (const k of ['trt', 'line2', 'line3'] as const)
      expect(partExtent(k, s, 101, 101, true)[1]).toBeLessThanOrEqual(w);
    for (const k of ['death', 'alive', 'pd', 'response', 'visit'] as const)
      expect(partExtent(k, s, 101)[1]).toBeLessThanOrEqual(w);
  });
});

describe('room on the left', () => {
  it('a diamond on the first day stays inside the list; a response label inside the panel', () => {
    expect(partExtent('pd', timeScale(1, 101, 500, PAD_LEFT), 1)[0]).toBeGreaterThanOrEqual(0);
    expect(
      partExtent('response', timeScale(-20, 101, 300, PANEL_PAD_LEFT), -20)[0],
    ).toBeGreaterThanOrEqual(0);
  });
});

describe('tick click areas', () => {
  it('half way to each neighbour, at most 5 px each side', () => {
    expect(tickHits([10, 30, 34, 36])).toEqual([
      [5, 15],
      [25, 32],
      [32, 35],
      [35, 41],
    ]);
  });
  it('the area of each tick holds its own x, and areas never overlap', () => {
    const xs = [0, 0.5, 1.5, 4, 4, 9, 30];
    const h = tickHits(xs);
    const real = h.filter(([l, r]) => r > l);
    expect(real).toHaveLength(6);
    for (let i = 1; i < real.length; i++)
      expect(real[i]![0]).toBeGreaterThanOrEqual(real[i - 1]![1]);
    xs.forEach((x, i) => {
      if (xs[i - 1] !== x) {
        expect(h[i]![0]).toBeLessThanOrEqual(x);
        expect(h[i]![1]).toBeGreaterThanOrEqual(x);
      }
    });
  });
  it('of ticks on the same x the first takes the area', () => {
    expect(tickHits([10, 10, 20])).toEqual([
      [5, 15],
      [10, 10],
      [15, 25],
    ]);
  });
});
