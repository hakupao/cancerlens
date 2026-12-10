import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../i18n/en.json';
import ja from '../../i18n/ja.json';
import zh from '../../i18n/zh.json';
import { AGE_BINS, ARM_BY_BOR, ENROLMENT } from '../pages/requests.ts';
import type { Body } from '../views/registry.ts';
import {
  chartAnnounce,
  chartCaption,
  chartMethod,
  chartTitle,
  readingOf,
  unitName,
  type T,
} from './texts.ts';
import { fromBody, dimFields, factsOf, INTERVALS, SOURCES, summaryFields } from './config.ts';
import { pickField } from '../explore/fields.ts';
import { makeFormat } from '../charts/format.ts';
import { makeLabels } from '../charts/labels.ts';

const MESSAGES = { en, ja, zh } as const;
const tFor = (locale: keyof typeof MESSAGES): T => {
  const t = createTranslator({
    locale,
    messages: MESSAGES[locale] as never,
    namespace: 'builder' as never,
  });
  return (k, v) => (t as (a: string, b?: unknown) => string)(k, v);
};
const EN = tFor('en');
const JA = tFor('ja');
const ZH = tFor('zh');
/** The chart layer's name function in a language. */
const namesFor = (locale: keyof typeof MESSAGES, without: string[] = []) => {
  // `without`: field names taken out of the dictionary, to see the fallback
  const all = MESSAGES[locale] as unknown as Record<string, Record<string, unknown>>;
  const fields = Object.fromEntries(
    Object.entries(all['fields']!).filter(([k]) => !without.includes(k)),
  );
  const messages = { ...all, fields } as Record<string, unknown>;
  const t = createTranslator({ locale, messages: messages as never, namespace: 'chart' as never });
  const tt = (k: string, v?: Record<string, string | number>) =>
    (t as (a: string, b?: unknown) => string)(k, v);
  return makeLabels(messages, tt, makeFormat(locale, tt('nr'))).field;
};
const N_EN = namesFor('en');
const N_JA = namesFor('ja');
const N_ZH = namesFor('zh');

const req = (source: string, by: unknown[], metric: unknown = { count: 'subjects' }): Body => ({
  v: 1,
  type: 'aggregate',
  source,
  by,
  metric,
});
const ARM = { field: 'ADSL.TRT01P' };
const SEX = { field: 'ADSL.SEX' };
const TERM = { field: 'ADAE.AEDECOD' };
const GRADE = { field: 'ADAE.ATOXGRN' };

describe('names (one function for every text of a chart)', () => {
  const ALL = [...new Set(SOURCES.flatMap((src) => [...dimFields(src), ...summaryFields(src)]))];
  it('every field offered, in three languages: a name, never the id', () => {
    for (const names of [N_EN, N_JA, N_ZH])
      for (const id of ALL) {
        const n = names(id);
        expect(n.trim(), id).not.toBe('');
        expect(n, id).not.toContain(id);
        expect(n, id).not.toMatch(/^(ADSL|ADAE|ADRS|ADTR|ADTTE|DERIVED)\./);
      }
    expect(ALL.length).toBeGreaterThan(100);
  });

  it('the dictionary first (in the language), else the ADaM label', () => {
    expect([N_EN, N_JA, N_ZH].map((f) => f('ADSL.TRT01P'))).toEqual([
      'Treatment arm',
      '治療群',
      '治疗组',
    ]);
    expect(N_EN('DERIVED.BOR')).toBe('Best overall response');
    expect(N_JA('ADSL.AGE')).toBe('年齢（歳）');
    expect([N_EN, N_JA, N_ZH].map((f) => f('ADAE.ASTDY'))).toEqual([
      'Onset time, study day',
      '発現時期（試験日）',
      '发生时间（研究日）',
    ]);
    // a field the dictionary does not name: its ADaM label, in every language
    expect(
      (['en', 'ja', 'zh'] as const).map((l) => namesFor(l, ['ADAE_ASTDY'])('ADAE.ASTDY')),
    ).toEqual(Array(3).fill('Analysis Start Relative Day'));
    expect(N_ZH('DERIVED.AEWORST')).toBe('不良事件的最高分级');
  });

  it('a date is named with its period, in three languages, for every period', () => {
    const want: Record<string, string[]> = {
      // the dictionary's own text per period
      'ADSL.RANDDT': [
        'Week of randomization',
        'Month of randomization',
        'Quarter of randomization',
        'Year of randomization',
        'ランダム化の週',
        'ランダム化の月',
        'ランダム化の四半期',
        'ランダム化の年',
        '随机化周',
        '随机化月份',
        '随机化季度',
        '随机化年份',
      ],
      // the name and the period
      'ADAE.ASTDT': [
        'Onset date, by week',
        'Onset date, by month',
        'Onset date, by quarter',
        'Onset date, by year',
        '発現日（週ごと）',
        '発現日（月ごと）',
        '発現日（四半期ごと）',
        '発現日（年ごと）',
        '发生日期（按周）',
        '发生日期（按月）',
        '发生日期（按季度）',
        '发生日期（按年）',
      ],
    };
    for (const [id, names] of Object.entries(want))
      expect([N_EN, N_JA, N_ZH].flatMap((f) => INTERVALS.map((i) => f(id, i)))).toEqual(names);
    // without a period (a title of a summary, say), no period is named
    expect(N_EN('ADSL.RANDDT')).toBe('Date of randomization');
    // every date field, every period: never "month" by another period
    for (const id of ALL.filter((x) => factsOf(x)!.kind === 'date'))
      for (const i of ['week', 'quarter', 'year'])
        expect(N_EN(id, i).toLowerCase(), `${id} ${i}`).not.toContain('month');
  });
});

describe('names: an axis with its unit, running text without', () => {
  const UNITS: Record<string, RegExp> = {
    en: /\b(years?|days?|mm|organ sites)\b|%|\(Days\)/,
    ja: /歳|日数|（mm）/,
    zh: /岁|天|（mm）/,
  };
  it('every number field with a unit, three languages', () => {
    const fields = [
      ...new Set(SOURCES.flatMap((src) => [...dimFields(src), ...summaryFields(src)])),
    ]
      .map((id) => ({ id, unit: pickField(id)?.unit }))
      .filter((f) => factsOf(f.id)!.kind === 'number' && f.unit && f.unit !== '%');
    expect(fields.length).toBeGreaterThan(10);
    for (const [l, names] of [
      ['en', N_EN],
      ['ja', N_JA],
      ['zh', N_ZH],
    ] as const)
      for (const f of fields) {
        const text = names(f.id, undefined, 'text');
        expect(text, `${l} ${f.id}`).not.toMatch(UNITS[l]!);
        expect(text.trim(), f.id).not.toBe('');
      }
    expect([N_EN, N_JA, N_ZH].map((n) => n('ADSL.AGE'))).toEqual([
      'Age, years',
      '年齢（歳）',
      '年龄（岁）',
    ]);
    expect([N_EN, N_JA, N_ZH].map((n) => n('ADSL.AGE', undefined, 'text'))).toEqual([
      'Age',
      '年齢',
      '年龄',
    ]);
    expect(N_EN('ADSL.TRTDURD')).toBe('Treatment duration, days');
    expect(N_EN('ADSL.TRTDURD', undefined, 'text')).toBe('Treatment duration');
    // without a dictionary name: the ADaM label, and in running text without its "(Days)"
    const bare = namesFor('en', ['ADSL_TRTDURD', 'ADSL_TRTDURD__text']);
    expect(bare('ADSL.TRTDURD')).toBe('Total Treatment Duration (Days)');
    expect(bare('ADSL.TRTDURD', undefined, 'text')).toBe('Total Treatment Duration');
    // a dictionary name with its unit has a running-text form too (Step 17a: BSLD in Table 1)
    expect(N_EN('ADSL.BSLD')).toBe('Sum of target lesion diameters at baseline, mm');
    expect(N_EN('ADSL.BSLD', undefined, 'text')).toBe('Sum of target lesion diameters at baseline');
  });

  it('titles, captions and read-out sentences use the text form', () => {
    const age = req('ADSL', [{ field: 'ADSL.SEX' }], { summary: 'ADSL.AGE' });
    for (const [t, n] of [
      [EN, N_EN],
      [JA, N_JA],
      [ZH, N_ZH],
    ] as const) {
      expect(chartTitle(age, t, n)).not.toMatch(/years|歳|岁/);
      expect(chartCaption(age, t, n)).not.toMatch(/years|歳|岁/);
    }
  });
});

describe('a summary by two dimensions', () => {
  it('names both in the caption', () => {
    const b = req('ADSL', [ARM, SEX], { summary: 'ADSL.AGE' });
    expect(chartCaption(b, EN, N_EN)).toMatch(
      /^Age of the patients in each combination of Treatment arm and Sex:/,
    );
    expect(chartCaption(b, JA, N_JA)).toMatch(
      /^治療群と性別の組み合わせごとの患者の 年齢。|^治療群と性別の組み合わせごとの患者の年齢。/,
    );
    expect(chartCaption(b, ZH, N_ZH)).toContain('治疗组与性别每种组合下');
  });
});

describe('a rate by two subject-level dimensions', () => {
  it('reads as a share of the combination, three languages', () => {
    const b = req('ADAE', [ARM, SEX]);
    expect(readingOf(fromBody(b)!)).toBe('rateCell');
    expect(chartCaption(b, EN, N_EN)).toBe(
      'Each bar is the share of the patients in that combination of Treatment arm and Sex who have at least one of the adverse event records; the table gives both numbers.',
    );
    expect(chartCaption(b, JA, N_JA)).toContain(
      '治療群と性別の組み合わせごとに、その組み合わせの全患者のうち',
    );
    expect(chartCaption(b, ZH, N_ZH)).toContain('占该组合全部患者的比例');
    expect(chartTitle(b, EN, N_EN)).toMatch(/Share of patients/);
  });
});

describe('chartTitle', () => {
  it('three languages: the default chart in the dictionary’s names, connectives and metric translated', () => {
    expect(chartTitle(ARM_BY_BOR, EN, N_EN)).toBe(
      'Treatment arm × Best overall response · Patients',
    );
    expect(chartTitle(ARM_BY_BOR, JA, N_JA)).toBe('治療群 × 最良総合効果 · 患者数');
    expect(chartTitle(ARM_BY_BOR, ZH, N_ZH)).toBe('治疗组 × 最佳总体疗效 · 患者数');
    expect(
      chartTitle(req('ADAE', [{ field: 'ADAE.AEDECOD' }], { count: 'records' }), JA, N_JA),
    ).toBe('有害事象名 · 有害事象のレコードの件数');
    // a field without a translated name: its ADaM label, with the language's spacing
    expect(
      chartTitle(
        req('ADAE', [{ field: 'ADAE.AEDECOD' }], { count: 'records' }),
        JA,
        namesFor('ja', ['ADAE_AEDECOD']),
      ),
    ).toBe('Dictionary-Derived Term · 有害事象のレコードの件数');
    const age = req('ADSL', [{ field: 'ADSL.AGE', bins: { width: 5 } }], { summary: 'ADSL.AGE' });
    expect(chartTitle(age, EN, N_EN)).toBe('Age · Median and range of Age');
    expect(chartTitle(age, JA, N_JA)).toBe('年齢 · 年齢の中央値と範囲');
    expect(chartTitle(age, ZH, N_ZH)).toBe('年龄 · 年龄的中位数与范围');
    expect(chartTitle(req('ADSL', [], { summary: 'ADSL.BSLD' }), EN, N_EN)).toBe(
      'All patients · Median and range of Sum of target lesion diameters at baseline',
    );
    expect(chartTitle(req('ADAE', [TERM], { count: 'records' }), EN, N_EN)).toBe(
      'Adverse event term · Number of adverse event records',
    );
    expect(chartTitle(req('ADAE', [TERM, { field: 'ADSL.TRT01A' }]), EN, N_EN)).toBe(
      'Adverse event term × Actual treatment · Share of patients with adverse event records',
    );
    expect(chartTitle(req('ADAE', [TERM]), ZH, N_ZH)).toBe('不良事件名称 · 有不良事件记录的患者数');
    expect(chartTitle(AGE_BINS, EN, N_EN)).toBe('Age · Patients');
    expect(chartTitle(ENROLMENT, JA, N_JA)).toBe('ランダム化の月 · 患者数');
  });

  it('a request the builder cannot make has a plain title', () => {
    expect(chartTitle({ ...ARM_BY_BOR, where: {} }, EN, N_EN)).toBe('Chart');
    expect(chartTitle(null, ZH, N_ZH)).toBe('图表');
  });
});

describe('captions: what each number is and what it is out of (§2.2)', () => {
  // the denominators of docs/request-protocol.md §2.2, one case (at least) per row
  it('share of the group (ADSL, one dimension): out of all patients in the group', () => {
    const b = req('ADSL', [SEX]);
    expect(readingOf(fromBody(b)!)).toBe('group');
    expect(chartCaption(b, EN, N_EN)).toBe(
      'How many patients of the current group have each value of Sex. Shares are out of all patients in the group.',
    );
  });

  it('share within a row (ADSL, two dimensions): each value of the first adds up to 100%', () => {
    expect(readingOf(fromBody(ARM_BY_BOR)!)).toBe('row');
    expect(chartCaption(ARM_BY_BOR, EN, N_EN)).toContain(
      'each value of Treatment arm adds up to 100%',
    );
    expect(chartCaption(ARM_BY_BOR, JA, N_JA)).toContain('治療群の値ごとに合計が 100%');
  });

  it('rate among the patients of a category (record source, patients, a subject-level dimension)', () => {
    const one = req('ADAE', [ARM]);
    expect(readingOf(fromBody(one)!)).toBe('rate');
    expect(chartCaption(one, EN, N_EN)).toBe(
      'Each bar is the share of the patients with that value of Treatment arm who have at least one of the adverse event records.',
    );
    const two = req('ADAE', [TERM, { field: 'ADSL.TRT01A' }]);
    expect(chartCaption(two, EN, N_EN)).toBe(
      'Each bar counts the patients with at least one of the adverse event records in that value of Adverse event term, as a share of all the patients with that value of Actual treatment.',
    );
    // the subject-level dimension gives the denominator, whichever place it has
    const swapped = req('ADAE', [{ field: 'ADSL.TRT01A' }, TERM]);
    expect(chartCaption(swapped, EN, N_EN)).toContain(
      'as a share of all the patients with that value of Actual treatment',
    );
    // never written as a plain number of patients
    for (const b of [one, two, swapped]) {
      expect(chartCaption(b, EN, N_EN)).not.toMatch(/^How many patients/);
      expect(chartTitle(b, EN, N_EN)).toMatch(/Share of patients/);
    }
    expect(chartCaption(one, ZH, N_ZH)).toContain('比例');
  });

  it('patients with any record (record source, record-level dimensions): a patient can be in several bars', () => {
    const b = req('ADAE', [TERM]);
    expect(readingOf(fromBody(b)!)).toBe('withRecords');
    expect(chartCaption(b, EN, N_EN)).toBe(
      'How many patients have at least one of the adverse event records in each value of Adverse event term. A patient with several records can be in several bars; shares are out of all patients in the group.',
    );
    expect(chartCaption(req('ADAE', [TERM, GRADE]), EN, N_EN)).toContain('can be in several bars');
  });

  it('share of records (records, one dimension): out of all those records', () => {
    const b = req('ADTR', [{ field: 'ADTR.AVISIT' }], { count: 'records' });
    expect(readingOf(fromBody(b)!)).toBe('records');
    expect(chartCaption(b, EN, N_EN)).toBe(
      'How many tumour measurement records of the current group’s patients have each value of Scan visit. Shares are out of all those records.',
    );
    const two = req('ADAE', [ARM, GRADE], { count: 'records' });
    expect(readingOf(fromBody(two)!)).toBe('recordsRow');
    expect(chartCaption(two, EN, N_EN)).toContain('adds up to 100%');
  });

  it('a summary: the dot, the thick and the thin line', () => {
    const b = req('ADSL', [ARM], { summary: 'ADSL.AGE' });
    expect(chartCaption(b, EN, N_EN)).toBe(
      'Age of the patients in each value of Treatment arm: the dot is the median, the thick line runs from the first to the third quartile (the middle half of the values) and the thin line from the smallest to the largest value.',
    );
    expect(chartCaption(req('ADAE', [], { summary: 'ADAE.ADURN' }), EN, N_EN)).toContain(
      'Duration of the adverse event records of the current group',
    );
    expect(chartCaption(b, ZH, N_ZH)).toContain('中位数');
  });
});

describe('method', () => {
  it('unit, missing values, bins or periods; no numbers', () => {
    expect(chartMethod(ARM_BY_BOR, EN)).toBe(
      'Each patient of the current group is counted once. A hidden missing category is left off the chart but still counts in the totals.',
    );
    expect(chartMethod(AGE_BINS, EN)).toBe(
      'Each patient of the current group is counted once. Values that are missing form their own category, shown last. Number bins include their lower edge and exclude their upper edge.',
    );
    expect(chartMethod(ENROLMENT, EN)).toContain('calendar month');
    expect(chartMethod(req('ADSL', [{ field: 'ADSL.RANDDT', interval: 'week' }]), EN)).toContain(
      'calendar week, from Monday',
    );
    expect(chartMethod(req('ADAE', [TERM]), EN)).toMatch(
      /^A patient is counted in a category when/,
    );
    expect(chartMethod(req('ADAE', [TERM], { count: 'records' }), EN)).toMatch(
      /^Each of the adverse event records/,
    );
    expect(chartMethod(req('ADSL', [], { summary: 'ADSL.AGE' }), EN)).toBe(
      'Statistics of the values of the patients; quartiles use the averaged empirical distribution.',
    );
    // Japanese and Chinese sentences are joined without a space
    expect(chartMethod(ARM_BY_BOR, JA)).toBe(
      '現在のグループの患者を 1 人 1 回数えます。隠した欠測カテゴリはチャートに出しませんが、合計には含みます。',
    );
    for (const b of [ARM_BY_BOR, AGE_BINS, ENROLMENT, req('ADAE', [TERM], { count: 'records' })])
      for (const t of [EN, ZH]) expect(chartMethod(b, t), chartMethod(b, t)).not.toMatch(/\d/);
  });
});

describe('announce', () => {
  it('title, form and the size of the group', () => {
    const name = (f: string) => ({ grouped: 'grouped bars' })[f] ?? f;
    expect(chartAnnounce(ARM_BY_BOR, 'grouped', 467, EN, name, N_EN)).toBe(
      'Treatment arm × Best overall response · Patients, grouped bars, 467 patients.',
    );
    expect(chartAnnounce(ARM_BY_BOR, 'grouped', 1234, ZH, () => '分组', N_ZH)).toBe(
      '治疗组 × 最佳总体疗效 · 患者数，分组，1,234 例。',
    );
  });
});

describe('units of the registry in three languages', () => {
  it('the six units, and one without a name', () => {
    const units = [
      ...new Set(
        [...new Set(SOURCES.flatMap((src) => [...dimFields(src), ...summaryFields(src)]))]
          .map((id) => pickField(id)?.unit)
          .filter((u): u is string => !!u),
      ),
    ].sort();
    expect(units).toEqual(['%', 'U/mL', 'days', 'mm', 'organ sites', 'years']);
    const want: Record<string, string[]> = {
      years: ['years', '歳', '岁'],
      days: ['days', '日', '天'],
      'organ sites': ['organ sites', '臓器', '器官部位'],
      mm: ['mm', 'mm', 'mm'],
      '%': ['%', '%', '%'],
      'U/mL': ['U/mL', 'U/mL', 'U/mL'],
    };
    for (const u of units)
      expect(
        [EN, JA, ZH].map((t) => unitName(u, t)),
        u,
      ).toEqual(want[u]);
    expect(unitName('furlongs', JA)).toBe('furlongs');
    expect(JA('widthUnit', { unit: unitName('years', JA) })).toBe('階級の幅（歳）');
  });
});
