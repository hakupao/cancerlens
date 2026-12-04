/**
 * The safety section's model: the requests (request-protocol §2.8 example 5), the AE table (rows,
 * order, names from the demo dictionary in three languages, the data table), the butterfly plot
 * (its rows, the difference's sign and interval, the drawing: one scale on both sides, ticks that
 * divide the axes, 0 a tick of the difference axis) and the boundary groups.
 */
import { createTranslator } from 'next-intl';
import { beforeAll, describe, expect, it } from 'vitest';
import { run, type AggregateResult } from '../../../engine/aggregate/index.ts';
import { prepare, type Prepared } from '../../../engine/query/index.ts';
import { PUBLISHED_SEED, runPipeline } from '../../../pipeline/index.ts';
import en from '../../../i18n/en.json';
import ja from '../../../i18n/ja.json';
import zh from '../../../i18n/zh.json';
import { aeBody, aeMapBody } from '../../pages/requests.ts';
import { compose, type Body } from '../../views/registry.ts';
import { makeFormat, type Locale } from '../format.ts';
import { makeLabels } from '../labels.ts';
import { ARM_CTL, ARM_EXP, namePalette } from '../tokens.ts';
import {
  aeChoice,
  aeDifference,
  aeTableModel,
  aeTableTable,
  bflyBuild,
  bflyLayout,
  bflyModel,
  bflyTable,
  COMMON_AE,
  SHARE_ROOM,
  diffAxis,
  type AeExtra,
} from './ae.ts';
import { DEFAULT_DRAW, show } from './index.ts';
import type { Ctx } from './types.ts';

const MESSAGES = { en, ja, zh } as const;
function ctxFor(locale: Locale = 'en', width = 900): Ctx {
  const messages = MESSAGES[locale] as unknown as Record<string, unknown>;
  const t = createTranslator({ locale, messages: messages as never, namespace: 'chart' as never });
  const tt = (k: string, v?: Record<string, string | number>) =>
    (t as (a: string, b?: unknown) => string)(k, v);
  return {
    palette: namePalette(),
    labels: makeLabels(messages, tt, makeFormat(locale, tt('nr'))),
    mode: 'light',
    width,
    labelWidth: 200,
  };
}
const EN = ctxFor('en');
const SAF = { v: 1, population: 'SAF', where: { and: [] } };
const grp = (where: unknown) => ({ v: 1, population: 'SAF', where });

let P: Prepared;
const ask = (body: Body, group: unknown = SAF): AggregateResult => {
  const r = run(P, compose(body, group as never));
  if (!r.ok || r.type !== 'aggregate') throw new Error(JSON.stringify(r));
  return r;
};
const extraOf = (related: boolean, group: unknown = SAF): AeExtra => ({
  termG3: ask(aeBody('term', true, related), group),
  group: ask(aeBody('group', false, related), group),
  groupG3: ask(aeBody('group', true, related), group),
  any: ask(aeBody('any', false, related), group),
  anyG3: ask(aeBody('any', true, related), group),
  map: ask(aeMapBody(related), group),
});
beforeAll(() => {
  P = prepare(runPipeline(PUBLISHED_SEED).adam);
}, 60_000);

describe('the requests', () => {
  it('the table request is request-protocol §2.8 example 5', () => {
    expect(aeBody('term', false, false)).toEqual({
      v: 1,
      type: 'aggregate',
      source: 'ADAE',
      where: { field: 'ADAE.TRTEMFL', op: 'is', value: 'Y' },
      by: [
        { field: 'ADAE.AEDECOD', empty: false, missing: false },
        { field: 'ADSL.TRT01A', missing: false },
      ],
      metric: { count: 'subjects' },
    });
  });
  it('grade ≥ 3 and treatment-related are record filters; patients, never records, are counted', () => {
    const b = aeBody('group', true, true);
    expect(b['where']).toEqual({
      and: [
        { field: 'ADAE.TRTEMFL', op: 'is', value: 'Y' },
        { field: 'ADAE.ATOXGRN', op: 'between', value: { min: 3 } },
        { field: 'ADAE.AEREL', op: 'in', value: ['RELATED'] },
      ],
    });
    expect(b['metric']).toEqual({ count: 'subjects' });
    expect(aeBody('any', false, false)['by']).toEqual([{ field: 'ADSL.TRT01A', missing: false }]);
  });
  it('every request of the section counts patients, and the views refuse one that counts records', () => {
    for (const rows of ['term', 'group', 'any'] as const)
      for (const g3 of [false, true])
        for (const rel of [false, true])
          expect(aeBody(rows, g3, rel)['metric'], `${rows} ${g3} ${rel}`).toEqual({
            count: 'subjects',
          });
    expect(aeMapBody(false)['metric']).toEqual({ count: 'subjects' });
    const records = { ...aeBody('term', false, false), metric: { count: 'records' } };
    const x = extraOf(false);
    expect(() => aeTableModel(ask(records), x, EN)).toThrow();
    expect(() =>
      aeTableModel(
        ask(aeBody('term', false, false)),
        { ...x, any: ask({ ...aeBody('any', false, false), metric: { count: 'records' } }) },
        EN,
      ),
    ).toThrow();
    const draw = { ...DEFAULT_DRAW, ae: { body: records, extra: x } };
    expect(show('aetable', ask(records), records, draw, EN).state).toBe('wrong');
    expect(show('aebutterfly', ask(records), records, DEFAULT_DRAW, EN).state).toBe('wrong');
  });
  it('a patient counts once at their worst grade: the ≥ 3 count ≤ the any-grade count everywhere', () => {
    const x = extraOf(false);
    const term = ask(aeBody('term', false, false));
    const m = aeTableModel(term, x, EN);
    for (const r of [m.any, ...m.groups.flatMap((g) => [g.row, ...g.terms])])
      r.all.forEach((c, i) => expect(r.g3[i]!.x).toBeLessThanOrEqual(c.x));
  });
});

describe('the AE table', () => {
  it('arms by actual treatment, groups and terms by patients (most first), every term in its group', () => {
    const m = aeTableModel(ask(aeBody('term', false, false)), extraOf(false), EN);
    expect(m.arms.map((a) => [a.key, a.n])).toEqual([
      [ARM_EXP, 232],
      [ARM_CTL, 228],
    ]);
    const totals = m.groups.map((g) => g.row.total);
    expect([...totals].sort((a, b) => b - a)).toEqual(totals);
    for (const g of m.groups) {
      const t = g.terms.map((r) => r.total);
      expect([...t].sort((a, b) => b - a)).toEqual(t);
      // a group has at least as many patients as its most frequent term, at most their sum
      g.row.all.forEach((c, i) => {
        expect(c.x).toBeGreaterThanOrEqual(Math.max(...g.terms.map((r) => r.all[i]!.x)));
        expect(c.x).toBeLessThanOrEqual(g.terms.reduce((s, r) => s + r.all[i]!.x, 0));
      });
    }
    expect(m.groups).toHaveLength(12);
    expect(m.groups.flatMap((g) => g.terms)).toHaveLength(38);
    expect(m.any.all.map((c) => c.x)).toEqual([232, 227]);
    expect(m.any.all[1]!.share).toBeCloseTo(227 / 228, 15);
  });
  it('names from the demo dictionary in each language, never a code', () => {
    for (const [l, d, g] of [
      ['en', 'Diarrhoea', 'Digestive system'],
      ['ja', '下痢', '消化器'],
      ['zh', '腹泻', '消化系统'],
    ] as const) {
      const ctx = ctxFor(l);
      const m = aeTableModel(ask(aeBody('term', false, false)), extraOf(false), ctx);
      const dig = m.groups.find((x) => x.row.key === 'Digestive system')!;
      expect(dig.row.label).toBe(g);
      expect(dig.terms.find((r) => r.key === 'Diarrhoea')!.label).toBe(d);
      const heads = aeTableTable(m, ctx).rows.map((r) => r.head);
      for (const h of heads) expect(h).not.toMatch(/ORV-AE|AEDECOD|AEBODSYS/);
    }
  });
  it('the data table: a column per arm and grade, every group followed by its terms', () => {
    const m = aeTableModel(ask(aeBody('term', false, false)), extraOf(false), EN);
    const tb = aeTableTable(m, EN);
    expect(tb.columns.map((c) => c.label)).toEqual([
      '',
      'KVR-3318 (n = 232): any grade',
      'KVR-3318 (n = 232): grade ≥ 3',
      'Control (n = 228): any grade',
      'Control (n = 228): grade ≥ 3',
    ]);
    expect(tb.rows).toHaveLength(1 + 12 + 38);
    expect(tb.rows[0]!.cells.map((c) => c.text)).toEqual([
      '232 (100.0%)',
      '204 (87.9%)',
      '227 (99.6%)',
      '176 (77.2%)',
    ]);
  });
  it('the tile: its own request drawn in HTML; an edited one as its table; no patient: empty', () => {
    const body = aeBody('term', false, false);
    const draw = { ...DEFAULT_DRAW, ae: { body, extra: extraOf(false) } };
    expect(show('aetable', ask(body), body, draw, EN).state).toBe('dom');
    const edited = { ...body, metric: { count: 'records' } };
    expect(show('aetable', ask(edited), edited, draw, EN).state).toBe('wrong');
    const none = grp({ or: [] });
    const d0 = { ...DEFAULT_DRAW, ae: { body, extra: extraOf(false, none) } };
    const s = show('aetable', ask(body, none), body, d0, EN);
    expect(s.state).toBe('empty');
  });
  it('treatment-related only: fewer or equal patients in every row', () => {
    const a = aeTableModel(ask(aeBody('term', false, false)), extraOf(false), EN);
    const r = aeTableModel(ask(aeBody('term', false, true)), extraOf(true), EN);
    r.any.all.forEach((c, i) => expect(c.x).toBeLessThanOrEqual(a.any.all[i]!.x));
    expect(r.any.all.map((c) => c.x)).toEqual([232, 224]);
  });
});

describe('the butterfly plot', () => {
  it('the difference is the experimental arm minus control, with the Wald interval', () => {
    const d = aeDifference({ x: 129, share: 129 / 232 }, 232, { x: 82, share: 82 / 228 }, 228);
    const p1 = 129 / 232;
    const p2 = 82 / 228;
    const se = Math.sqrt((p1 * (1 - p1)) / 232 + (p2 * (1 - p2)) / 228);
    expect(d.status).toBe('ok');
    expect(d.estimate).toBeCloseTo(p1 - p2, 15);
    expect(d.lower).toBeCloseTo(p1 - p2 - 1.959963984540054 * se, 12);
    expect(d.upper).toBeCloseTo(p1 - p2 + 1.959963984540054 * se, 12);
    expect(d.estimate!).toBeGreaterThan(0);
  });
  it('not estimable when both shares are 0% or 100%; none without an arm', () => {
    expect(aeDifference({ x: 0, share: 0 }, 10, { x: 0, share: 0 }, 12).status).toBe(
      'not-estimable',
    );
    expect(aeDifference({ x: 10, share: 1 }, 10, { x: 0, share: 0 }, 12).status).toBe(
      'not-estimable',
    );
    expect(aeDifference({ x: 1, share: 1 }, 1, null, 0).status).toBe('none');
  });
  it('the default rows: terms in ≥ 10% of an arm, most frequent first; all: every term with a patient', () => {
    const r = ask(aeBody('term', false, false));
    const c = aeChoice(r);
    expect(COMMON_AE).toBe(0.1);
    expect(c.common).toHaveLength(20);
    expect(c.all).toHaveLength(38);
    expect(c.common.slice(0, 3)).toEqual(['Low neutrophil count', 'Tiredness', 'Diarrhoea']);
    const m = bflyModel(r, c.all, EN);
    for (const row of m.rows) {
      const top = Math.max(row.exp!.share!, row.ctl!.share!);
      expect(c.common.includes(row.key)).toBe(top >= 0.1);
    }
  });
  it('the drawing: both bar panels as wide and on one axis; ticks divide the axes; 0 is a tick of the difference', () => {
    for (const width of [720, 900, 1300]) {
      const ctx = ctxFor('en', width);
      const r = ask(aeBody('term', false, false));
      const c = aeChoice(r);
      const b = bflyBuild(r, { keys: c.common, of: c.all.length, every: false }, ctx);
      if (b.state !== 'chart') throw new Error(b.state);
      const o = b.option as {
        grid: { left: number; width: number }[];
        xAxis: { min: number; max: number; interval: number; inverse?: boolean }[];
        series: { type: string; data: unknown[]; itemStyle?: { color: string } }[];
      };
      expect(o.grid[0]!.width).toBe(o.grid[1]!.width);
      expect(o.grid[0]!.left + o.grid[0]!.width).toBe(o.grid[1]!.left);
      expect(o.xAxis[0]!.max).toBe(o.xAxis[1]!.max);
      expect(o.xAxis[0]!.inverse).toBe(true);
      for (const ax of o.xAxis) {
        const k = (ax.max - ax.min) / ax.interval;
        expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-9);
        expect(Math.abs(ax.min / ax.interval - Math.round(ax.min / ax.interval))).toBeLessThan(
          1e-9,
        );
      }
      // the bars: the arms' colours, the shares as data
      expect(o.series[0]!.itemStyle!.color).toBe('arm-exp');
      expect(o.series[1]!.itemStyle!.color).toBe('arm-ctl');
      expect(o.series[0]!.data[2]).toBeCloseTo(129 / 232, 15);
      expect(o.series[1]!.data[2]).toBeCloseTo(82 / 228, 15);
      // the longest bar fits with room for its label
      const g = bflyLayout(ctx);
      // (a narrow panel takes 0–100% at most: the label may then reach into the margin)
      expect(o.xAxis[0]!.max).toBeLessThanOrEqual(1);
      if (width >= 900) expect(0.802 * g.bar).toBeLessThanOrEqual(o.xAxis[0]!.max * (g.bar - 40));
      expect(b.height).toBe(20 * 24 + 80);
      expect(b.notes).toEqual([
        '20 of 38 event terms: those reported in at least 10% of the patients of either arm (any grade), most frequent first.',
      ]);
    }
    expect(diffAxis(-0.03, 0.27)).toEqual({ min: -0.1, max: 0.3, step: 0.1 });
    // no interval at all: ±5 points, 0 a tick in the middle
    expect(diffAxis(0, 0)).toEqual({ min: -0.05, max: 0.05, step: 0.05 });
  });
  it('the narrow layout (chart under 720 px, or a page under 1024 px): names above the bars, no label column', () => {
    const r = ask(aeBody('term', false, false));
    const c = aeChoice(r);
    const rows = { keys: c.common, of: c.all.length, every: false };
    type O = {
      grid: { left: number; width: number }[];
      yAxis: { axisLabel: { show: boolean } }[];
      series: { name?: string; data: unknown[] }[];
    };
    for (const [width, tablet, narrow] of [
      [311, false, true],
      [700, false, true],
      [900, true, true],
      [900, false, false],
      [1300, false, false],
    ] as const) {
      const ctx = { ...ctxFor('en', width), tablet };
      expect(bflyLayout(ctx).narrow, `${width} ${tablet}`).toBe(narrow);
      const b = bflyBuild(r, rows, ctx);
      if (b.state !== 'chart') throw new Error(b.state);
      const o = b.option as O;
      const names = o.series.find((x) => x.name === 'names');
      expect(!!names, `${width}`).toBe(narrow);
      if (names) expect(names.data).toHaveLength(20);
      expect(o.yAxis[0]!.axisLabel.show).toBe(!narrow);
      // every panel inside the chart's width
      const last = o.grid[2]!;
      expect(last.left + last.width).toBeLessThanOrEqual(width);
      expect(b.height).toBe(20 * (narrow ? 44 : 24) + 80);
    }
  });
  it("each bar panel has the share labels' room beyond its far end", () => {
    for (const width of [311, 900, 1300]) {
      const ctx = ctxFor('en', width);
      const g = bflyLayout(ctx);
      // left of the experimental panel: the label column, then the room
      expect(g.left - g.label).toBe(SHARE_ROOM);
      // right of the control panel, before the difference panel: the room
      expect(g.diffLeft - (g.left + 2 * g.bar)).toBe(SHARE_ROOM);
      expect(SHARE_ROOM).toBeGreaterThanOrEqual(40);
    }
  });
  it('a 0% share: no bar, its label says 0.0%', () => {
    const r = ask(aeBody('term', true, false));
    const b = bflyBuild(r, { keys: ['Infusion reaction'], of: 38, every: true }, EN);
    if (b.state !== 'chart') throw new Error(b.state);
    const s = (
      b.option as { series: { data: number[]; label: { formatter: (q: object) => string } }[] }
    ).series;
    expect(s[1]!.data[0]).toBe(0);
    expect(s[1]!.label.formatter({ dataIndex: 0 })).toBe('0.0%');
  });
  it('no common term: a sentence, not an empty chart', () => {
    const r = ask(aeBody('term', false, false));
    const b = bflyBuild(r, { keys: [], of: 38, every: false }, EN);
    expect(b.state).toBe('status');
    if (b.state === 'status') expect(b.text).toMatch(/^No event term was reported in at least 10%/);
  });
  it('the table view: a Total column of both arms, each patient once (U5)', () => {
    const r = ask(aeBody('term', false, false));
    const m = bflyModel(r, aeChoice(r).common, EN);
    expect(m.total).toBe(m.exp!.n + m.ctl!.n);
    expect(m.total).toBe(460);
    for (const row of m.rows) {
      expect(row.total!.x).toBe(row.exp!.x + row.ctl!.x);
      expect(row.total!.share).toBeCloseTo(row.total!.x / 460, 15);
    }
    const tb = bflyTable(m, EN);
    expect(tb.columns.map((c) => c.label)).toEqual([
      '',
      'KVR-3318 (n = 232)',
      'Control (n = 228)',
      'Total (n = 460)',
      'Difference, percentage points',
      '95% CI',
    ]);
    expect(tb.rows[0]!.head).toBe('Low neutrophil count');
    expect(tb.rows[0]!.cells.slice(0, 3).map((c) => c.text)).toEqual([
      '186 (80.2%)',
      '153 (67.1%)',
      '339 (73.7%)',
    ]);
    // one arm only: no Total column (it would repeat the arm)
    const ctl = ask(
      aeBody('term', false, false),
      grp({ field: 'ADSL.TRT01P', op: 'in', value: [ARM_CTL] }),
    );
    const one = bflyModel(ctl, null, EN);
    expect(one.total).toBeNull();
    expect(bflyTable(one, EN).columns).toHaveLength(4);
  });
  it('boundary groups: no patient, one arm only, one patient', () => {
    const body = aeBody('term', false, false);
    expect(bflyBuild(ask(body, grp({ or: [] })), null, EN).state).toBe('empty');
    const ctl = ask(body, grp({ field: 'ADSL.TRT01P', op: 'in', value: [ARM_CTL] }));
    const m = bflyModel(ctl, null, EN);
    expect(m.exp).toBeNull();
    expect(
      m.rows.every((x) => x.exp === null && x.total === null && x.diff.status === 'none'),
    ).toBe(true);
    const b = bflyBuild(ctl, null, EN);
    expect(b.state).toBe('chart');
    // both arms in the legend whatever the group (the tile keeps its height)
    if (b.state === 'chart') expect(b.legend.map((x) => x.token)).toEqual(['arm-exp', 'arm-ctl']);
  });
});
