import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import type { AggregateResult } from '../../../engine/aggregate/index.ts';
import { run } from '../../../engine/aggregate/index.ts';
import { prepare } from '../../../engine/query/index.ts';
import en from '../../../i18n/en.json';
import ja from '../../../i18n/ja.json';
import { makeFormat, type Locale } from '../format.ts';
import { makeLabels } from '../labels.ts';
import { readFileSync } from 'node:fs';
import { CHART_TOKENS, contrastRatio, namePalette, type Palette } from '../tokens.ts';
import { DEFAULT_DRAW, show } from './index.ts';
import { bandOffsets } from '../layout.ts';
import { rangeBuild, rangeModel, statText } from './range.ts';
import type { Ctx } from './types.ts';

function ctxFor(locale: Locale = 'en'): Ctx {
  const messages = (locale === 'ja' ? ja : en) as unknown as Record<string, unknown>;
  const t = createTranslator({ locale, messages: messages as never, namespace: 'chart' as never });
  const tt = (k: string, v?: Record<string, string | number>) =>
    (t as (a: string, b?: unknown) => string)(k, v);
  return {
    palette: namePalette(),
    labels: makeLabels(messages, tt, makeFormat(locale, tt('nr'))),
    mode: 'light',
    width: 900,
    labelWidth: 120,
  };
}
const EN = ctxFor('en');

/**
 * Seven subjects, worked out by hand (quantiles: SAS QNTLDEF=5, docs/request-protocol.md §2.4):
 * - arm A, ages 30 40 50 60: n 4, mean 45, SD √(500/3) = 12.91, median 45 (mean of the 2nd and
 *   3rd), Q1 35 (n·¼ = 1: mean of the 1st and 2nd), Q3 55, range 30–60;
 * - arm B, ages 20 22 90 and one without an age: n 3, missing 1, mean 44, SD √1588 = 39.85,
 *   median 22 (n·½ = 1.5: the 2nd), Q1 20 (0.75: the 1st), Q3 90 (2.25: the 3rd), range 20–90;
 * - no subject without an arm: that bucket has n 0.
 */
const rows = [
  ['A', 30, 'F'],
  ['A', 40, 'M'],
  ['A', 50, 'F'],
  ['A', 60, 'M'],
  ['B', 20, 'F'],
  ['B', 22, 'F'],
  ['B', 90, 'M'],
  ['B', null, 'M'],
].map(([arm, age, sex], i) => ({
  USUBJID: `S-${i}`,
  TRT01P: arm === 'A' ? 'KVR-3318 + Chemotherapy + Biologic' : 'Chemotherapy + Biologic',
  AGE: age,
  SEX: sex,
}));
const P = prepare({ datasets: { ADSL: rows as never } });
const GROUP = { v: 1, population: 'SCREENED', where: { and: [] } };
const body = (by: unknown[]) => ({
  v: 1,
  type: 'aggregate',
  source: 'ADSL',
  by,
  metric: { summary: 'ADSL.AGE' },
});
const ask = (by: unknown[], group: unknown = GROUP) => {
  const r = run(P, { ...body(by), group });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r as AggregateResult;
};
const ARM = { field: 'ADSL.TRT01P' };
const A = 'KVR-3318 + Chemotherapy + Biologic';

describe('range chart', () => {
  it('the statistics are the engine’s, as worked out by hand', () => {
    const m = rangeModel(ask([ARM]), body([ARM]), EN)!;
    expect(m.x.map((x) => x.key)).toEqual([A, 'Chemotherapy + Biologic', null]);
    const [a, b, none] = m.stats.map((r) => r[0]!);
    expect(a).toMatchObject({
      n: 4,
      missing: 0,
      mean: 45,
      median: 45,
      q1: 35,
      q3: 55,
      min: 30,
      max: 60,
    });
    expect(a!.sd).toBeCloseTo(Math.sqrt(500 / 3), 12);
    expect(b).toMatchObject({
      n: 3,
      missing: 1,
      mean: 44,
      median: 22,
      q1: 20,
      q3: 90,
      min: 20,
      max: 90,
    });
    expect(b!.sd).toBeCloseTo(Math.sqrt(1588), 12);
    expect(none).toEqual({
      n: 0,
      missing: 0,
      mean: null,
      sd: null,
      median: null,
      q1: null,
      q3: null,
      min: null,
      max: null,
    });
  });

  it('table: every statistic; a bucket with n = 0 writes "—"', () => {
    const b = rangeBuild(ask([ARM]), body([ARM]), 'v', EN);
    expect(b.state).toBe('chart');
    const t = b.table!;
    expect(t.columns.map((c) => c.label)).toEqual([
      'Treatment arm',
      'n',
      'Missing',
      'Mean',
      'SD',
      'Median',
      'Q1',
      'Q3',
      'Min',
      'Max',
    ]);
    expect(t.rows.map((r) => r.head)).toEqual(['KVR-3318', 'Control', 'Missing']);
    expect(t.rows[0]!.cells.map((c) => c.text)).toEqual([
      '4',
      '0',
      '45.00',
      '12.91',
      '45',
      '35',
      '55',
      '30',
      '60',
    ]);
    expect(t.rows[1]!.cells.map((c) => c.text)).toEqual([
      '3',
      '1',
      '44.00',
      '39.85',
      '22',
      '20',
      '90',
      '20',
      '90',
    ]);
    expect(t.rows[2]!.cells.map((c) => c.text)).toEqual([
      '0',
      '0',
      '—',
      '—',
      '—',
      '—',
      '—',
      '—',
      '—',
    ]);
    expect(t.rows[1]!.cells.map((c) => c.value)).toEqual([
      3,
      1,
      44,
      Math.sqrt(1588),
      22,
      20,
      90,
      20,
      90,
    ]);
  });

  it('chart: one mark per bucket with a value: min, q1, median, q3, max; the empty bucket is left off', () => {
    const b = rangeBuild(ask([ARM]), body([ARM]), 'v', EN);
    if (b.state !== 'chart') throw new Error(b.state);
    const o = b.option as {
      xAxis: { data: string[] };
      series: { data: { value: number[]; tip: string }[] }[];
    };
    // the missing bucket has nobody: not on the axis
    expect(o.xAxis.data).toEqual(['KVR-3318', 'Control']);
    expect(o.series).toHaveLength(1);
    expect(o.series[0]!.data.map((d) => d.value)).toEqual([
      [0, 30, 35, 45, 55, 60],
      [1, 20, 20, 22, 90, 90],
    ]);
    // the tooltip gives every statistic
    const tip = o.series[0]!.data[1]!.tip;
    for (const s of [
      'n',
      'Missing',
      'Mean',
      'SD',
      'Median',
      'Q1',
      'Q3',
      'Min',
      'Max',
      '39.85',
      '44.00',
    ])
      expect(tip).toContain(`>${s}<`.replace(/^>(\d)/, '>$1'));
    expect(b.legend).toEqual([]);
    expect(b.summary).toBe('Median Age by Treatment arm: KVR-3318 45, Control 22.');
  });

  it('two dimensions: one series per second-dimension bucket, a legend, n = 0 cells not drawn', () => {
    const by = [ARM, { field: 'ADSL.SEX' }];
    const b = rangeBuild(ask(by), body(by), 'h', EN);
    if (b.state !== 'chart') throw new Error(b.state);
    const o = b.option as {
      yAxis: { data: string[] };
      series: { name: string; data: { value: number[] }[] }[];
    };
    expect(o.yAxis.data).toEqual(['KVR-3318', 'Control']);
    expect(o.series.map((s) => s.name)).toEqual(['Female', 'Male']);
    // A·F: 30 50; A·M: 40 60; B·F: 20 22; B·M: 90 (and one missing age)
    expect(o.series[0]!.data.map((d) => d.value)).toEqual([
      [0, 30, 30, 40, 50, 50],
      [1, 20, 20, 21, 22, 22],
    ]);
    expect(o.series[1]!.data.map((d) => d.value)).toEqual([
      [0, 40, 40, 50, 60, 60],
      [1, 90, 90, 90, 90, 90],
    ]);
    expect(b.legend.map((l) => l.label)).toEqual(['Female', 'Male']);
    expect(b.table.rows.find((r) => r.head === 'Control · Male')!.cells[1]!.text).toBe('1');
  });

  it('a series with nobody in a bucket draws nothing there (no mark of nulls)', () => {
    const by = [ARM, { field: 'ADSL.SEX' }];
    const women = {
      v: 1,
      population: 'SCREENED',
      where: { field: 'ADSL.SEX', op: 'in', value: ['F'] },
    };
    const b = rangeBuild(ask(by, women), body(by), 'v', EN);
    if (b.state !== 'chart') throw new Error(b.state);
    const o = b.option as { series: { name: string; data: { value: unknown[] }[] }[] };
    expect(o.series.map((s) => s.name)).toEqual(['Female', 'Male']);
    expect(o.series[1]!.data).toEqual([]);
    expect(o.series[0]!.data.every((d) => d.value.every((v) => typeof v === 'number'))).toBe(true);
  });

  it('no dimension: one mark for the whole group', () => {
    const b = rangeBuild(ask([]), body([]), 'v', EN);
    if (b.state !== 'chart') throw new Error(b.state);
    const o = b.option as { series: { data: { value: number[] }[] }[] };
    // 20 22 30 40 50 60 90: median 40, Q1 22 (1.75 -> 2nd), Q3 60 (5.25 -> 6th)
    expect(o.series[0]!.data[0]!.value).toEqual([0, 20, 22, 40, 60, 90]);
    expect(b.table.rows.map((r) => r.head)).toEqual(['All patients']);
  });

  it('a group without patients, and one whose patients have no value', () => {
    const nobody = { v: 1, population: 'SCREENED', where: { or: [] } };
    expect(rangeBuild(ask([ARM], nobody), body([ARM]), 'v', EN)).toMatchObject({
      state: 'empty',
      reason: 'group',
    });
    const noAge = {
      v: 1,
      population: 'SCREENED',
      where: { field: 'ADSL.AGE', op: 'isMissing' },
    };
    expect(rangeBuild(ask([ARM], noAge), body([ARM]), 'v', EN)).toMatchObject({
      state: 'empty',
      reason: 'nodata',
    });
  });

  it('show(): the range form draws a summary only; a summary under another form is a table', () => {
    const r = ask([ARM]);
    expect(show('aggregate', r, body([ARM]), { ...DEFAULT_DRAW, form: 'range' }, EN).state).toBe(
      'chart',
    );
    expect(show('aggregate', r, body([ARM]), DEFAULT_DRAW, EN)).toMatchObject({
      state: 'empty',
      reason: 'summary',
    });
    const counts = run(P, { ...body([ARM]), metric: { count: 'subjects' }, group: GROUP });
    expect(
      show(
        'aggregate',
        counts,
        { ...body([ARM]), metric: { count: 'subjects' } },
        { ...DEFAULT_DRAW, form: 'range' },
        EN,
      ),
    ).toMatchObject({ state: 'empty', reason: 'form' });
  });

  it('numbers in the language', () => {
    const ja = ctxFor('ja');
    expect(statText('mean', 1234.5, ja)).toBe('1,234.50');
    expect(statText('median', 22, EN)).toBe('22');
    expect(statText('median', 22.25, EN)).toBe('22.25');
    expect(statText('n', 1234, EN)).toBe('1,234');
    expect(statText('sd', null, EN)).toBe('—');
  });

  it('every line is at least 3:1 on the panel, light and dark (the missing grey and light series too)', () => {
    const css = readFileSync(new URL('../../../app/globals.css', import.meta.url), 'utf8');
    const block = (start: string) => {
      const i = css.indexOf(start);
      return css.slice(i, css.indexOf('}', i));
    };
    const paletteOf = (b: string): Palette => {
      const p = { ...namePalette() };
      for (const t of CHART_TOKENS) {
        const m = new RegExp(`--cl-${t}:\\s*(#[0-9a-f]{6})`, 'i').exec(b);
        if (m) p[t] = m[1]!;
      }
      return p;
    };
    // a subject without an arm (the missing bucket is drawn) and four stages (light greys)
    const rows2 = [
      ['A', 30, 'I'],
      ['A', 40, 'II'],
      ['B', 50, 'III'],
      ['B', 60, 'IV'],
      [null, 70, 'IV'],
    ].map(([arm, age, stage], i) => ({
      USUBJID: `T-${i}`,
      TRT01P: arm === 'A' ? A : arm === 'B' ? 'Chemotherapy + Biologic' : null,
      AGE: age,
      STAGEDX: stage,
    }));
    const P2 = prepare({ datasets: { ADSL: rows2 as never } });
    const ratios: number[] = [];
    for (const start of [':root {', ":root[data-theme='dark'] {"]) {
      const palette = paletteOf(block(start));
      const ctx = { ...EN, palette };
      for (const by of [[ARM], [ARM, { field: 'ADSL.STAGEDX' }]]) {
        const r = run(P2, { ...body(by), group: GROUP });
        if (!r.ok) throw new Error('run');
        const b = rangeBuild(r as AggregateResult, body(by), 'v', ctx);
        if (b.state !== 'chart') throw new Error(b.state);
        const series = (
          b.option as {
            series: {
              data: unknown[];
              renderItem: (
                p: unknown,
                api: unknown,
              ) => { children: { type: string; style: { stroke?: string } }[] };
            }[];
          }
        ).series;
        const api = { coord: (p: number[]) => [p[0]! * 10, p[1]!], size: () => [100, 100] };
        for (const s of series)
          s.data.forEach((_, i) => {
            for (const c of s.renderItem({ dataIndex: i }, api).children)
              if (c.type !== 'rect' || c.style.stroke) {
                const k = contrastRatio(c.style.stroke!, palette['surface-panel'])!;
                ratios.push(k);
                expect(k, `${start} ${c.type} ${c.style.stroke}`).toBeGreaterThanOrEqual(3);
              }
          });
      }
    }
    expect(ratios.length).toBeGreaterThan(20);
    console.log(`RANGE LINE CONTRAST min ${Math.min(...ratios).toFixed(2)}`);
  });

  it('horizontal: the category axis keeps the dimension’s name (with its period)', () => {
    const by = [{ field: 'ADSL.TRT01P' }];
    const b = rangeBuild(ask(by), body(by), 'h', EN);
    if (b.state !== 'chart') throw new Error(b.state);
    const o = b.option as { yAxis: { name: string; type: string }; xAxis: { name: string } };
    expect(o.yAxis.type).toBe('category');
    expect(o.yAxis.name).toBe('Treatment arm');
    expect(o.xAxis.name).toBe('Age, years');
  });

  it('marks side by side are centred on their category', () => {
    for (const k of [1, 2, 3, 5]) {
      const off = bandOffsets(100, k);
      expect(off).toHaveLength(k);
      expect(off.reduce((a, b) => a + b, 0)).toBeCloseTo(0, 9);
      expect(off[0]).toBeCloseTo(-off[k - 1]!, 9);
    }
    expect(bandOffsets(100, 1)).toEqual([0]);
    // at most 28 px apart; 80% of a narrow band shared out
    expect(bandOffsets(1000, 2)).toEqual([-14, 14]);
    expect(bandOffsets(50, 2)).toEqual([-10, 10]);
  });
});
