import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTranslator } from 'next-intl';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AggregateResult, FlowResult, RunResult } from '../../../engine/aggregate/index.ts';
import { run } from '../../../engine/aggregate/index.ts';
import type {
  ForestResult,
  KmResult,
  ResponseResult,
  TteResult,
} from '../../../engine/analysis/index.ts';
import { prepare, type Prepared } from '../../../engine/query/index.ts';
import { FOREST_SUBGROUPS } from '../../../engine/targets/index.ts';
import { PUBLISHED_SEED, runPipeline } from '../../../pipeline/index.ts';
import en from '../../../i18n/en.json';
import ja from '../../../i18n/ja.json';
import zh from '../../../i18n/zh.json';
import {
  AGE_BINS,
  ARM_BY_BOR,
  ENROLMENT,
  FOREST,
  kmRequest,
  RESPONSE,
  SUBGROUPS,
  SUBSEQUENT,
  tteRequest,
} from '../../pages/requests.ts';
import { compose, type Body } from '../../views/registry.ts';
import { makeFormat, share, toMonths, type Locale } from '../format.ts';
import { makeLabels } from '../labels.ts';
import { plainMessages } from '../../analysis/plain.ts';
import {
  ARM_CTL,
  ARM_EXP,
  ARM_STYLE,
  categoryStyle,
  KM_LEVEL_STYLE,
  namePalette,
} from '../tokens.ts';
import { aggregateBuild, aggregateModel, MAX_DRAWN_CELLS } from './aggregate.ts';
import { fillStyle, TEXTURES } from './common.ts';
import { guidesCross, HATCH_ROTATION, tickCount } from '../layout.ts';
import { flowBuild, flowModel } from './flow.ts';
import { forestBuild, forestModel, forestTable } from './forest.ts';
import { columnLabels, DEFAULT_DRAW, show } from './index.ts';
import {
  GUIDE_FROM,
  KM_AXIS_LEFT,
  KM_RIGHT_BARE,
  kmBuild,
  kmModel,
  LEVEL_DASH,
  NAME_GAP,
  nameHeights,
} from './km.ts';
import { responseBuild } from './response.ts';
import { hrPlain, TIMES_FROM, tteModel, tteTable } from './tte.ts';
import type { Built, Ctx, TableModel } from './types.ts';

const MESSAGES = { en, ja, zh } as const;
function ctxFor(locale: Locale = 'en', mode: 'light' | 'dark' = 'light'): Ctx {
  const messages = MESSAGES[locale] as unknown as Record<string, unknown>;
  const t = createTranslator({ locale, messages: messages as never, namespace: 'chart' as never });
  const tt = (k: string, v?: Record<string, string | number>) =>
    (t as (a: string, b?: unknown) => string)(k, v);
  return {
    palette: namePalette(),
    labels: makeLabels(messages, tt, makeFormat(locale, tt('nr'))),
    mode,
    width: 900,
    labelWidth: 120,
  };
}
const EN = ctxFor('en');
/** The analysis page's plain language: the dictionary with `plain.overlay` laid over it. */
function ctxPlain(locale: Locale): Ctx {
  const messages = plainMessages(MESSAGES[locale] as unknown as Record<string, unknown>);
  const t = createTranslator({ locale, messages: messages as never, namespace: 'chart' as never });
  const tt = (k: string, v?: Record<string, string | number>) =>
    (t as (a: string, b?: unknown) => string)(k, v);
  return { ...ctxFor(locale), labels: makeLabels(messages, tt, makeFormat(locale, tt('nr'))) };
}

const GROUP = { v: 1, population: 'ITT', where: { and: [] } };
let P: Prepared;
const ask = <T>(body: Body, group: unknown = GROUP): T => {
  const r = run(P, compose(body, group as never));
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r as T;
};
beforeAll(() => {
  P = prepare(runPipeline(PUBLISHED_SEED).adam);
}, 60_000);

type Opt = Record<string, unknown> & { series: Record<string, unknown>[] };
const chart = (b: Built): Opt => {
  if (b.state !== 'chart') throw new Error(`not a chart: ${b.state}`);
  return b.option as Opt;
};
const tableValues = (t: TableModel) => t.rows.map((r) => r.cells.map((c) => c.value));
const dataValues = (s: Record<string, unknown>) =>
  (s['data'] as ({ value: unknown } | unknown)[]).map((d) =>
    typeof d === 'object' && d !== null && 'value' in d ? (d as { value: unknown }).value : d,
  );
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('the forest subgroups are the study design list', () => {
  it('equal FOREST_SUBGROUPS of the engine', () => {
    expect(SUBGROUPS).toEqual([...FOREST_SUBGROUPS]);
  });
});

describe('aggregate: arm × best overall response (published seed)', () => {
  let r: AggregateResult;
  beforeAll(() => {
    r = ask<AggregateResult>(ARM_BY_BOR);
  });
  it('grouped bars: one series per response, each bar the cell of the result', () => {
    const o = chart(aggregateBuild(r, ARM_BY_BOR, 'grouped', 'v', EN));
    const m = aggregateModel(r, ARM_BY_BOR, EN)!;
    const drawn = m.series.filter((s) => s.drawn);
    expect(o.series.map((s) => s['name'])).toEqual(drawn.map((s) => s.label));
    for (const [j, s] of o.series.entries()) {
      const bor = drawn[j]!.key;
      const want = r.dims[0]!.buckets.map(
        (b) => r.cells.find((c) => c.key[0] === b.key && c.key[1] === bor)!.value,
      );
      expect(dataValues(s)).toEqual(want);
    }
    // KVR-3318: CR 11, PR 140, SD 58, PD 19, NE 8 (docs/request-protocol.md §2.8)
    expect(o.series.map((s) => dataValues(s)[0])).toEqual([11, 140, 58, 19, 8]);
  });
  it('the bars of every arm add up to the arm, and the arms to the group', () => {
    const m = aggregateModel(r, ARM_BY_BOR, EN)!;
    for (const [i, x] of m.x.entries()) expect(sum(m.values[i]!)).toBe(x.margin);
    expect(sum(m.x.map((x) => x.margin))).toBe(r.group.count);
    expect(r.group.count).toBe(467);
  });
  it('response colours are the fixed tokens, NE hatched; a zero missing bucket is not drawn', () => {
    const o = chart(aggregateBuild(r, ARM_BY_BOR, 'grouped', 'v', EN));
    const fills = o.series.map(
      (s) => (s['data'] as { itemStyle: { color: string } }[])[0]!.itemStyle.color,
    );
    expect(fills).toEqual(['bor-cr', 'bor-pr', 'bor-sd', 'bor-pd', 'bor-ne']);
    const ne = (o.series[4]!['data'] as { itemStyle: { decal?: unknown } }[])[0]!.itemStyle;
    expect(ne.decal).toBeDefined();
    expect(
      (o.series[0]!['data'] as { itemStyle: { decal?: unknown } }[])[0]!.itemStyle.decal,
    ).toBeUndefined();
  });
  it('stacked: one stack; 100% stacked: each cell over its arm (the bucket value)', () => {
    const st = chart(aggregateBuild(r, ARM_BY_BOR, 'stacked', 'v', EN));
    expect(new Set(st.series.map((s) => s['stack']))).toEqual(new Set(['all']));
    const p = chart(aggregateBuild(r, ARM_BY_BOR, 'stacked100', 'v', EN));
    const m = aggregateModel(r, ARM_BY_BOR, EN)!;
    for (const [j, s] of p.series.entries())
      expect(dataValues(s)).toEqual(m.x.map((x, i) => share(m.values[i]![j]!, x.margin)));
    expect(dataValues(p.series[1]!)[0]).toBeCloseTo(140 / 236, 12);
    expect((p['yAxis'] as { max: number }).max).toBe(1);
  });
  it('100% stacked with the missing response hidden: the denominator stays the arm', () => {
    const body = {
      ...ARM_BY_BOR,
      by: [
        { field: 'ADSL.TRT01P', missing: false },
        { field: 'DERIVED.BOR', missing: false },
      ],
    };
    // a hand-made result: 10 subjects of the first arm have no response; the bucket is hidden
    const hand: AggregateResult = {
      ...r,
      dims: [
        { ...r.dims[0]!, buckets: [{ key: ARM_EXP, subjects: 20, value: 20, total: 20 }] },
        {
          ...r.dims[1]!,
          buckets: [
            { key: 'CR', subjects: 4, value: 4, total: 4 },
            { key: 'PR', subjects: 6, value: 6, total: 6 },
          ],
        },
      ],
      cells: [
        { key: [ARM_EXP, 'CR'], subjects: 4, value: 4 },
        { key: [ARM_EXP, 'PR'], subjects: 6, value: 6 },
      ],
      total: { subjects: 20, value: 20 },
      group: { population: 'ITT', base: 20, count: 20 },
    };
    const p = chart(aggregateBuild(hand, body, 'stacked100', 'v', EN));
    expect(p.series.map((s) => dataValues(s)[0])).toEqual([0.2, 0.3]);
    const b = aggregateBuild(hand, body, 'stacked100', 'v', EN);
    expect(b.state === 'chart' && b.notes).toEqual([EN.labels.t('hiddenMissing')]);
  });
  it('horizontal bars: categories on y (first at the top), square ends', () => {
    const o = chart(aggregateBuild(r, ARM_BY_BOR, 'grouped', 'h', EN));
    expect((o['yAxis'] as { type: string; inverse: boolean }).type).toBe('category');
    expect((o['yAxis'] as { inverse: boolean }).inverse).toBe(true);
    for (const s of o.series)
      for (const d of s['data'] as { itemStyle: { borderRadius: unknown } }[])
        expect(d.itemStyle.borderRadius).toBe(0);
  });
  it('horizontal bars on a phone: ticks for the width, none over another, the axis name under them (D60 ④)', () => {
    const wide = chart(aggregateBuild(r, ARM_BY_BOR, 'grouped', 'h', { ...EN, width: 311 }));
    expect((wide['xAxis'] as Opt)['splitNumber']).toBeUndefined();
    expect((wide['xAxis'] as Opt)['nameLocation']).toBe('end');
    expect((wide['grid'] as Opt)['bottom']).toBe(24);
    for (const [width, labelWidth, n] of [
      [311, 120, 2],
      [311, 230, 1],
      [560, 120, 5],
    ] as const) {
      const ctx = { ...EN, width, labelWidth, narrow: true };
      const o = chart(aggregateBuild(r, ARM_BY_BOR, 'grouped', 'h', ctx));
      const x = o['xAxis'] as Opt;
      expect(x['splitNumber'], `${width} ${labelWidth}`).toBe(n);
      expect(tickCount(width - Math.max(80, labelWidth) - 24)).toBe(n);
      expect((x['axisLabel'] as Opt)['hideOverlap']).toBe(true);
      expect(x['nameLocation']).toBe('middle');
      expect((o['grid'] as Opt)['bottom']).toBe(48);
      // the same numbers on the bars
      expect(o.series.map((s) => dataValues(s))).toEqual(wide.series.map((s) => dataValues(s)));
    }
    // vertical bars keep their layout on a phone
    const v = chart(aggregateBuild(r, ARM_BY_BOR, 'grouped', 'v', { ...EN, narrow: true }));
    expect((v['yAxis'] as Opt)['splitNumber']).toBeUndefined();
  });
  it('pie, two dimensions: one pie per arm, slices = the cells of that arm', () => {
    const o = chart(aggregateBuild(r, ARM_BY_BOR, 'pie', 'v', EN));
    expect(o.series).toHaveLength(2);
    expect(dataValues(o.series[0]!)).toEqual([11, 140, 58, 19, 8]);
    expect(dataValues(o.series[1]!)).toEqual([5, 113, 81, 24, 8]);
  });
  it('the table view holds the same numbers as the chart (one model)', () => {
    const b = aggregateBuild(r, ARM_BY_BOR, 'grouped', 'v', EN);
    const o = chart(b);
    const rows = tableValues(b.state === 'chart' ? b.table : (null as never));
    for (const [j, s] of o.series.entries())
      expect(dataValues(s)).toEqual(rows.map((row) => row[j]));
    expect(rows.map((row) => row[row.length - 1])).toEqual([236, 231]);
  });
  it('forms switch without a new request: every form from the same result', () => {
    for (const f of ['grouped', 'stacked', 'stacked100', 'pie'] as const)
      expect(aggregateBuild(r, ARM_BY_BOR, f, 'v', EN).state).toBe('chart');
  });
});

describe('aggregate: one dimension', () => {
  it('histogram: a bar per age bin, values = bucket values, the sum = the group', () => {
    const r = ask<AggregateResult>(AGE_BINS);
    const o = chart(aggregateBuild(r, AGE_BINS, 'histogram', 'v', EN));
    const buckets = r.dims[0]!.buckets.filter((b) => b.key !== null);
    // each bin a rectangle from its lower to its upper edge, height = the bucket value
    expect(dataValues(o.series[0]!)).toEqual(buckets.map((b) => [b.min, b.max, b.value]));
    expect(sum(buckets.map((b) => b.value as number))).toBe(467);
    const x = o['xAxis'] as { type: string; min: number; max: number };
    expect(x).toMatchObject({ type: 'value', min: buckets[0]!.min, max: buckets.at(-1)!.max });
    // ticks on the bin edges
    expect((o['xAxis'] as { axisTick: { customValues: number[] } }).axisTick.customValues).toEqual([
      30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90,
    ]);
  });
  it('time series: a point per month from the first to the last', () => {
    const r = ask<AggregateResult>(ENROLMENT);
    const o = chart(aggregateBuild(r, ENROLMENT, 'line', 'v', EN));
    expect(dataValues(o.series[0]!)).toHaveLength(19);
    expect(dataValues(o.series[0]!)[0]).toBe(5);
    expect((o['xAxis'] as { data: string[] }).data[0]).toBe('Sep 2022');
  });
  it('pie, one dimension: the missing bucket keeps its slice (missing colour, last)', () => {
    const hand: AggregateResult = {
      ok: true,
      type: 'aggregate',
      group: { population: 'ITT', base: 10, count: 10 },
      source: 'ADSL',
      metric: { count: 'subjects' },
      dims: [
        {
          field: 'ADSL.RASSTAT',
          kind: 'category',
          level: 'subject',
          buckets: [
            { key: 'WILD-TYPE', subjects: 5, value: 5, total: 5 },
            { key: 'MUTANT', subjects: 3, value: 3, total: 3 },
            { key: null, subjects: 2, value: 2, total: 2 },
          ],
        },
      ],
      cells: [
        { key: ['WILD-TYPE'], subjects: 5, value: 5 },
        { key: ['MUTANT'], subjects: 3, value: 3 },
        { key: [null], subjects: 2, value: 2 },
      ],
      total: { subjects: 10, value: 10 },
    };
    const body = { by: [{ field: 'ADSL.RASSTAT' }] };
    const o = chart(aggregateBuild(hand, body, 'pie', 'v', EN));
    const data = o.series[0]!['data'] as {
      name: string;
      value: number;
      itemStyle: { color: string };
    }[];
    expect(data.map((d) => d.value)).toEqual([5, 3, 2]);
    expect(data[2]!.name).toBe('Missing');
    expect(data.map((d) => d.itemStyle.color)).toEqual(['data-4', 'data-1', 'data-na']);
  });
});

describe('aggregate on a record-level source (the AE table, docs/request-protocol.md §2.8)', () => {
  const AE = {
    v: 1,
    type: 'aggregate',
    source: 'ADAE',
    where: { field: 'ADAE.TRTEMFL', op: 'is', value: 'Y' },
    by: [
      { field: 'ADAE.AEDECOD', empty: false, missing: false },
      { field: 'ADSL.TRT01A', missing: false },
    ],
    metric: { count: 'subjects' },
  };
  const SAFETY = { v: 1, population: 'SAF', where: { and: [] } };
  it('grouped horizontal bars: incidence = cell subjects over the arm total', () => {
    const r = ask<AggregateResult>(AE, SAFETY);
    const o = chart(aggregateBuild(r, AE, 'grouped', 'h', EN));
    const i = r.dims[0]!.buckets.findIndex((b) => b.key === 'Diarrhoea');
    expect(dataValues(o.series[0]!)[i]).toBe(share(129, 232));
    expect(dataValues(o.series[1]!)[i]).toBe(share(82, 228));
    expect((o['xAxis'] as { name: string }).name).toBe(EN.labels.t('rateAxis'));
    for (const s of o.series)
      for (const d of s['data'] as { itemStyle: { borderRadius: unknown } }[])
        expect(d.itemStyle.borderRadius).toBe(0);
    const m = aggregateModel(r, AE, EN)!;
    expect(m.rate).toEqual({ along: 'series', den: [232, 228] });
  });
  it('the table carries the denominators', () => {
    const r = ask<AggregateResult>(AE, SAFETY);
    const b = aggregateBuild(r, AE, 'grouped', 'h', EN);
    if (b.state !== 'chart') throw new Error();
    expect(
      b.table.rows
        .at(-1)!
        .cells.slice(0, 2)
        .map((c) => c.value),
    ).toEqual([232, 228]);
  });
  it('stacked, 100% stacked and pie are refused: a patient is in several cells', () => {
    const r = ask<AggregateResult>(AE, SAFETY);
    for (const f of ['stacked', 'stacked100', 'pie'] as const)
      expect(aggregateBuild(r, AE, f, 'v', EN)).toMatchObject({
        state: 'empty',
        reason: 'overlap',
      });
  });
  it('records are counted as records, and add up', () => {
    const body = {
      ...AE,
      by: [{ field: 'ADSL.TRT01A', missing: false }],
      metric: { count: 'records' },
    };
    const r = ask<AggregateResult>(body, SAFETY);
    const b = aggregateBuild(r, body, 'stacked', 'v', EN);
    const o = chart(b);
    expect((o['yAxis'] as { name: string }).name).toBe(EN.labels.t('records'));
    expect(sum(dataValues(o.series[0]!) as number[])).toBe(r.total.value);
  });
});

describe('aggregate states', () => {
  it('a group of 0 patients is empty (with its reason), not a chart', () => {
    const r = ask<AggregateResult>(ARM_BY_BOR, {
      v: 1,
      population: 'ITT',
      where: { or: [] },
    });
    const b = aggregateBuild(r, ARM_BY_BOR, 'grouped', 'v', EN);
    expect(b).toMatchObject({ state: 'empty', reason: 'group' });
  });
  it('more cells than can be drawn: the table only', () => {
    const body = {
      v: 1,
      type: 'aggregate',
      source: 'ADSL',
      by: [{ field: 'ADSL.AGE', bins: { width: 0.08 } }],
      metric: { count: 'subjects' },
    };
    const r = ask<AggregateResult>(body);
    expect(r.dims[0]!.buckets.length).toBeGreaterThan(MAX_DRAWN_CELLS);
    expect(aggregateBuild(r, body, 'grouped', 'v', EN)).toMatchObject({
      state: 'empty',
      reason: 'toomany',
    });
  });
  it('a summary metric is shown as a table with the engine statistics', () => {
    const body = {
      v: 1,
      type: 'aggregate',
      source: 'ADSL',
      by: [{ field: 'ADSL.TRT01P', missing: false }],
      metric: { summary: 'ADSL.AGE' },
    };
    const r = ask<AggregateResult>(body);
    const s = show('aggregate', r, body, DEFAULT_DRAW, EN);
    expect(s.state).toBe('empty');
    const t = (s as { table: TableModel }).table;
    expect(t.rows[0]!.cells[4]!.value).toBe(61); // median age, KVR-3318 arm (§2.8 example 7)
  });
  it('an invalid request shows the engine errors', () => {
    const s = show('aggregate', run(P, { v: 1, type: 'aggregate' }), {}, DEFAULT_DRAW, EN);
    expect(s.state).toBe('error');
    expect((s as { errors: { code: string }[] }).errors.map((e) => e.code)).toContain(
      'MISSING_KEY',
    );
  });
  it('a result of another type than the view: a table and a note, no crash', () => {
    const r = ask<KmResult>(kmRequest('PFS'));
    const s = show('aggregate', r, kmRequest('PFS'), DEFAULT_DRAW, EN);
    expect(s.state).toBe('wrong');
    expect((s as { table: TableModel }).table.rows).toHaveLength(2);
  });
});

describe('Kaplan-Meier', () => {
  let r: KmResult;
  beforeAll(() => {
    r = ask<KmResult>(kmRequest('PFS'));
  });
  const lines = (o: Opt) => o.series.filter((s) => s['type'] === 'line' && s['endLabel']);
  const ticks = (o: Opt) =>
    o.series.filter((s) => s['type'] === 'scatter' && s['symbol'] === 'rect');
  it('the step line of each arm is (0, 1) then every row of the result', () => {
    const o = chart(kmBuild(r, EN, { band: false }));
    for (const [i, c] of r.curves.entries())
      expect(lines(o)[i]!['data']).toEqual([
        [0, 1],
        ...c.rows.map((row) => [toMonths(row.t), row.surv]),
      ]);
  });
  it('a censoring tick at every row with a censoring, none elsewhere', () => {
    const o = chart(kmBuild(r, EN, { band: false }));
    for (const [i, c] of r.curves.entries()) {
      const want = c.rows
        .filter((row) => row.nCensor > 0)
        .map((row) => [toMonths(row.t), row.surv]);
      expect(ticks(o)[i]!['data']).toEqual(want);
      expect(want.length).toBeGreaterThan(10);
    }
  });
  it('the risk table equals atRisk cell by cell, at the result times', () => {
    const b = kmBuild(r, EN, { band: false });
    if (b.state !== 'chart') throw new Error();
    for (const [i, c] of r.curves.entries())
      expect(tableValues(b.table)[i]!.slice(4)).toEqual(c.atRisk.map((a) => a.n));
    expect(r.curves[0]!.atRisk[0]).toEqual({ t: 0, n: 236 });
    expect(b.table.columns.slice(5).length).toBe(r.riskTimes.length);
  });
  it('the names of the curves never overlap: at least one name apart, order kept', () => {
    const gap = NAME_GAP;
    for (const ends of [
      [0.2, 0.21, 0.22, 0.5, 0.05, 0.0, 0.0, 0.01, 0.9],
      [1, 1, 1],
      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      [0.5],
    ]) {
      const ys = nameHeights(ends);
      const order = ends.map((y, i) => i).sort((a, b) => ends[b]! - ends[a]! || a - b);
      for (let k = 1; k < order.length; k++)
        expect(ys[order[k - 1]!]! - ys[order[k]!]!).toBeGreaterThanOrEqual(gap - 1e-12);
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    }
    expect(nameHeights([0.3, 0.7])).toEqual([0.3, 0.7]);
  });
  it('arms: the names stay at the end of each curve (no column)', () => {
    const o = chart(kmBuild(r, EN, { band: false }));
    for (const s of lines(o)) expect((s['endLabel'] as Opt)['show']).toBe(true);
    expect((o['grid'] as Opt)['right']).toBe(96);
    // no guide lines for the arms
    expect(
      o.series.filter(
        (s) => s['type'] === 'line' && !s['endLabel'] && !s['markLine'] && !s['stack'],
      ),
    ).toEqual([]);
  });
  it('the gap between names comes from the name size and the chart height', () => {
    expect(NAME_GAP).toBeCloseTo((14 + 5) / (360 - 30 - 44), 12);
  });
  it('arms: the fixed colour and line type (control 6-4 dashed)', () => {
    const o = chart(kmBuild(r, EN, { band: false }));
    const style = lines(o).map((s) => s['lineStyle']);
    expect(style).toEqual([
      { color: 'arm-exp', width: 2, type: 'solid' },
      { color: 'arm-ctl', width: 2, type: [6, 4] },
    ]);
  });
  it('curves by another field: each its own line type, also in the legend (not colour alone)', () => {
    for (const by of ['ADSL.SEX', 'ADSL.ECOGBL', 'ADSL.REGION1', 'ADSL.AGEGR1'])
      for (const ep of ['PFS', 'DOR'] as const) {
        const k = ask<KmResult>({ v: 1, type: 'km', param: ep, by });
        const b = kmBuild(k, EN, { band: false });
        const types = lines(chart(b)).map((s) => JSON.stringify((s['lineStyle'] as Opt)['type']));
        expect(types.length, by).toBeGreaterThan(1);
        expect(new Set(types).size, `${by} ${ep}`).toBe(types.length);
        if (b.state === 'chart')
          expect(b.legend.map((l) => JSON.stringify(l.dash ?? 'solid'))).toEqual(types);
      }
  });
  it('a level no patient of the group has is not drawn (not a flat line at 100%); the table keeps it', () => {
    for (const [by, drawn] of [
      ['ADSL.ECOGBL', 2],
      ['ADSL.DCSREAS', null],
    ] as const) {
      const k = ask<KmResult>({ v: 1, type: 'km', param: 'OS', by });
      const withPatients = k.curves.filter((c) => c.n > 0).length;
      expect(k.curves.length, by).toBeGreaterThan(withPatients);
      if (drawn !== null) expect(withPatients).toBe(drawn);
      const b = kmBuild(k, EN, { band: false });
      if (b.state !== 'chart') throw new Error(by);
      const ls = lines(chart(b));
      expect(ls.length, by).toBe(withPatients);
      expect(b.legend.length).toBe(withPatients);
      expect(ticks(chart(b)).length).toBe(withPatients);
      // line types by the place among the curves drawn: the first solid, then 6-4, ...
      expect(ls.map((s) => (s['lineStyle'] as Opt)['type'])).toEqual(
        LEVEL_DASH.slice(0, withPatients).map((d) => d ?? 'solid'),
      );
      expect(b.table.rows.length).toBe(k.curves.length);
      // and said in words under the chart (after the note on the medians, with more than two)
      const notDrawn = b.notes!.filter((n) => /^Not drawn, no patients in the group: /.test(n));
      expect(notDrawn).toHaveLength(1);
      expect(b.notes!.at(-1)).toBe(notDrawn[0]);
      // the crosshair and the risk table read the drawn curves only, each at its own place
      const m = kmModel(k, EN);
      expect(m.curves.every((c) => k.curves[c.index]!.n > 0)).toBe(true);
      expect(m.allCurves.length).toBe(k.curves.length);
    }
  });
  it('every drawn curve is named, the names kept apart (not by colour alone)', () => {
    for (const by of ['ADSL.SEX', 'ADSL.PRIMSITE', 'ADSL.COUNTRY']) {
      const k = ask<KmResult>({ v: 1, type: 'km', param: 'PFS', by });
      const o = chart(kmBuild(k, EN, { band: false }));
      const ls = lines(o);
      const drawn = k.curves.filter((c) => c.n > 0).length;
      expect(ls.length).toBe(drawn);
      // by another field: one series of names right of the plot, at each curve's end
      const names = o.series.filter(
        (s) =>
          s['type'] === 'scatter' &&
          Array.isArray(s['data']) &&
          (s['data'] as { name?: string }[]).some((d) => typeof d?.name === 'string'),
      );
      expect(names, by).toHaveLength(1);
      const data = names[0]!['data'] as { name: string; value: number[] }[];
      expect(data.map((d) => d.name)).toEqual(ls.map((s) => s['name']));
      const xMax = ((o['xAxis'] as Opt)['max'] as number)!;
      const guides = o.series.filter(
        (s) =>
          s['type'] === 'line' &&
          !s['endLabel'] &&
          Array.isArray(s['data']) &&
          (s['data'] as unknown[]).length === 2,
      );
      ls.forEach((s, i) => {
        const line = s['data'] as number[][];
        const [xEnd, yEnd] = line[line.length - 1]!;
        const y = data[i]!.value[1]!;
        const guide = guides.find(
          (g) =>
            JSON.stringify(g['data']) ===
            JSON.stringify([
              [xEnd, yEnd],
              [xMax, y],
            ]),
        );
        // at its curve's end, or joined to it by a guide line
        if (Math.abs(y - yEnd!) > GUIDE_FROM || xMax - xEnd! > 1)
          expect(guide, `${by} ${String(s['name'])}`).toBeDefined();
        else expect(Math.abs(y - yEnd!)).toBeLessThanOrEqual(GUIDE_FROM);
        expect((s['endLabel'] as Opt)['show']).toBe(false);
      });
    }
  });
  // the label series over the plot: "Median" (or "not reached") at (0, 0.5), then the medians
  const medianLabels = (o: Opt) =>
    (
      o.series.find(
        (s) =>
          s['type'] === 'scatter' &&
          JSON.stringify((s['data'] as { value?: unknown }[])[0]?.value) === '[0,0.5]',
      )!['data'] as { value: number[]; label: { formatter: string } }[]
    ).slice(1);
  it('more than two curves: no median numbers on the plot, their lines kept, a note points to the table (D60 ②)', () => {
    for (const by of ['ADSL.COUNTRY', 'ADSL.PRIMSITE', 'ADSL.RACE', 'ADSL.REGION1']) {
      const k = ask<KmResult>({ v: 1, type: 'km', param: 'PFS', by });
      const b = kmBuild(k, EN, { band: false });
      if (b.state !== 'chart') throw new Error(by);
      const drawn = k.curves.filter((c) => c.n > 0);
      expect(drawn.length, by).toBeGreaterThan(2);
      const reached = drawn.filter((c) => c.median.t !== null);
      expect(reached.length, by).toBeGreaterThan(0);
      expect(medianLabels(chart(b)), by).toEqual([]);
      // one vertical line per median reached, in its curve's colour
      const ml = chart(b).series.find((s) => s['markLine'])!['markLine'] as {
        data: [{ coord: number[] }, { coord: number[] }][];
      };
      expect(ml.data.length, by).toBe(reached.length + 1);
      expect(b.notes?.[0], by).toBe('Medians in the Table view');
      // the numbers are in the table view
      expect(b.table.rows.map((row) => row.cells[2]!.value)).toEqual(
        k.curves.map((c) => c.median.t),
      );
    }
  });
  it('one or two curves keep their median numbers and have no such note', () => {
    for (const by of [null, 'ADSL.SEX', 'ADSL.AGEGR1']) {
      const k = by === null ? r : ask<KmResult>({ v: 1, type: 'km', param: 'PFS', by });
      const b = kmBuild(k, EN, { band: false });
      if (b.state !== 'chart') throw new Error(String(by));
      const reached = k.curves.filter((c) => c.n > 0 && c.median.t !== null);
      expect(
        medianLabels(chart(b)).map((d) => d.label.formatter),
        String(by),
      ).toEqual(
        reached
          .map((c) => c.median.t!)
          .sort((a, b) => a - b)
          .map((t) => EN.labels.fmt.months(t)),
      );
      expect(reached.length, String(by)).toBeGreaterThan(0);
      expect(b.notes ?? [], String(by)).not.toContain('Medians in the Table view');
    }
  });
  it('the guide lines from the curves to their names never cross (D60 ②)', () => {
    for (const by of ['ADSL.COUNTRY', 'ADSL.PRIMSITE', 'ADSL.RACE', 'ADSL.REGION1'])
      for (const param of ['PFS', 'OS', 'DOR']) {
        const k = ask<KmResult>({ v: 1, type: 'km', param, by });
        const o = chart(kmBuild(k, EN, { band: false }));
        const xMax = (o['xAxis'] as Opt)['max'] as number;
        const guides = o.series
          .filter(
            (s) =>
              s['type'] === 'line' &&
              !s['endLabel'] &&
              !s['markLine'] &&
              !s['stack'] &&
              (s['data'] as unknown[]).length === 2,
          )
          .map((s) => {
            const [[x, y], [, h]] = s['data'] as [[number, number], [number, number]];
            return [x, y, h] as [number, number, number];
          });
        for (let i = 0; i < guides.length; i++)
          for (let j = i + 1; j < guides.length; j++)
            expect(guidesCross(guides[i]!, guides[j]!, xMax), `${by} ${param} ${i} ${j}`).toBe(
              false,
            );
      }
    // two curves ending at 0 at different times: the one ending sooner is named higher
    const ys = nameHeights([0, 0], [20, 10], 25);
    expect(ys[1]!).toBeGreaterThan(ys[0]!);
    // a curve ending low just before the end, one ending at 0 long before: names trade places
    const [a, b] = nameHeights([0.08, 0], [24.8, 19.4], 25.4);
    expect(guidesCross([24.8, 0.08, a!], [19.4, 0, b!], 25.4)).toBe(false);
  });
  it('the crossing test: two guides from the same height to swapped names cross, parallel ones not', () => {
    expect(guidesCross([10, 0, 0.5], [20, 0, 0.2], 25)).toBe(false);
    expect(guidesCross([10, 0, 0.2], [20, 0.3, 0.5], 25)).toBe(false);
    expect(guidesCross([10, 0, 0.5], [20, 0.4, 0.2], 25)).toBe(true);
  });
  it('on a phone, curves by another field have no column of names: the legend names them (D60 ④)', () => {
    const phone = { ...EN, narrow: true };
    for (const by of ['ADSL.COUNTRY', 'ADSL.SEX']) {
      const k = ask<KmResult>({ v: 1, type: 'km', param: 'PFS', by });
      const b = kmBuild(k, phone, { band: false });
      if (b.state !== 'chart') throw new Error(by);
      const o = chart(b);
      // no names: neither at the ends nor in a column, no guide lines
      for (const s of lines(o)) expect((s['endLabel'] as Opt)['show']).toBe(false);
      expect(
        o.series.filter((s) =>
          (s['data'] as { name?: string }[] | undefined)?.some?.(
            (d) => typeof d?.name === 'string',
          ),
        ),
      ).toEqual([]);
      expect(
        o.series.filter(
          (s) => s['type'] === 'line' && !s['endLabel'] && !s['markLine'] && !s['stack'],
        ),
      ).toEqual([]);
      expect((o['grid'] as Opt)['right']).toBe(KM_RIGHT_BARE);
      expect(b.legend.map((l) => l.label)).toEqual(lines(o).map((s) => s['name']));
    }
    // the arms too (D61 ⑤): no names at the curves' ends, the narrow margin; from 600 px they
    // keep their names and margin
    const o = chart(kmBuild(r, phone, { band: false }));
    for (const s of lines(o)) expect((s['endLabel'] as Opt)['show']).toBe(false);
    expect((o['grid'] as Opt)['right']).toBe(KM_RIGHT_BARE);
    const w = chart(kmBuild(r, EN, { band: false }));
    for (const s of lines(w)) expect((s['endLabel'] as Opt)['show']).toBe(true);
    expect((w['grid'] as Opt)['right']).toBe(96);
  });
  it('on a phone, every KM chart starts after the y axis labels (D61 ① ⑤)', () => {
    const phone = { ...EN, narrow: true, labelWidth: 300 };
    for (const by of ['ADSL.RACE', 'ADSL.COUNTRY', 'ADSL.SEX']) {
      const k = ask<KmResult>({ v: 1, type: 'km', param: 'PFS', by });
      // the long names' label column does not set the left margin on a phone ...
      expect((chart(kmBuild(k, phone, { band: false }))['grid'] as Opt)['left']).toBe(KM_AXIS_LEFT);
      // ... from 600 px it still does
      const wide = { ...EN, labelWidth: 300 };
      expect((chart(kmBuild(k, wide, { band: false }))['grid'] as Opt)['left']).toBe(300);
    }
    // the arms too; from 600 px their label column
    expect((chart(kmBuild(r, phone, { band: false }))['grid'] as Opt)['left']).toBe(KM_AXIS_LEFT);
    expect(
      (chart(kmBuild(r, { ...EN, labelWidth: 300 }, { band: false }))['grid'] as Opt)['left'],
    ).toBe(300);
    // two curves on a phone: the median numbers are still written
    const meds = chart(kmBuild(r, phone, { band: false })).series.flatMap((s) =>
      ((s['data'] as { label?: { formatter?: unknown } }[] | undefined) ?? []).map(
        (d) => d?.label?.formatter,
      ),
    );
    expect(meds.filter((x) => typeof x === 'string' && /^\d+\.\d$/.test(x)).length).toBe(2);
  });
  it('curves by another field: a colour of their own by place, repeating after four, never an arm colour', () => {
    const arms = new Set(Object.values(ARM_STYLE).flatMap((s) => [s.token, s.wash]));
    for (const by of ['ADSL.SEX', 'ADSL.ECOGBL', 'ADSL.PRIMSITE', 'ADSL.COUNTRY'])
      for (const band of [false, true]) {
        const k = ask<KmResult>({ v: 1, type: 'km', param: 'PFS', by });
        const b = kmBuild(k, EN, { band });
        if (b.state !== 'chart') throw new Error(by);
        const o = chart(b);
        const colours = lines(o).map((s) => (s['lineStyle'] as Opt)['color'] as string);
        const drawn = k.curves.filter((c) => c.n > 0).length;
        expect(colours, by).toEqual(
          Array.from({ length: drawn }, (_, i) => KM_LEVEL_STYLE[i % KM_LEVEL_STYLE.length]!.token),
        );
        for (const [i, c] of colours.entries()) {
          expect(c, by).toMatch(/^cat-\d$/);
          expect(arms.has(c as never), by).toBe(false);
          if (i > 0) expect(c, `${by} ${i}`).not.toBe(colours[i - 1]);
        }
        // the line type still differs where the colour repeats (twenty pairs before a repeat)
        const pairs = lines(o).map((s) => JSON.stringify(s['lineStyle'] as Opt));
        expect(new Set(pairs).size, by).toBe(drawn);
        // the legend, the censoring ticks and the median guides follow the curve's colour
        expect(b.legend.map((l) => l.token)).toEqual(colours);
        expect(ticks(o).map((s) => (s['itemStyle'] as Opt)['color'])).toEqual(colours);
        const ml = o.series.find((s) => s['markLine'])!['markLine'] as {
          data: { lineStyle?: { color: string } }[][];
        };
        for (const d of ml.data.slice(1)) expect(colours).toContain(d[0]!.lineStyle!.color);
        // the band is a wash of the curve's colour
        if (band) {
          const washes = o.series
            .filter((s) => s['areaStyle'])
            .map((s) => (s['areaStyle'] as Opt)['color']);
          expect(washes.length, by).toBeGreaterThan(0);
          for (const w of washes) expect(w).toMatch(/^cat-\d-wash$/);
        }
        // the model the risk table and the reading draw from carries the same colours
        expect(kmModel(k, EN).curves.map((c) => c.token)).toEqual(colours);
        // the guide lines to the names stay neutral
        const guides = o.series.filter(
          (s) => s['type'] === 'line' && !s['endLabel'] && (s['lineStyle'] as Opt)?.['width'] === 1,
        );
        for (const g of guides) expect((g['lineStyle'] as Opt)['color']).toBe('line-axis');
      }
  });
  it('the arms and the single curve keep their colours', () => {
    expect(
      lines(chart(kmBuild(r, EN, { band: true }))).map((s) => (s['lineStyle'] as Opt)['color']),
    ).toEqual(['arm-exp', 'arm-ctl']);
    const all = ask<KmResult>({ v: 1, type: 'km', param: 'PFS' });
    expect(
      lines(chart(kmBuild(all, EN, { band: false }))).map((s) => (s['lineStyle'] as Opt)['color']),
    ).toEqual(['data-1']);
  });
  it('a missing value keeps the neutral missing colour, and takes a place in the cycle', () => {
    const sex = ask<KmResult>({ v: 1, type: 'km', param: 'PFS', by: 'ADSL.SEX' });
    const k: KmResult = {
      ...sex,
      curves: [sex.curves[0]!, { ...sex.curves[1]!, key: null, missing: true }, sex.curves[1]!],
    };
    const m = kmModel(k, EN);
    expect(m.curves.map((c) => [c.token, c.wash])).toEqual([
      ['cat-1', 'cat-1-wash'],
      ['data-na', null],
      ['cat-3', 'cat-3-wash'],
    ]);
  });
  it('median guides at the engine medians (PFS 11.2 and 9.3 months)', () => {
    const o = chart(kmBuild(r, EN, { band: false }));
    const ml = o.series.find((s) => s['markLine'])!['markLine'] as { data: unknown[] };
    expect(ml.data).toHaveLength(3);
    const xs = (ml.data.slice(1) as { coord: number[] }[][]).map((d) => d[0]!.coord[0]);
    expect(xs.map((x) => x!.toFixed(1)).sort()).toEqual(['11.2', '9.3'].sort());
  });
  it('OS medians not reached: no median line, NR in the label and the table', () => {
    const os = ask<KmResult>(kmRequest('OS'));
    expect(os.curves.every((c) => c.median.t === null)).toBe(true);
    const b = kmBuild(os, EN, { band: false });
    const o = chart(b);
    const ml = o.series.find((s) => s['markLine'])!['markLine'] as { data: unknown[] };
    expect(ml.data).toEqual([]);
    expect(JSON.stringify(o)).toContain('Median not reached (NR)');
    if (b.state === 'chart')
      expect(b.table.rows.map((row) => row.cells[2]!.text)).toEqual(['NR', 'NR']);
  });
  it('the median is the engine field, even when the rows would suggest another', () => {
    const hand: KmResult = {
      ...r,
      curves: r.curves.map((c) => ({ ...c, median: { t: 100, lower: 50, upper: 150 } })),
    };
    const o = chart(kmBuild(hand, EN, { band: false }));
    const ml = o.series.find((s) => s['markLine'])!['markLine'] as {
      data: { coord: number[] }[][];
    };
    expect(ml.data[1]![0]!.coord[0]).toBe(toMonths(100));
  });
  it('the confidence band comes from lower / upper of the rows', () => {
    const o = chart(kmBuild(r, EN, { band: true }));
    const band = o.series.filter((s) => s['stack'] === 'band0');
    const rows = r.curves[0]!.rows.filter((row) => row.lower !== null && row.upper !== null);
    expect(band[0]!['data']).toEqual(rows.map((row) => [toMonths(row.t), row.lower]));
    expect(band[1]!['data']).toEqual(rows.map((row) => [toMonths(row.t), row.upper! - row.lower!]));
    expect(chart(kmBuild(r, EN, { band: false })).series.some((s) => s['stack'])).toBe(false);
  });
});

describe('forest plot', () => {
  let r: ForestResult;
  beforeAll(() => {
    r = ask<ForestResult>(FOREST);
  });
  const data = (o: Opt) =>
    o.series[0]!['data'] as { value: (number | null)[]; status: string | null }[];
  it('a log axis and the reference line at 1', () => {
    const o = chart(forestBuild(r, EN, { hideEmpty: true }));
    expect((o['xAxis'] as { type: string }).type).toBe('log');
    const ml = o.series[1]!['markLine'] as { data: { xAxis: number }[] };
    expect(ml.data).toEqual([{ xAxis: 1 }]);
  });
  it('every ok row: the point and interval of the result; other rows: no point', () => {
    const o = chart(forestBuild(r, EN, { hideEmpty: false }));
    const rows = [r.overall!, ...r.rows];
    const d = data(o).filter((x) => x.status !== null);
    expect(d).toHaveLength(rows.length);
    for (const [i, row] of rows.entries()) {
      if (row.status === 'ok')
        expect(d[i]!.value).toEqual([row.hr, expect.any(Number), row.lower, row.upper]);
      else expect(d[i]!.value[0]).toBeNull();
    }
    expect(rows.some((row) => row.status !== 'ok')).toBe(true); // ECOG 2-4: empty
  });
  it('renderItem draws a point only for ok rows, at the HR (direction: other ÷ reference)', () => {
    const o = chart(forestBuild(r, EN, { hideEmpty: false }));
    const render = o.series[0]!['renderItem'] as (
      p: unknown,
      api: unknown,
    ) => { children: { type: string; name?: string; shape?: { x: number } }[] };
    const api = {
      value: () => null,
      coord: ([x, y]: [number, number]) => [x * 100, y * 10],
      getWidth: () => 1000,
    };
    const rows = [r.overall!, ...r.rows];
    let seen = 0;
    data(o).forEach((d, i) => {
      if (d.status === null) return;
      const row = rows[seen++]!;
      const pt = render({ dataIndex: i }, api).children.filter((c) => c.name === 'point');
      expect(pt.length).toBe(row.status === 'ok' ? 1 : 0);
      if (row.status === 'ok')
        expect(pt[0]!.shape!.x).toBeCloseTo(row.hr! * 100 - (i === 0 ? 5 : 4), 9);
    });
    expect(r.overall!.hr!).toBeLessThan(1);
    const b = forestBuild(r, EN, { hideEmpty: true });
    if (b.state === 'chart') expect(b.footer).toEqual(['favours KVR-3318', 'favours Control']);
  });
  it('levels with n = 0 can be folded away', () => {
    const all = forestBuild(r, EN, { hideEmpty: false });
    const some = forestBuild(r, EN, { hideEmpty: true });
    const n = (b: Built) => (b.state === 'chart' ? b.table.rows.length : 0);
    expect(n(all) - n(some)).toBe(r.rows.filter((x) => x.n === 0).length);
    expect(n(all)).toBe(29); // overall + 28 rows (docs/request-protocol.md §4.6, example 11)
  });
  it('a comparison status instead of a plot (one arm only)', () => {
    const one = ask<ForestResult>(FOREST, {
      v: 1,
      population: 'ITT',
      where: { field: 'ADSL.TRT01P', op: 'in', value: [ARM_EXP] },
    });
    const b = forestBuild(one, EN, { hideEmpty: true });
    expect(b.state).toBe('status');
    expect((b as { text: string }).text).toBe(EN.labels.t('status.levels'));
  });
});

describe('Sankey (flow)', () => {
  let r: FlowResult;
  beforeAll(() => {
    r = ask<FlowResult>(SUBSEQUENT);
  });
  it('every link of the result with subjects is drawn, with its count', () => {
    const o = chart(flowBuild(r, EN));
    const links = o.series[0]!['links'] as { value: number }[];
    expect(links.map((l) => l.value)).toEqual(
      r.links.filter((l) => l.subjects > 0).map((l) => l.subjects),
    );
  });
  it('conservation: into and out of every node the links sum to the node', () => {
    const m = flowModel(r, EN);
    for (const n of m.nodes) {
      const out = sum(m.links.filter((l) => l.source === n.id).map((l) => l.subjects));
      const inn = sum(m.links.filter((l) => l.target === n.id).map((l) => l.subjects));
      if (n.step < m.steps.length - 1) expect(out).toBe(n.subjects);
      if (n.step > 0) expect(inn).toBe(n.subjects);
    }
    for (const s of m.steps) expect(s.subjects).toBe(467);
  });
  it('arm nodes and their links take the arm colour; other links are neutral', () => {
    const o = chart(flowBuild(r, EN));
    const nodes = o.series[0]!['data'] as { name: string; itemStyle: { color: string } }[];
    expect(nodes.filter((n) => n.name.startsWith('0:')).map((n) => n.itemStyle.color)).toEqual([
      'arm-exp',
      'arm-ctl',
    ]);
    const links = o.series[0]!['links'] as { source: string; lineStyle: { color: string } }[];
    for (const l of links)
      expect(l.lineStyle.color).toBe(
        l.source.startsWith('0:') ? (l.source.includes('KVR') ? 'arm-exp' : 'arm-ctl') : 'data-3',
      );
  });
  it('below 768 px (`stack`) the steps are stacked in pairs, whatever the phone flag (T-8)', () => {
    const pairs = (o: Opt) => o.series.length;
    expect(pairs(chart(flowBuild(r, { ...EN, width: 640, stack: true })))).toBe(2);
    expect(pairs(chart(flowBuild(r, { ...EN, width: 340, stack: true, narrow: true })))).toBe(2);
    expect(pairs(chart(flowBuild(r, { ...EN, width: 900, narrow: true })))).toBe(1);
    expect(pairs(chart(flowBuild(r, EN)))).toBe(1);
  });
  it('the table lists every node and link count', () => {
    const b = flowBuild(r, EN);
    if (b.state !== 'chart') throw new Error();
    expect(b.table.rows).toHaveLength(r.nodes.length + r.links.length);
    expect(tableValues(b.table).map((x) => x[0])).toEqual([
      ...r.nodes.map((n) => n.subjects),
      ...r.links.map((l) => l.subjects),
    ]);
  });
});

describe('best overall response', () => {
  let r: ResponseResult;
  beforeAll(() => {
    r = ask<ResponseResult>(RESPONSE);
  });
  it('segments: each count over its row n; NE hatched', () => {
    const o = chart(responseBuild(r, EN));
    for (const [j, c] of (['CR', 'PR', 'SD', 'PD', 'NE'] as const).entries())
      expect(dataValues(o.series[j]!)).toEqual(r.rows.map((row) => share(row.counts[c], row.n)));
    expect((o.series[4]!['itemStyle'] as { decal?: unknown }).decal).toBeDefined();
  });
  it('ORR, its interval and the difference are the engine values', () => {
    const b = responseBuild(r, EN);
    if (b.state !== 'chart') throw new Error();
    expect(b.notes).toEqual([
      'KVR-3318: objective response rate (ORR) 64.0% (95% CI 57.5%–70.1%)',
      'Control: objective response rate (ORR) 51.1% (95% CI 44.4%–57.7%)',
      'Difference +12.9 percentage points (95% CI +4.0 to +21.8)',
    ]);
  });
  it('the ORR shown is orr.estimate, never recomputed from the counts', () => {
    const hand: ResponseResult = {
      ...r,
      rows: r.rows.map((row) => ({ ...row, orr: { ...row.orr, estimate: 0.5 } })),
    };
    const b = responseBuild(hand, EN);
    if (b.state !== 'chart') throw new Error();
    expect(b.notes![0]).toContain('50.0%');
    // the ORR row of the counts table
    const orrRow = b.table.rows.find((row) => row.head === EN.labels.t('response.orr'))!;
    expect(orrRow.cells.map((c) => c.value)).toEqual([0.5, 0.5]);
  });
});

describe('tte readout', () => {
  it('PFS: HR, interval, p as the engine returned them', () => {
    const r = ask<TteResult>(tteRequest('PFS'));
    const m = tteModel(r, EN);
    expect(m.hr).toEqual({ estimate: r.hr!.estimate, lower: r.hr!.lower, upper: r.hr!.upper });
    expect(EN.labels.fmt.hr(m.hr!.estimate)).toBe('0.73');
    expect(EN.labels.fmt.p(m.p)).toBe('0.008');
  });
  it('a status in words when the ratio cannot be estimated', () => {
    const r = ask<TteResult>(tteRequest('PFS'), {
      v: 1,
      population: 'ITT',
      where: { field: 'ADSL.TRT01P', op: 'in', value: [ARM_EXP] },
    });
    const m = tteModel(r, EN);
    expect(m.hr).toBeNull();
    expect(m.status).toBe('levels');
  });
  it('monotone likelihood: the engine status is kept', () => {
    const hand = {
      ...ask<TteResult>(tteRequest('PFS')),
      hr: { estimate: null, lower: null, upper: null },
      cox: { status: 'monotone-likelihood' },
    } as unknown as TteResult;
    expect(tteModel(hand, EN)).toMatchObject({ hr: null, status: 'monotone-likelihood' });
  });
});

describe('one colour and one line type per arm, in every chart', () => {
  it('the arm style map', () => {
    expect(ARM_STYLE[ARM_EXP]).toMatchObject({ token: 'arm-exp', dash: null });
    expect(ARM_STYLE[ARM_CTL]).toMatchObject({ token: 'arm-ctl', dash: [6, 4] });
  });
  it('KM, flow, response, tte and arm-coloured bars agree', () => {
    const km = kmBuild(ask<KmResult>(kmRequest('PFS')), EN, { band: false });
    if (km.state !== 'chart') throw new Error();
    expect(km.legend.map((l) => [l.token, l.dash])).toEqual([
      ['arm-exp', null],
      ['arm-ctl', [6, 4]],
    ]);
    const tte = tteModel(ask<TteResult>(tteRequest('PFS')), EN);
    expect(tte.arms.map((a) => [a.token, a.dash])).toEqual([
      ['arm-exp', null],
      ['arm-ctl', [6, 4]],
    ]);
    const body = {
      v: 1,
      type: 'aggregate',
      source: 'ADSL',
      by: [{ field: 'ADSL.SEX' }, { field: 'ADSL.TRT01P', missing: false }],
      metric: { count: 'subjects' },
    };
    const agg = aggregateBuild(ask<AggregateResult>(body), body, 'grouped', 'h', EN);
    if (agg.state !== 'chart') throw new Error();
    expect(agg.legend.filter((l) => !l.ghost).map((l) => l.token)).toEqual(['arm-exp', 'arm-ctl']);
  });
});

describe('three languages', () => {
  it('labels and numbers follow the language', () => {
    const r = ask<KmResult>(kmRequest('PFS'));
    const want = {
      en: ['KVR-3318', 'Control'],
      ja: ['KVR-3318 群', '対照群'],
      zh: ['KVR-3318 组', '对照组'],
    };
    for (const l of ['en', 'ja', 'zh'] as const) {
      const ctx = ctxFor(l);
      expect(columnLabels(r, ctx)).toEqual(want[l]);
      const o = chart(kmBuild(r, ctx, { band: false }));
      expect((o['xAxis'] as { name: string }).name).toBe(ctx.labels.t('km.x'));
    }
    expect(ctxFor('ja').labels.t('km.x')).toBe('ランダム化からの月数');
    expect(ctxFor('zh').labels.t('km.x')).toBe('随机化后月数');
    expect(ctxFor('ja').labels.fmt.int(1234)).toBe('1,234');
    expect(ctxFor('en').labels.fmt.month('2023-03-01')).toBe('Mar 2023');
    expect(ctxFor('ja').labels.fmt.month('2023-03-01')).toBe('2023年3月');
    expect(ctxFor('zh').labels.value('DERIVED.BOR', 'PR')).toBe('部分缓解');
  });
  it('display rules: months, HR, p, percent, NR', () => {
    const f = makeFormat('en');
    expect(f.months(341)).toBe('11.2');
    expect(f.months(null)).toBe('NR');
    expect(f.hr(0.7264)).toBe('0.73');
    expect(f.p(0.0079)).toBe('0.008');
    expect(f.p(0.0004)).toBe('< 0.001');
    expect(f.pct(0.64)).toBe('64.0%');
    expect(f.range(0.572, 0.921, f.hr)).toBe('0.57–0.92');
    expect(f.points(-0.05)).toBe('−5.0');
  });
  it('a value without a translation shows the stored value, a field without one its ADaM label', () => {
    expect(EN.labels.value('ADSL.COUNTRY', 'JPN')).toBe('Japan');
    expect(EN.labels.field('ADTR.PCHG')).toBe('Change from baseline, %');
    // the same with the entries taken out of the dictionary
    const { values, fields, ...rest } = en as unknown as Record<string, Record<string, unknown>>;
    const bare = {
      ...rest,
      values: { ...values, ADSL_COUNTRY: undefined },
      fields: { ...fields, ADTR_PCHG: undefined },
    };
    const t = createTranslator({
      locale: 'en',
      messages: bare as never,
      namespace: 'chart' as never,
    });
    const tt = (k: string, v?: Record<string, string | number>) =>
      (t as (a: string, b?: unknown) => string)(k, v);
    const L = makeLabels(bare, tt, makeFormat('en', tt('nr')));
    expect(L.value('ADSL.COUNTRY', 'JPN')).toBe('JPN');
    expect(L.field('ADTR.PCHG')).toBe('Percent Change from Baseline');
    expect(EN.labels.value('ADSL.SUBL2C', null)).toBe('No progression recorded');
    expect(EN.labels.value('ADSL.SEX', null)).toBe('Missing');
  });
});

describe('the chart layer computes no statistics', () => {
  const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
  const dir = join(ROOT, 'src/ui/charts/build');
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
  it.each(files)('%s divides nothing and uses no statistical function', (f) => {
    const src = readFileSync(join(dir, f), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
      .replace(/'[^'\n]*'|`[^`\n]*`/g, "''");
    expect(src.match(/[\w)\]]\s*\/\s*[\w(]/g) ?? []).toEqual([]);
    expect(src.match(/Math\.(log|exp|sqrt|pow|round)/g) ?? []).toEqual([]);
  });
  it('no file of the interface imports the statistics core', () => {
    const ui = join(ROOT, 'src/ui');
    const all = readdirSync(ui, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile() && /\.tsx?$/.test(e.name) && !e.name.endsWith('.test.ts'))
      .map((e) => readFileSync(join(e.parentPath, e.name), 'utf8'));
    for (const src of all) expect(src).not.toMatch(/engine\/stats/);
  });
  it('performance.now is not used in the engine or the pipeline', () => {
    for (const layer of ['src/engine', 'src/pipeline']) {
      const d = join(ROOT, layer);
      for (const e of readdirSync(d, { recursive: true, withFileTypes: true }))
        if (e.isFile() && e.name.endsWith('.ts'))
          expect(readFileSync(join(e.parentPath, e.name), 'utf8'), e.name).not.toMatch(
            /performance\.now/,
          );
    }
  });
});

describe('every default view builds on the published seed', () => {
  it.each([
    ['aggregate', ARM_BY_BOR],
    ['aggregate', AGE_BINS],
    ['aggregate', ENROLMENT],
    ['km', kmRequest('PFS')],
    ['km', kmRequest('OS')],
    ['forest', FOREST],
    ['response', RESPONSE],
    ['flow', SUBSEQUENT],
  ] as const)('%s', (kind, body) => {
    for (const mode of ['light', 'dark'] as const) {
      const r: RunResult = run(P, compose(body, GROUP as never));
      const s = show(kind, r, body, { ...DEFAULT_DRAW, form: 'grouped' }, ctxFor('en', mode));
      expect(s.state).toBe('chart');
    }
  });
});

describe('tooltips, intervals, labels and states', () => {
  type Tip = (p: { dataIndex: number; seriesIndex: number }) => string;
  const tipOf = (o: Opt) => (o['tooltip'] as { formatter: Tip }).formatter;
  it('bar tooltip: a cell over its row (two dimensions), over the group or all records (one)', () => {
    const r = ask<AggregateResult>(ARM_BY_BOR);
    const o = chart(aggregateBuild(r, ARM_BY_BOR, 'grouped', 'v', EN));
    expect(tipOf(o)({ dataIndex: 0, seriesIndex: 1 })).toContain(
      EN.labels.fmt.pct(share(140, 236)),
    );
    const arm = { ...ARM_BY_BOR, by: [{ field: 'ADSL.TRT01P', missing: false }] };
    const o1 = chart(aggregateBuild(ask<AggregateResult>(arm), arm, 'grouped', 'v', EN));
    expect(tipOf(o1)({ dataIndex: 0, seriesIndex: 0 })).toContain(
      EN.labels.fmt.pct(share(236, 467)),
    );
    const rec = {
      v: 1,
      type: 'aggregate',
      source: 'ADAE',
      by: [{ field: 'ADAE.AESER' }],
      metric: { count: 'records' },
    };
    const rr = ask<AggregateResult>(rec, { v: 1, population: 'SAF', where: { and: [] } });
    const v0 = rr.dims[0]!.buckets[0]!.value as number;
    for (const form of ['grouped', 'pie'] as const) {
      const o2 = chart(aggregateBuild(rr, rec, form, 'v', EN));
      const tip =
        form === 'pie'
          ? (o2.series[0]!['data'] as { tip: string }[])[0]!.tip
          : tipOf(o2)({ dataIndex: 0, seriesIndex: 0 });
      expect(tip, form).toContain(EN.labels.fmt.pct(share(v0, rr.total.value as number)));
    }
  });
  it('one-dimension bars have one colour; the missing bucket keeps its own', () => {
    const arm = { ...ARM_BY_BOR, by: [{ field: 'ADSL.TRT01P' }] };
    const o = chart(aggregateBuild(ask<AggregateResult>(arm), arm, 'grouped', 'v', EN));
    const fills = (o.series[0]!['data'] as { itemStyle: { color: string } }[]).map(
      (d) => d.itemStyle.color,
    );
    expect(new Set(fills)).toEqual(new Set(['data-2']));
  });
  it('interval cells carry both ends; an end not reached is NR', () => {
    const km = ask<KmResult>(kmRequest('PFS'));
    const b = kmBuild(km, EN, { band: false });
    if (b.state !== 'chart') throw new Error();
    km.curves.forEach((c, i) =>
      expect(b.table.rows[i]!.cells[3]!.text).toBe(
        `${EN.labels.fmt.months(c.median.lower)}–${EN.labels.fmt.months(c.median.upper)}`,
      ),
    );
    km.curves.forEach((c, i) =>
      expect(b.table.rows[i]!.cells[3]!.range).toEqual([c.median.lower, c.median.upper]),
    );
    const os = ask<KmResult>(kmRequest('OS'));
    const bo = kmBuild(os, EN, { band: false });
    if (bo.state !== 'chart') throw new Error();
    os.curves.forEach((c, i) => {
      expect(c.median.upper).toBeNull();
      expect(c.median.lower).not.toBeNull();
      expect(bo.table.rows[i]!.cells[3]!.text).toBe(`${EN.labels.fmt.months(c.median.lower)}–NR`);
    });
    const f = makeFormat('en');
    expect(f.monthsRange(null, null)).toBe('–');
    expect(f.monthsRange(null, 600)).toBe('NR–19.7');
    const fr = ask<ForestResult>(FOREST);
    const fb = forestBuild(fr, EN, { hideEmpty: false });
    if (fb.state !== 'chart') throw new Error();
    const rows = [fr.overall!, ...fr.rows];
    const fe = EN.labels.fmt;
    rows.forEach((row, i) => {
      if (row.status === 'ok')
        expect(fb.table.rows[i]!.cells[4]!.text).toBe(`${fe.hr(row.lower)}–${fe.hr(row.upper)}`);
      if (row.status === 'ok')
        expect(fb.table.rows[i]!.cells[4]!.range).toEqual([row.lower, row.upper]);
    });
  });
  it('Sankey node labels show the node counts', () => {
    const fl = ask<FlowResult>(SUBSEQUENT);
    const o = chart(flowBuild(fl, EN));
    const nodes = o.series[0]!['data'] as { value: number; label: { formatter: string } }[];
    for (const n of nodes) expect(n.label.formatter).toContain(`{v|${EN.labels.fmt.int(n.value)}}`);
    expect(nodes.map((n) => n.value)).toEqual(
      fl.nodes.filter((n) => n.subjects > 0).map((n) => n.subjects),
    );
  });
  it('a result of another type than the view is always "needs another view"', () => {
    const results: Record<string, RunResult> = {
      aggregate: ask<AggregateResult>(ARM_BY_BOR),
      km: ask<KmResult>(kmRequest('PFS')),
      tte: ask<TteResult>(tteRequest('PFS')),
      forest: ask<ForestResult>(FOREST),
      response: ask<ResponseResult>(RESPONSE),
      flow: ask<FlowResult>(SUBSEQUENT),
    };
    for (const kind of Object.keys(results))
      for (const [type, r] of Object.entries(results))
        if (kind !== type)
          expect(show(kind as never, r, {}, DEFAULT_DRAW, EN).state, `${type} in ${kind}`).toBe(
            'wrong',
          );
  });
  it('KM where no curve has a patient is empty, not an empty frame', () => {
    const km = ask<KmResult>(kmRequest('PFS'));
    const hand: KmResult = {
      ...km,
      curves: km.curves.map((c) => ({ ...c, n: 0, events: 0, rows: [], atRisk: [] })),
    };
    expect(kmBuild(hand, EN, { band: false })).toMatchObject({ state: 'empty', reason: 'nodata' });
  });
  it('categories past the ramp: no two look the same (colour and texture)', () => {
    for (const n of [5, 6, 9]) {
      const looks = Array.from({ length: n }, (_, i) => {
        const st = categoryStyle('ADSL.PRIMSITE', `v${i}`, i);
        return `${st.token}/${st.pattern}`;
      });
      expect(new Set(looks).size, String(n)).toBe(n);
    }
  });
  it('SD and NE are outlined; other fills are not', () => {
    const o = chart(
      aggregateBuild(ask<AggregateResult>(ARM_BY_BOR), ARM_BY_BOR, 'grouped', 'v', EN),
    );
    const border = o.series.map(
      (s) =>
        (s['data'] as { itemStyle: { borderColor?: string } }[])[0]!.itemStyle.borderColor ?? null,
    );
    expect(border).toEqual([null, null, 'line-input', null, 'line-input']);
  });
  it('a hidden missing bucket: a named gap in the legend, and no pie', () => {
    const body = {
      ...ARM_BY_BOR,
      by: [
        { field: 'ADSL.TRT01P', missing: false },
        { field: 'DERIVED.AEWORST', missing: false },
      ],
    };
    const r = ask<AggregateResult>(body);
    const b = aggregateBuild(r, body, 'stacked100', 'v', EN);
    if (b.state !== 'chart') throw new Error();
    expect(b.legend.at(-1)).toMatchObject({ ghost: true, label: 'Not shown: Missing' });
    expect(b.notes).toEqual([EN.labels.t('hiddenMissing')]);
    expect(aggregateBuild(r, body, 'pie', 'v', EN)).toMatchObject({
      state: 'status',
      text: EN.labels.t('pieHidden'),
    });
  });
  it('a one-dimension pie has a legend', () => {
    const sex = { ...ARM_BY_BOR, by: [{ field: 'ADSL.SEX' }] };
    const b = aggregateBuild(ask<AggregateResult>(sex), sex, 'pie', 'v', EN);
    if (b.state !== 'chart') throw new Error();
    expect(b.legend.map((l) => l.label)).toEqual(['Female', 'Male']);
  });
});

describe('the hazard ratio in plain words', () => {
  const model = (over: Partial<ReturnType<typeof tteModel>>) => ({
    ...tteModel(ask<TteResult>(tteRequest('PFS')), EN),
    ...over,
  });
  it('the PFS sentence of the published data', () => {
    expect(hrPlain(model({}), EN)).toBe(
      'Estimated: about 27% lower risk of progression or death with KVR-3318 than with Control (95% CI: 8% to 43% lower).',
    );
  });
  it('HR above 1, an interval across 1, an interval above 1', () => {
    expect(hrPlain(model({ hr: { estimate: 1.2, lower: 1.05, upper: 1.4 } }), EN)).toBe(
      'Estimated: about 20% higher risk of progression or death with KVR-3318 than with Control (95% CI: 5% to 40% higher).',
    );
    expect(hrPlain(model({ hr: { estimate: 0.8, lower: 0.49, upper: 1.06 } }), EN)).toContain(
      'about 20% lower risk',
    );
    expect(hrPlain(model({ hr: { estimate: 0.8, lower: 0.49, upper: 1.06 } }), EN)).toContain(
      '(95% CI: from 51% lower to 6% higher)',
    );
  });
  it('OS adds that its comparison is descriptive (a fixed sentence, no claim about the data)', () => {
    const os = tteModel(ask<TteResult>(tteRequest('OS')), EN);
    expect(hrPlain(os, EN)).toMatch(
      /risk of death .* At this data cut-off overall survival is an early \(interim\) look, so this comparison is descriptive \(not a formal test\)\.$/,
    );
    expect(hrPlain(os, EN)).not.toMatch(/Few patients|cannot yet be said|secondary endpoint/);
    expect(
      hrPlain(tteModel(ask<TteResult>(tteRequest('OS')), ctxFor('ja')), ctxFor('ja')),
    ).toContain('早期の（中間）解析のため、この比較は記述的なものです（正式な検定ではありません）');
  });
  it('from an upper end of 2 the sentence says the ratio as a multiple (Step 22)', () => {
    expect(TIMES_FROM).toBe(2);
    // just below: percents, as before
    expect(hrPlain(model({ hr: { estimate: 1.5, lower: 1.1, upper: 1.99 } }), EN)).toBe(
      'Estimated: about 50% higher risk of progression or death with KVR-3318 than with Control (95% CI: 10% to 99% higher).',
    );
    // at 2: the estimate and both ends as multiples, one unit in the sentence
    expect(hrPlain(model({ hr: { estimate: 1.5, lower: 1.1, upper: 2 } }), EN)).toBe(
      'Estimated: about 1.50 times the risk of progression or death with KVR-3318 as with Control (95% CI: 1.10 to 2.00 times the risk).',
    );
    // an end shown as 2.00 is a multiple too (1.996 rounds to 2.00); 1.994 shows 1.99
    expect(hrPlain(model({ hr: { estimate: 1.5, lower: 1.1, upper: 1.996 } }), EN)).toContain(
      '(95% CI: 1.10 to 2.00 times the risk)',
    );
    expect(hrPlain(model({ hr: { estimate: 1.5, lower: 1.1, upper: 1.994 } }), EN)).toContain(
      '(95% CI: 10% to 99% higher)',
    );
    // the case that read "524% higher"
    const big = hrPlain(model({ hr: { estimate: 3.1, lower: 1.4, upper: 6.24 } }), EN)!;
    expect(big).toBe(
      'Estimated: about 3.10 times the risk of progression or death with KVR-3318 as with Control (95% CI: 1.40 to 6.24 times the risk).',
    );
    expect(big).not.toMatch(/\d{3}%/);
    // across 1: multiples too, and the sentence on the interval
    expect(hrPlain(model({ hr: { estimate: 1.1, lower: 0.6, upper: 2.5 } }), EN)).toBe(
      'Estimated: about 1.10 times the risk of progression or death with KVR-3318 as with Control (95% CI: 0.60 to 2.50 times the risk). The interval includes both a lower and a higher risk, so this estimate alone does not show that the arms differ.',
    );
    // below 1 at both ends: unchanged
    expect(hrPlain(model({}), EN)).toContain('27% lower');
  });
  const NOT_PLAIN = {
    en: [/\bHR\b/, /\bCI\b/, /hazard/i, /confidence/i],
    ja: [/HR|ハザード/, /CI|信頼/],
    zh: [/HR|风险比/, /CI|置信/],
  };
  it('the multiple in Japanese and Chinese, and in plain language', () => {
    const hr = { estimate: 3.1, lower: 1.4, upper: 6.24 };
    const ja = ctxFor('ja');
    const zh = ctxFor('zh');
    const of = (c: Ctx) => ({ ...tteModel(ask<TteResult>(tteRequest('PFS')), c), hr });
    expect(hrPlain(of(ja), ja)).toBe(
      'KVR-3318 群の増悪または死亡のリスクは、対照群の約 3.10 倍と推定されます（95% CI：1.40〜6.24 倍）。',
    );
    expect(hrPlain(of(zh), zh)).toBe(
      '估计与对照组相比，KVR-3318 组发生疾病进展或死亡的风险约为 3.10 倍（95% CI：1.40 至 6.24 倍）。',
    );
    for (const l of ['en', 'ja', 'zh'] as const) {
      const c = ctxPlain(l);
      const s = hrPlain(of(c), c)!;
      expect(s, l).toMatch(/6\.24/);
      // the technical words of e2e/plain-words.ts that such a sentence could carry
      for (const re of NOT_PLAIN[l]) expect(s, `${l} ${re}`).not.toMatch(re);
    }
    expect(hrPlain(of(ctxPlain('en')), ctxPlain('en'))).toContain(
      '(likely range: 1.40 to 6.24 times the risk)',
    );
  });
  it('plain language names the ratio by the two levels it divides (Step 22)', () => {
    const en = ctxPlain('en');
    const zh = ctxPlain('zh');
    const arms = tteModel(ask<TteResult>(tteRequest('PFS')), en);
    expect(
      en.labels.t('tte.hrOf', { param: 'PFS', other: arms.compared, ref: arms.reference }),
    ).toBe(
      'Event ratio, KVR-3318 ÷ Control (1 = the same), taking the assignment features into account',
    );
    // stratified or not, as the standard label says (D58 ②)
    expect(
      en.labels.t('tte.hrOfUnstratified', {
        param: 'PFS',
        other: arms.compared,
        ref: arms.reference,
      }),
    ).toBe('Event ratio, KVR-3318 ÷ Control (1 = the same), without the assignment features');
    expect(tteTable(arms, en).rows.at(-2)!.head).toBe('Event ratio (KVR-3318 ÷ Control)');
    // the Inspector can compare other levels: the name follows them
    const bySex = { ...tteRequest('PFS'), by: 'ADSL.SEX', reference: 'M', stratified: false };
    const sex = tteModel(ask<TteResult>(bySex), zh);
    expect(tteTable(sex, zh).rows.at(-2)!.head).toBe('发生事件的频率之比（女 ÷ 男）');
    expect(tteTable(sex, zh).rows.at(-2)!.head).not.toContain('KVR-3318');
    // a group with one arm only still names the other one
    const control = {
      v: 1,
      population: 'ITT',
      where: { field: 'ADSL.TRT01P', op: 'in', value: ['Chemotherapy + Biologic'] },
    };
    const one = tteModel(ask<TteResult>(tteRequest('PFS'), control), en);
    expect(one.other).toBeNull();
    expect(one.compared).toBe('KVR-3318');
    // the technical wording does not change
    expect(EN.labels.t('tte.hr', { other: 'A', ref: 'B' })).toBe('Hazard ratio');
  });
  it('no sentence without an estimate', () => {
    expect(hrPlain(model({ hr: null }), EN)).toBeNull();
    expect(hrPlain(model({ status: 'monotone-likelihood' }), EN)).toBeNull();
  });
});

describe('a fact the enrolment caption states', () => {
  it('randomization started and ended mid-month (first and last month partial)', () => {
    const adsl = runPipeline(PUBLISHED_SEED).adam.datasets['ADSL'] as unknown as {
      RANDDT: number | null;
    }[];
    const days = adsl.map((r) => r.RANDDT).filter((d): d is number => typeof d === 'number');
    const first = new Date(Math.min(...days) * 86_400_000);
    const last = new Date(Math.max(...days) * 86_400_000);
    const lastOfMonth = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 0));
    // if this fails, the published data changed: rewrite views.enrolment.caption
    expect(first.getUTCDate()).not.toBe(1);
    expect(last.getUTCDate()).not.toBe(lastOfMonth.getUTCDate());
  });
});

describe('shares, notes, axis ticks and plain-language sentences', () => {
  it('the counts table: each cell is the count and its share of the arm (n)', () => {
    const r = ask<ResponseResult>(RESPONSE);
    const b = responseBuild(r, EN);
    if (b.state !== 'chart') throw new Error();
    const f = EN.labels.fmt;
    (['CR', 'PR', 'SD', 'PD', 'NE'] as const).forEach((c, k) =>
      r.rows.forEach((row, j) => {
        const cellK = b.table.rows[k]!.cells[j]!;
        const sh = share(row.counts[c], row.n);
        expect(cellK.value).toBe(row.counts[c]);
        expect(cellK.share).toBe(sh);
        expect(cellK.text).toBe(`${f.int(row.counts[c])} (${f.pct(sh)})`);
      }),
    );
    expect(b.table.rows[1]!.cells[0]!.text).toBe('140 (59.3%)');
  });
  it('histogram: a missing bucket with patients is noted under the chart, none otherwise', () => {
    const age = aggregateBuild(ask<AggregateResult>(AGE_BINS), AGE_BINS, 'histogram', 'v', EN);
    expect(age.state === 'chart' && age.notes).toEqual([]);
    const body = { ...AGE_BINS, by: [{ field: 'ADSL.TRTDURD', bins: { width: 100 } }] };
    const r = ask<AggregateResult>(body);
    const miss = r.dims[0]!.buckets.find((x) => x.key === null)!.value as number;
    expect(miss).toBeGreaterThan(0);
    const b = aggregateBuild(r, body, 'histogram', 'v', EN);
    expect(b.state === 'chart' && b.notes).toEqual([
      EN.labels.t('missingCount', { n: EN.labels.fmt.int(miss) }),
    ]);
  });
  type Axis = {
    axisLabel: { customValues: number[]; formatter: (v: number) => string };
    axisTick: { customValues: number[] };
  };
  const edgesOf = (r: AggregateResult) => {
    const bins = r.dims[0]!.buckets.filter((b) => b.key !== null);
    return [bins[0]!.min!, ...bins.map((b) => b.max!)];
  };
  it('histogram ticks on unequal breaks are the bin edges', () => {
    const body = {
      ...AGE_BINS,
      by: [{ field: 'ADSL.AGE', bins: { breaks: [30, 50, 60, 65, 90] } }],
    };
    const r = ask<AggregateResult>(body);
    const o = chart(aggregateBuild(r, body, 'histogram', 'v', EN));
    const x = o['xAxis'] as Axis;
    expect(x.axisLabel.customValues).toEqual([30, 50, 60, 65, 90]);
    expect(x.axisTick.customValues).toEqual([30, 50, 60, 65, 90]);
  });
  it('600 bins: a tidy subset of the edges, clean labels', () => {
    const body = { ...AGE_BINS, by: [{ field: 'ADSL.AGE', bins: { width: 0.1 } }] };
    const r = ask<AggregateResult>(body);
    const edges = edgesOf(r);
    expect(edges.length).toBeGreaterThan(500);
    const o = chart(aggregateBuild(r, body, 'histogram', 'v', EN));
    const x = o['xAxis'] as Axis;
    const ticks = x.axisLabel.customValues;
    expect(ticks.length).toBeGreaterThanOrEqual(2);
    expect(ticks.length).toBeLessThanOrEqual(12);
    for (const v of ticks) expect(edges).toContain(v);
    const steps = new Set(ticks.slice(1).map((v, i) => Math.round((v - ticks[i]!) * 1e6) / 1e6));
    expect(steps.size).toBe(1);
    expect([...steps][0]).toBe(5);
    for (const v of ticks) expect(x.axisLabel.formatter(v)).toMatch(/^\d+(\.\d?[1-9])?$/);
  });
  it('an interval across 1 is said in words; OS adds its fixed descriptive sentence', () => {
    const pfs = { ...tteModel(ask<TteResult>(tteRequest('PFS')), EN) };
    const cross = EN.labels.t('tte.crossNote');
    const caution = EN.labels.t('tte.osCaution');
    expect(
      hrPlain({ ...pfs, hr: { estimate: 0.8, lower: 0.49, upper: 1.06 } }, EN)!.endsWith(
        `higher). ${cross}`,
      ),
    ).toBe(true);
    expect(hrPlain(pfs, EN)).not.toContain(cross);
    const os = tteModel(ask<TteResult>(tteRequest('OS')), EN);
    expect(os.hr!.upper).toBeGreaterThan(1);
    const osText = hrPlain(os, EN)!;
    // the caution no longer says the arms do not differ (a claim about the data): an interval
    // across 1 says it in its own sentence, then the fixed descriptive sentence
    expect(osText.endsWith(`${cross} ${caution}`)).toBe(true);
    const osNarrow = hrPlain({ ...os, hr: { estimate: 0.7, lower: 0.5, upper: 0.9 } }, EN)!;
    expect(osNarrow).toContain(caution);
    expect(osNarrow).not.toContain(cross);
  });
  it('record counts: the share is of all records, not of the group', () => {
    const rec = {
      v: 1,
      type: 'aggregate',
      source: 'ADAE',
      by: [{ field: 'ADAE.AESER' }],
      metric: { count: 'records' },
    };
    const r = ask<AggregateResult>(rec, { v: 1, population: 'SAF', where: { and: [] } });
    for (const form of ['grouped', 'pie'] as const) {
      const o = chart(aggregateBuild(r, rec, form, 'v', EN));
      const tip =
        form === 'pie'
          ? (o.series[0]!['data'] as { tip: string }[])[0]!.tip
          : (o['tooltip'] as { formatter: (p: unknown) => string }).formatter({
              dataIndex: 0,
              seriesIndex: 0,
            });
      expect(tip, form).toContain('Share of all records');
      expect(tip, form).not.toContain('Share of the group');
    }
  });
  it('textures never look like the NE hatch, nor like each other', () => {
    const shape = (d: unknown) => {
      const rest = { ...(d as Record<string, unknown>) };
      delete rest['color'];
      return JSON.stringify(rest);
    };
    const ne = shape(fillStyle('bor-ne', EN)['decal']);
    const all = [1, 2, 3, 4].map((p) => shape(fillStyle('data-1', EN, p)['decal']));
    expect(new Set([ne, ...all]).size).toBe(5);
    expect(TEXTURES).toHaveLength(4);
    for (const n of [5, 6, 9]) {
      const looks = [
        'bor-ne/hatch',
        ...Array.from({ length: n }, (_, i) => {
          const st = categoryStyle('ADSL.PRIMSITE', `v${i}`, i);
          return `${st.token}/${st.pattern ? shape(fillStyle(st.token, EN, st.pattern)['decal']) : 0}`;
        }),
      ];
      expect(new Set(looks).size, String(n)).toBe(n + 1);
    }
  });
});

describe('textures and dictionary wording', () => {
  it('every texture is a decal ECharts can size: dashArrayY a flat list of numbers', () => {
    // a nested dashArrayY makes the pattern height NaN (an SVG error in the browser)
    for (const tx of TEXTURES) {
      const y = tx['dashArrayY'];
      expect(Array.isArray(y) ? y.every((v) => typeof v === 'number') : typeof y === 'number').toBe(
        true,
      );
    }
  });
  it('no texture runs in the direction of the NE hatch (chart decals and legend swatches)', () => {
    for (const tx of TEXTURES) expect(tx['rotation'] ?? 0).not.toBe(HATCH_ROTATION);
    const css = readFileSync(
      join(fileURLToPath(new URL('../../../../', import.meta.url)), 'src/app/globals.css'),
      'utf8',
    );
    const blocks = [...css.matchAll(/\.cl-legend__sw--p(\d) \{([^}]*)\}/g)];
    expect(blocks.map((b) => b[1])).toEqual(['1', '2', '3', '4']);
    // the NE swatch is a 45deg stripe: no texture swatch may use that direction
    for (const b of blocks) expect(b[2]!, `p${b[1]}`).not.toMatch(/(^|[^-\d])45deg/);
    expect(css).toMatch(/\.cl-legend__sw--hatch \{[^}]*\b45deg/);
  });
  it('wording: ja states an estimate; zh "<65" excludes 65', () => {
    const ja = ctxFor('ja');
    const s = hrPlain(tteModel(ask<TteResult>(tteRequest('PFS')), ja), ja)!;
    expect(s).toContain('推定');
    expect(s).not.toMatch(/低くなりました/);
    expect(ctxFor('zh').labels.value('ADSL.AGEGR1', '<65')).toBe('不满 65 岁');
  });
  it('forest table header with no patients names no missing arm, and both arms alike', () => {
    const r = ask<ForestResult>(FOREST, { v: 1, population: 'ITT', where: { or: [] } });
    const b = forestBuild(r, EN, { hideEmpty: true });
    const t = (b as { table: TableModel }).table;
    for (const c of t.columns) expect(c.label).not.toContain('–');
    // the two event columns are named the same way (Step 22): not "Events / n" beside
    // "Events / n, Control"
    expect(t.columns.map((c) => c.label).slice(2, 4)).toEqual([
      'Events / n, KVR-3318',
      'Events / n, Control',
    ]);
  });
  it('forest: a group with one arm only still names the other one (header, sides)', () => {
    const control = {
      v: 1,
      population: 'ITT',
      where: { field: 'ADSL.TRT01P', op: 'in', value: ['Chemotherapy + Biologic'] },
    };
    for (const [l, want] of [
      ['en', ['Events / n, KVR-3318', 'Events / n, Control']],
      ['zh', ['事件 / n（KVR-3318 组）', '事件 / n（对照组）']],
    ] as const) {
      const b = forestBuild(ask<ForestResult>(FOREST, control), ctxFor(l), { hideEmpty: false });
      expect((b as { table: TableModel }).table.columns.map((c) => c.label).slice(2, 4)).toEqual(
        want,
      );
    }
  });
  it('forest: a field heading in its running-text name (`__text`), as the rows say it', () => {
    const r = ask<ForestResult>(FOREST);
    const zh = ctxFor('zh');
    const m = forestModel(r, zh, false);
    const heads = m.lines.filter((l) => l.kind === 'head');
    const side = heads.find((l) => l.field === 'ADSL.PRIMSIDE')!;
    expect(side.label).toBe('原发肿瘤左右侧');
    expect(side.label).toBe(zh.labels.field('ADSL.PRIMSIDE', undefined, 'text'));
    const rows = forestTable(m, zh).rows.map((x) => x.head);
    expect(rows.some((h) => h.startsWith('原发肿瘤左右侧：'))).toBe(true);
    expect(rows.some((h) => h.includes('原发部位（左右）'))).toBe(false);
  });
});
