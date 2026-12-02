/**
 * The waterfall and spider options on the published seed and on hand-made rows: one bar per
 * subject in the rows' order with its value and its response's thin-mark token (NE hollow), the
 * RECIST lines, both arm panels always, the spider's lines with a break between subjects. Exact:
 * the option holds the ADTR values themselves and token names (`namePalette`).
 */
import { createTranslator } from 'next-intl';
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluate, prepare, type Prepared } from '../../../engine/query/index.ts';
import type { Row } from '../../../pipeline/adam/types.ts';
import { PUBLISHED_SEED, runPipeline } from '../../../pipeline/index.ts';
import en from '../../../i18n/en.json';
import { responseRows, type ResponseRows, type SubjectInfo } from '../../analysis/responseRows.ts';
import { makeFormat } from '../format.ts';
import { makeLabels } from '../labels.ts';
import { ARM_CTL, ARM_EXP, BOR_MARK, namePalette } from '../tokens.ts';
import type { Ctx } from './types.ts';
import { axisTicks, change, REF_LINES, spiderBuild, waterfallBuild } from './waterfall.ts';

const ctx = (narrow = false): Ctx => {
  const messages = en as unknown as Record<string, unknown>;
  const t = createTranslator({
    locale: 'en',
    messages: messages as never,
    namespace: 'chart' as never,
  });
  const tt = (k: string, v?: Record<string, string | number>) =>
    (t as (a: string, b?: unknown) => string)(k, v);
  return {
    palette: namePalette(),
    labels: makeLabels(messages, tt, makeFormat('en', tt('nr'))),
    mode: 'light',
    width: 900,
    labelWidth: 0,
    narrow,
  };
};

type Bar = { value: number; itemStyle: Record<string, unknown> };
let rows: ResponseRows;
let P: Prepared;
beforeAll(() => {
  const { adam } = runPipeline(PUBLISHED_SEED);
  const d = adam.datasets as Record<string, Row[]>;
  P = prepare(adam);
  const e = evaluate(P, { v: 1, population: 'ITT', where: { and: [] } });
  if (!e.ok) throw new Error();
  rows = responseRows(
    { adsl: d['ADSL']!, adrs: d['ADRS']!, adtr: d['ADTR']!, adtte: d['ADTTE']! },
    e.subjects,
    'BOR',
  );
}, 60_000);

describe('waterfall option', () => {
  it('per arm panel: one bar per subject in order, its PCHG, its response token', () => {
    const b = waterfallBuild(rows.waterfall, rows.noBar.length, ctx());
    const o = b.option as { series: { data: Bar[] }[]; xAxis: { data: string[] }[] };
    expect(b.panels.map((p) => p.arm)).toEqual([ARM_EXP, ARM_CTL]);
    let total = 0;
    b.panels.forEach((p, i) => {
      const want = rows.waterfall.filter((s) => s.arm === p.arm);
      expect(o.xAxis[i]!.data).toEqual(want.map((s) => s.usubjid));
      expect(o.series[i]!.data.map((x) => x.value)).toEqual(want.map((s) => s.best));
      expect(o.series[i]!.data.map((x) => x.itemStyle['color'])).toEqual(
        want.map((s) => BOR_MARK[s.bor!]),
      );
      total += want.length;
    });
    expect(total).toBe(451);
    // descending within each panel
    for (const p of b.panels)
      for (let i = 1; i < p.bars.length; i++)
        expect(p.bars[i]!.best!).toBeLessThanOrEqual(p.bars[i - 1]!.best!);
    // the reference lines +20 and −30, on every panel
    for (const s of o.series as unknown as { markLine: { data: { yAxis: number }[] } }[])
      expect(s.markLine.data.map((x) => x.yAxis)).toEqual([...REF_LINES]);
    expect(b.legend.map((x) => x.token)).toEqual([
      'bor-cr-mark',
      'bor-pr-mark',
      'bor-sd-mark',
      'bor-pd-mark',
      'bor-ne-mark',
    ]);
    expect(b.summary).toBe(
      'Waterfall plot of 451 patients; 16 without a measurement after baseline.',
    );
    // the data table: the same subjects, values exact
    expect(b.table.rows.map((r) => r.head)).toEqual(rows.waterfall.map((s) => s.usubjid));
    expect(b.table.rows.map((r) => r.cells[2]!.value)).toEqual(rows.waterfall.map((s) => s.best));
  });
  it('NE (hand-made): hollow, an outline in its mark colour; no response: hollow too', () => {
    const s = (u: string, bor: string | null, best: number): SubjectInfo => ({
      usubjid: u,
      arm: ARM_CTL,
      bor,
      best,
      dor: null,
    });
    const b = waterfallBuild([s('a', 'NE', 5), s('b', null, -3), s('c', 'PR', -40)], 0, ctx());
    const data = (b.option as { series: { data: Bar[] }[] }).series[1]!.data;
    expect(data.map((x) => x.itemStyle)).toEqual([
      { color: 'surface-panel', borderColor: 'bor-ne-mark', borderWidth: 1 },
      { color: 'surface-panel', borderColor: 'bor-ne-mark', borderWidth: 1 },
      { color: 'bor-pr-mark' },
    ]);
    // the other arm keeps an empty panel: the chart's height does not change with the group
    expect(b.panels.map((p) => p.bars.length)).toEqual([0, 3]);
    expect(b.height).toBe(waterfallBuild(rows.waterfall, 0, ctx()).height);
  });
  it('a change is written with its sign and the typographic minus', () => {
    expect(change(-54.9, ctx())).toBe('−54.9%');
    expect(change(12, ctx())).toBe('+12.0%');
    expect(change(0, ctx())).toBe('0.0%');
    expect(change(-30, ctx(), 0)).toBe('−30%');
    expect(change(null, ctx())).toBe('–');
  });
});

describe('spider option', () => {
  it('by response: a series per response, each subject a line from (0, 0), a break between subjects', () => {
    const b = spiderBuild(rows.spider, 'bor', ctx());
    const o = b.option as {
      series: { data: ([number, number] | [null, null])[]; lineStyle: Record<string, unknown> }[];
    };
    let lines = 0;
    let points = 0;
    for (const s of o.series) {
      const breaks = s.data.filter((x) => x[0] === null).length;
      lines += breaks;
      points += s.data.length - breaks;
    }
    expect(lines).toBe(rows.spider.length);
    expect(points).toBe(rows.spider.reduce((a, l) => a + l.points.length, 0));
    expect(o.series.map((s) => s.lineStyle['color'])).toEqual([
      'bor-cr-mark',
      'bor-pr-mark',
      'bor-sd-mark',
      'bor-pd-mark',
      'bor-ne-mark',
    ]);
    // NE dashed (hollow as a line)
    expect(o.series[4]!.lineStyle['type']).toEqual([3, 3]);
    // every line begins at the baseline
    for (const l of rows.spider) expect(l.points[0]).toEqual({ day: 0, month: 0, pchg: 0 });
    expect(b.table.rows).toHaveLength(453);
  });
  it('by arm: the arm colours and the control dashed', () => {
    const o = spiderBuild(rows.spider, 'arm', ctx()).option as {
      series: { lineStyle: Record<string, unknown> }[];
    };
    expect(o.series.map((s) => s.lineStyle['color'])).toEqual(['arm-exp', 'arm-ctl']);
    expect(o.series[1]!.lineStyle['type']).toEqual([6, 4]);
  });
});

describe('the change axis: 0 is a tick, the ticks evenly spaced, both ends on a tick', () => {
  const ticks = (values: number[]) => {
    const a = axisTicks(values);
    const out: number[] = [];
    for (let x = a.min; x <= a.max + 1e-9; x += a.interval) out.push(x);
    return { a, out };
  };
  it.each([
    ['the published seed', () => rows.waterfall.map((s) => s.best!)],
    ['the spider points', () => rows.spider.flatMap((l) => l.points.map((p) => p.pchg))],
    ['no bar (the NE-only group)', () => []],
    ['one patient at 0', () => [0]],
    ['one patient at -55', () => [-55]],
    ['growth to +250%', () => [-20, 250]],
    ['growth to +990%', () => [990]],
    ['all at -100', () => [-100, -100]],
  ])('%s', (_, values) => {
    const { a, out } = ticks(values());
    expect(out).toContain(0);
    expect(out[0]).toBe(a.min);
    expect(out.at(-1)).toBe(a.max);
    expect(Math.abs(a.min % a.interval)).toBe(0);
    expect(a.max % a.interval).toBe(0);
    for (const v of values()) {
      expect(v).toBeGreaterThanOrEqual(a.min);
      expect(v).toBeLessThanOrEqual(a.max);
    }
    expect(out.length - 1).toBeLessThanOrEqual(a.interval === 100 ? 20 : 8);
  });
  it('the published data: a step of 20 on both charts (−100% to +40%, seven intervals)', () => {
    expect(axisTicks(rows.waterfall.map((s) => s.best!))).toEqual({
      min: -100,
      max: 40,
      interval: 20,
    });
    const sp = axisTicks(rows.spider.flatMap((l) => l.points.map((p) => p.pchg)));
    expect(sp.interval).toBe(20);
    const o = spiderBuild(rows.spider, 'bor', ctx()).option as { yAxis: { interval: number } };
    expect(o.yAxis.interval).toBe(20);
  });
  it('the options use it, and a bar at 0 is drawn 2 px tall', () => {
    const b = waterfallBuild(rows.waterfall, 16, ctx());
    const o = b.option as {
      yAxis: { min: number; max: number; interval: number }[];
      series: { barMinHeight: number }[];
    };
    expect(o.yAxis[0]).toMatchObject(axisTicks(rows.waterfall.map((s) => s.best!)));
    expect(o.series.every((s) => s.barMinHeight >= 1)).toBe(true);
    expect(rows.waterfall.filter((s) => s.best === 0).length).toBe(21);
  });
});
