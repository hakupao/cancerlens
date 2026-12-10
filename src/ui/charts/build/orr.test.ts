/**
 * The response section's two views (objective response rate table, stacked response bar) on the
 * published seed, both parameters, three languages and the edge groups. Every number is the
 * engine's; the literal anchors are the independent reference (scripts/reference/expected.json,
 * computed by statsmodels and scipy) and the seed-selection targets (spec/seed-targets.json).
 */
import { readFileSync } from 'node:fs';
import { createTranslator } from 'next-intl';
import { beforeAll, describe, expect, it } from 'vitest';
import { run } from '../../../engine/aggregate/index.ts';
import type { ResponseResult } from '../../../engine/analysis/index.ts';
import { prepare, type Prepared } from '../../../engine/query/index.ts';
import { PUBLISHED_SEED, runPipeline } from '../../../pipeline/index.ts';
import en from '../../../i18n/en.json';
import ja from '../../../i18n/ja.json';
import zh from '../../../i18n/zh.json';
import { RESPONSE, responseBody } from '../../pages/requests.ts';
import { compose, type Body } from '../../views/registry.ts';
import { makeFormat, share, type Locale } from '../format.ts';
import { makeLabels } from '../labels.ts';
import { ARM_CTL, ARM_EXP, namePalette } from '../tokens.ts';
import { DEFAULT_DRAW, show } from './index.ts';
import { borBarBuild, catName, labelRoom, orrModel, orrTable } from './orr.ts';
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
    labelWidth: 120,
  };
}
const EN = ctxFor('en');
const ITT = { v: 1, population: 'ITT', where: { and: [] } };
const CATS = ['CR', 'PR', 'SD', 'PD', 'NE'] as const;

let P: Prepared;
const ask = (body: Body, group: unknown = ITT): ResponseResult => {
  const r = run(P, compose(body, group as never));
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r as ResponseResult;
};
beforeAll(() => {
  P = prepare(runPipeline(PUBLISHED_SEED).adam);
}, 60_000);

type Series = { data: number[]; name: string; label: { formatter: (q: object) => string } };
const seriesOf = (r: ResponseResult, ctx = EN) => {
  const b = borBarBuild(r, ctx);
  if (b.state !== 'chart') throw new Error(b.state);
  return { b, series: (b.option as { series: Series[] }).series };
};

describe('the section request', () => {
  it('is the best-response tile request with the switch parameter', () => {
    expect(responseBody('BOR')).toEqual(RESPONSE);
    expect(responseBody('CBOR')).toEqual({ ...RESPONSE, param: 'CBOR' });
  });
});

describe('objective response rate on the published seed', () => {
  it('BOR: the reference values (expected.json proportions[6], [7], differences[3])', () => {
    const ref = JSON.parse(readFileSync('scripts/reference/expected.json', 'utf8')) as {
      proportions: { x: number; n: number; scipy: [number, number] }[];
      differences: {
        x1: number;
        n1: number;
        x2: number;
        n2: number;
        estimate: number;
        ci: number[];
      }[];
    };
    const r = ask(responseBody('BOR'));
    const exp = r.rows.find((x) => x.key === ARM_EXP)!;
    const ctl = r.rows.find((x) => x.key === ARM_CTL)!;
    const [pe, pc, d] = [ref.proportions[6]!, ref.proportions[7]!, ref.differences[3]!];
    expect([pe.x, pe.n, pc.x, pc.n]).toEqual([151, 236, 118, 231]);
    expect([exp.orr.x, exp.n, ctl.orr.x, ctl.n]).toEqual([pe.x, pe.n, pc.x, pc.n]);
    expect(exp.orr.lower).toBeCloseTo(pe.scipy[0], 9);
    expect(exp.orr.upper).toBeCloseTo(pe.scipy[1], 9);
    expect(ctl.orr.lower).toBeCloseTo(pc.scipy[0], 9);
    expect(ctl.orr.upper).toBeCloseTo(pc.scipy[1], 9);
    expect([d.x1, d.n1, d.x2, d.n2]).toEqual([151, 236, 118, 231]);
    expect(r.difference!.estimate).toBeCloseTo(d.estimate, 12);
    expect(r.difference!.lower).toBeCloseTo(d.ci[0]!, 9);
    expect(r.difference!.upper).toBeCloseTo(d.ci[1]!, 9);
    // the seed-selection targets T12 (spec/seed-targets.json: orrSoc, orrKvr, orrDifference)
    const targets = JSON.parse(readFileSync('spec/seed-targets.json', 'utf8')) as {
      comparison: string;
      checks: { quantity: string; lower: { value: number }; upper: { value: number } }[];
    };
    // compared without rounding ("comparison": "raw"), both ends inclusive
    expect(targets.comparison).toBe('raw');
    const bound = (q: string) => targets.checks.find((x) => x.quantity === q)!;
    const within = (q: string, v: number) => {
      expect(v).toBeGreaterThanOrEqual(bound(q).lower.value);
      expect(v).toBeLessThanOrEqual(bound(q).upper.value);
    };
    within('orrKvr', exp.orr.estimate! * 100);
    within('orrSoc', ctl.orr.estimate! * 100);
    within('orrDifference', r.difference!.estimate! * 100);
  });

  it('BOR and CBOR: the counts of the published seed', () => {
    const counts = (p: 'BOR' | 'CBOR') =>
      ask(responseBody(p)).rows.map((x) => [
        x.key,
        x.n,
        ...CATS.map((c) => x.counts[c]),
        x.counts.missing,
      ]);
    expect(counts('BOR')).toEqual([
      [ARM_EXP, 236, 11, 140, 58, 19, 8, 0],
      [ARM_CTL, 231, 5, 113, 81, 24, 8, 0],
    ]);
    expect(counts('CBOR')).toEqual([
      [ARM_EXP, 236, 10, 123, 76, 19, 8, 0],
      [ARM_CTL, 231, 5, 98, 96, 24, 8, 0],
    ]);
  });

  it('the table: every number is the engine value; names with abbreviations, no bare codes', () => {
    for (const p of ['BOR', 'CBOR'] as const) {
      const r = ask(responseBody(p));
      const t = orrTable(orrModel(r, EN), EN);
      const heads = t.rows.map((x) => x.head);
      for (const c of CATS) expect(heads).not.toContain(c);
      expect(heads).toEqual([
        'n',
        'Complete response (CR)',
        'Partial response (PR)',
        'Stable disease (SD)',
        'Progressive disease (PD)',
        'Not evaluable (NE)',
        'Objective response rate',
        '95% CI',
      ]);
      expect(t.columns.map((c) => c.label)).toEqual(['', 'KVR-3318', 'Control', 'Difference']);
      const values = t.rows.map((x) => x.cells.map((c) => c.value));
      expect(values[0]).toEqual([...r.rows.map((x) => x.n), null]);
      CATS.forEach((c, i) => {
        expect(values[i + 1]).toEqual([...r.rows.map((x) => x.counts[c]), null]);
        expect(t.rows[i + 1]!.cells.slice(0, 2).map((x) => x.share)).toEqual(
          r.rows.map((x) => share(x.counts[c], x.n)),
        );
      });
      expect(values[6]).toEqual([...r.rows.map((x) => x.orr.estimate), r.difference!.estimate]);
      expect(t.rows[7]!.cells.map((c) => c.range)).toEqual([
        ...r.rows.map((x) => [x.orr.lower, x.orr.upper]),
        [r.difference!.lower, r.difference!.upper],
      ]);
    }
  });

  it('the difference line and the ORR are the engine values, never recomputed', () => {
    const r = ask(responseBody('BOR'));
    const m = orrModel(r, EN);
    expect(m.differenceText).toBe('+12.9 percentage points (95% CI +4.0 to +21.8)');
    expect(m.compared).toEqual(['KVR-3318', 'Control']);
    const hand: ResponseResult = {
      ...r,
      rows: r.rows.map((x) => ({ ...x, orr: { ...x.orr, estimate: 0.5 } })),
    };
    expect(
      orrTable(orrModel(hand, EN), EN)
        .rows[6]!.cells.slice(0, 2)
        .map((c) => c.value),
    ).toEqual([0.5, 0.5]);
  });

  it('three languages: the names of the dictionary, the summary names the parameter', () => {
    const r = ask(responseBody('CBOR'));
    const want = {
      en: ['Complete response (CR)', 'confirmed'],
      ja: ['完全奏効 (CR)', '確定'],
      zh: ['完全缓解 (CR)', '已确认'],
    } as const;
    for (const l of ['en', 'ja', 'zh'] as const) {
      const ctx = ctxFor(l);
      const m = orrModel(r, ctx);
      expect(catName(m.cats[0]!, ctx)).toBe(
        ctx.labels.t('withCode', { label: ctx.labels.value('DERIVED.BOR', 'CR'), code: 'CR' }),
      );
      expect(catName(m.cats[0]!, ctx).startsWith(want[l][0].split(' ')[0]!)).toBe(true);
      const s = show('orr', r, responseBody('CBOR'), DEFAULT_DRAW, ctx);
      expect(s.state).toBe('dom');
      if (s.state === 'dom') expect(s.summary).toContain(want[l][1]);
    }
  });
});

describe('stacked response bar', () => {
  it('one 100% bar per arm, CR to NE in order, each segment count / n, bor colours, NE hatched', () => {
    for (const p of ['BOR', 'CBOR'] as const) {
      const r = ask(responseBody(p));
      const { b, series } = seriesOf(r);
      expect(series.map((s) => s.name)).toEqual([
        'Complete response (CR)',
        'Partial response (PR)',
        'Stable disease (SD)',
        'Progressive disease (PD)',
        'Not evaluable (NE)',
      ]);
      CATS.forEach((c, j) =>
        expect(series[j]!.data).toEqual(r.rows.map((x) => share(x.counts[c], x.n))),
      );
      r.rows.forEach((_, i) =>
        expect(series.reduce((a, s) => a + s.data[i]!, 0)).toBeCloseTo(1, 12),
      );
      if (b.state !== 'chart') throw new Error();
      expect(b.legend.map((x) => x.token)).toEqual([
        'bor-cr',
        'bor-pr',
        'bor-sd',
        'bor-pd',
        'bor-ne',
      ]);
      expect(b.legend.map((x) => !!x.hatch)).toEqual([false, false, false, false, true]);
      const styles = (b.option as { series: { itemStyle: Record<string, unknown> }[] }).series;
      expect(styles.map((s) => s.itemStyle['color'])).toEqual(b.legend.map((x) => x.token));
      // SD and NE keep their outline (D31)
      expect(styles.map((s) => s.itemStyle['borderColor'])).toEqual([
        'surface-panel',
        'surface-panel',
        'line-input',
        'surface-panel',
        'line-input',
      ]);
    }
  });

  it('a share label only where the segment is wide enough for its text', () => {
    const r = ask(responseBody('BOR'));
    const label = (width: number, j: number, i: number) =>
      seriesOf(r, ctxFor('en', width)).series[j]!.label.formatter({ dataIndex: i });
    // 900 px: plot 900 - 120 - 16 = 764 px; CR 4.7% = 36 px < room for "4.7%"
    expect(labelRoom('4.7%')).toBeGreaterThan(36);
    expect(label(900, 0, 0)).toBe('');
    expect(label(900, 1, 0)).toBe('59.3%');
    expect(label(900, 2, 0)).toBe('24.6%');
    // PD 8.1% = 62 px: room for "8.1%" (45 px)
    expect(label(900, 3, 0)).toBe('8.1%');
    // a narrow tile: fewer labels
    expect(label(375, 3, 0)).toBe('');
    expect(label(375, 1, 0)).toBe('59.3%');
    // unknown width: from 12%
    expect(label(0, 3, 0)).toBe('');
    expect(label(0, 2, 0)).toBe('24.6%');
  });

  it('tooltip: the count and its share of the arm', () => {
    const r = ask(responseBody('BOR'));
    const { b } = seriesOf(r);
    const tip = (b.option as { tooltip: { formatter: (q: object) => string } }).tooltip.formatter({
      dataIndex: 1,
      seriesIndex: 2,
    });
    expect(tip).toContain('Control · Stable disease (SD)');
    expect(tip).toContain('>81<');
    expect(tip).toContain('Share of Control');
    expect(tip).toContain('35.1%');
  });
});

describe('edge groups', () => {
  const where = (w: unknown) => ({ v: 1, population: 'ITT', where: w });
  it('no patient: both views say so; no difference', () => {
    const r = ask(responseBody('BOR'), where({ or: [] }));
    expect(show('orr', r, RESPONSE, DEFAULT_DRAW, EN).state).toBe('empty');
    expect(show('borbar', r, RESPONSE, DEFAULT_DRAW, EN).state).toBe('empty');
  });
  it('one arm only: the empty arm keeps its row with n = 0; the difference is a sentence', () => {
    const r = ask(responseBody('BOR'), where({ field: 'ADSL.TRT01P', op: 'in', value: [ARM_CTL] }));
    const m = orrModel(r, EN);
    expect(m.rows.map((x) => [x.label, x.n])).toEqual([
      ['KVR-3318', 0],
      ['Control', 231],
    ]);
    expect(m.differenceText).toBe('A comparison needs exactly two arms in the group');
    expect(m.compared).toBeNull();
    const t = orrTable(m, EN);
    expect(t.rows[6]!.cells.map((c) => c.text)).toEqual([
      '–',
      '51.1%',
      'A comparison needs exactly two arms in the group',
    ]);
    // the empty arm's bar has no segment and no label
    const { series } = seriesOf(r);
    expect(series.map((s) => s.data[0])).toEqual([0, 0, 0, 0, 0]);
    expect(series.map((s) => s.label.formatter({ dataIndex: 0 }))).toEqual(['', '', '', '', '']);
  });
  it('one patient: 100% in one category', () => {
    const one = P.ids[P.populations.get('ITT')!.indexOf(1)]!;
    const r = ask(responseBody('BOR'), where({ field: 'ADSL.USUBJID', op: 'in', value: [one] }));
    const { series } = seriesOf(r);
    const filled = series.filter((s) => s.data.some((v) => v === 1));
    expect(filled).toHaveLength(1);
    expect(r.rows.reduce((a, x) => a + x.n, 0)).toBe(1);
  });
  it('every patient not evaluable (a hand-made result): ORR 0%, the NE bar full, no crash', () => {
    const r = ask(responseBody('BOR'));
    const hand: ResponseResult = {
      ...r,
      rows: r.rows.map((x) => ({
        ...x,
        counts: { CR: 0, PR: 0, SD: 0, PD: 0, NE: x.n, missing: 0 },
        orr: { x: 0, n: x.n, estimate: 0, lower: 0, upper: 0.0155 },
      })),
    };
    const { series } = seriesOf(hand);
    expect(series[4]!.data).toEqual([1, 1]);
    expect(
      orrTable(orrModel(hand, EN), EN)
        .rows[6]!.cells.slice(0, 2)
        .map((c) => c.text),
    ).toEqual(['0.0%', '0.0%']);
  });
  it('every rate 0 or 1: the difference is out-of-range (no Wald width), the page says not estimable', () => {
    const bor = P.subjectColumns.get('DERIVED.BOR')!;
    const arm = P.subjectColumns.get('ADSL.TRT01P')!;
    const itt = P.populations.get('ITT')!;
    const pick = (a: string, test: (v: unknown) => boolean) =>
      P.ids.find((_, i) => itt[i] === 1 && arm[i] === a && test(bor[i]))!;
    const resp = (v: unknown) => v === 'CR' || v === 'PR';
    const cases: [string, string[]][] = [
      // the NE-only group: 0 of 8 against 0 of 8
      ['NE only', []],
      // 1 of 1 against 0 of 1: the estimate would be 1, still no interval
      ['100% vs 0%', [pick(ARM_EXP, resp), pick(ARM_CTL, (v) => !resp(v))]],
      ['100% vs 100%', [pick(ARM_EXP, resp), pick(ARM_CTL, resp)]],
    ];
    for (const [label, ids] of cases) {
      const where = ids.length
        ? { field: 'ADSL.USUBJID', op: 'in', value: ids }
        : { field: 'DERIVED.BOR', op: 'in', value: ['NE'] };
      const r = ask(responseBody('BOR'), { v: 1, population: 'ITT', where });
      expect(r.difference, label).toEqual({
        status: 'out-of-range',
        other: ARM_EXP,
        estimate: null,
        lower: null,
        upper: null,
      });
      const m = orrModel(r, EN);
      expect(m.differenceText, label).toBe('Not estimable');
      expect(m.compared, label).toEqual(['KVR-3318', 'Control']);
      for (const l of ['ja', 'zh'] as const)
        expect(orrModel(r, ctxFor(l)).differenceText).toBe(l === 'ja' ? '推定不能' : '无法估计');
    }
    // a positive standard error stays ok (one responder of two against none of one)
    const mixed = [
      pick(ARM_EXP, resp),
      pick(ARM_EXP, (v) => !resp(v)),
      pick(ARM_CTL, (v) => !resp(v)),
    ];
    const r = ask(responseBody('BOR'), {
      v: 1,
      population: 'ITT',
      where: { field: 'ADSL.USUBJID', op: 'in', value: mixed },
    });
    expect(r.difference!.status).toBe('ok');
    expect(r.difference!.estimate).toBeCloseTo(0.5, 12);
  });
  it('a patient without a response (screened population): the missing category appears', () => {
    const r = ask(responseBody('BOR'), { v: 1, population: 'SCREENED', where: { and: [] } });
    const m = orrModel(r, EN);
    expect(m.cats.map((c) => c.key)).toContain('missing');
    expect(catName(m.cats.at(-1)!, EN)).toBe('No response assessment');
  });
  it('a result of another type is the wrong view, not a crash', () => {
    const flow = run(
      P,
      compose({ v: 1, type: 'flow', steps: ['ADSL.TRT01P', 'ADSL.SEX'] }, ITT as never),
    );
    expect(show('orr', flow, {}, DEFAULT_DRAW, EN).state).toBe('wrong');
    expect(show('borbar', flow, {}, DEFAULT_DRAW, EN).state).toBe('wrong');
  });
});

describe('the response bar filling a dashboard cell (P2-3)', () => {
  it('the page keeps its 22 px bars and own height; filling, the bars and height follow the cell', () => {
    const r = ask(RESPONSE);
    const page = borBarBuild(r, EN);
    const fill = borBarBuild(r, EN, true);
    if (page.state !== 'chart' || fill.state !== 'chart') throw new Error('not a chart');
    const bars = (b: typeof page) =>
      (b.option as { series: { barWidth: unknown; barMaxWidth?: unknown }[] }).series[0]!;
    expect(bars(page)).toMatchObject({ barWidth: 22 });
    expect(page.height).toBe(2 * 44 + 40);
    expect(bars(fill)).toMatchObject({ barWidth: '50%', barMaxWidth: 64 });
    expect(fill.height).toBe(0);
    // the same data, table and words
    expect(fill.table).toEqual(page.table);
    expect(fill.summary).toBe(page.summary);
  });
});
