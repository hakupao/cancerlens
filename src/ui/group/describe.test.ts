import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../i18n/en.json';
import ja from '../../i18n/ja.json';
import zh from '../../i18n/zh.json';
import { brushCondition } from '../grid/brush.ts';
import type { DistBucket } from '../grid/distribution.ts';
import { describeCondition, describeParts, type Translate } from './describe.ts';

const tr = (locale: string, messages: typeof en): Translate => {
  const t = createTranslator({ locale, messages, namespace: 'groupText' });
  return (key, values) => (t as (k: string, v?: unknown) => string)(key, values);
};
const T = { en: tr('en', en), ja: tr('ja', ja as typeof en), zh: tr('zh', zh as typeof en) };
const LABELS: Record<string, string> = {
  'ADSL.ECOGBL': 'ECOG at Baseline',
  'ADSL.AGE': 'Age',
  'ADAE.ATOXGRN': 'Analysis Toxicity Grade',
  'ADSL.SEX': 'Sex',
};
const label = (f: string) => LABELS[f] ?? null;
const ORDER: Record<string, unknown[]> = {
  'ADSL.ECOGBL': [0, 1, 2, 3, 4],
  'ADAE.ATOXGRN': [1, 2, 3, 4, 5],
  'DERIVED.BOR': ['CR', 'PR', 'SD', 'PD', 'NE'],
};
const order = (f: string) => ORDER[f] ?? null;
const say = (node: unknown) => ({
  en: describeCondition(node, T.en, label),
  ja: describeCondition(node, T.ja, label),
  zh: describeCondition(node, T.zh, label),
});

const ECOG = { field: 'ADSL.ECOGBL', op: 'in', value: [0, 1] };
const BIN = {
  and: [
    { field: 'ADSL.AGE', op: 'between', value: { min: 60 } },
    { field: 'ADSL.AGE', op: 'lt', value: 70 },
  ],
};
const SEX = { field: 'ADSL.SEX', op: 'in', value: ['F'] };

describe('a condition in words, in three languages', () => {
  it('leaves: label (name): values; one bin as a ≤ … < b', () => {
    expect(say(ECOG)).toEqual({
      en: 'ECOG at Baseline (ECOGBL): 0, 1',
      ja: 'ECOG at Baseline (ECOGBL): 0、1',
      zh: 'ECOG at Baseline (ECOGBL): 0、1',
    });
    expect(say({ and: [ECOG] }).en).toBe('ECOG at Baseline (ECOGBL): 0, 1');
    expect(say(BIN)).toEqual({
      en: 'Age (AGE): 60 ≤ … < 70',
      ja: 'Age (AGE): 60 ≤ … < 70',
      zh: 'Age (AGE): 60 ≤ … < 70',
    });
  });
  it('every operator', () => {
    const f = 'ADSL.AGE';
    expect(say({ field: f, op: 'between', value: { min: 3, max: 5 } })).toEqual({
      en: 'Age (AGE): 3 to 5',
      ja: 'Age (AGE): 3 〜 5',
      zh: 'Age (AGE): 3 至 5',
    });
    // negative numbers with the minus sign (U+2212)
    expect(say({ field: f, op: 'between', value: { min: -40, max: -20 } }).en).toBe(
      'Age (AGE): \u221240 to \u221220',
    );
    expect(say({ field: f, op: 'lt', value: -30 }).en).toBe('Age (AGE): < \u221230');
    // dates: words between the two days, never a dash next to their hyphens
    expect(
      say({ field: 'ADSL.RANDDT', op: 'between', value: { min: '2024-01-01', max: '2024-06-30' } }),
    ).toEqual({
      en: 'RANDDT: 2024-01-01 to 2024-06-30',
      ja: 'RANDDT: 2024-01-01 〜 2024-06-30',
      zh: 'RANDDT: 2024-01-01 至 2024-06-30',
    });
    expect(say({ field: f, op: 'between', value: { min: 3 } }).en).toBe('Age (AGE): ≥ 3');
    expect(say({ field: f, op: 'between', value: { max: 5 } }).en).toBe('Age (AGE): ≤ 5');
    expect(say({ field: f, op: 'lt', value: 5 }).en).toBe('Age (AGE): < 5');
    expect(say({ field: f, op: 'gt', value: 5 }).en).toBe('Age (AGE): > 5');
    expect(say({ field: f, op: 'isMissing' })).toEqual({
      en: 'Age (AGE): missing',
      ja: 'Age (AGE): 欠測',
      zh: 'Age (AGE): 缺失',
    });
    expect(say({ field: f, op: 'notMissing' })).toEqual({
      en: 'Age (AGE): not missing',
      ja: 'Age (AGE): 欠測でない',
      zh: 'Age (AGE): 非缺失',
    });
    expect(say({ field: 'ADSL.SEX', op: 'notIn', value: ['F', 'M'] })).toEqual({
      en: 'Sex (SEX): none of: F, M',
      ja: 'Sex (SEX): F、M 以外',
      zh: 'Sex (SEX): 不是 F、M',
    });
    expect(say({ field: 'ADSL.DTHFL', op: 'is', value: 'Y' }).en).toBe('DTHFL: Y');
    expect(say({ field: 'ADSL.DTHFL', op: 'is', value: 'N' }).en).toBe('DTHFL: N');
  });
  it('values and missing on one field read as one', () => {
    expect(say({ or: [{ and: [ECOG] }, { field: 'ADSL.ECOGBL', op: 'isMissing' }] })).toEqual({
      en: 'ECOG at Baseline (ECOGBL): 0, 1 or missing',
      ja: 'ECOG at Baseline (ECOGBL): 0、1 または 欠測',
      zh: 'ECOG at Baseline (ECOGBL): 0、1 或 缺失',
    });
    expect(say({ or: [BIN, { field: 'ADSL.AGE', op: 'isMissing' }] }).en).toBe(
      'Age (AGE): 60 ≤ … < 70 or missing',
    );
  });
  it('and, or, not, with brackets around a list inside a list', () => {
    expect(say({ and: [SEX, { or: [ECOG, BIN] }] })).toEqual({
      en: 'Sex (SEX): F and (ECOG at Baseline (ECOGBL): 0, 1 or Age (AGE): 60 ≤ … < 70)',
      ja: 'Sex (SEX): F かつ （ECOG at Baseline (ECOGBL): 0、1 または Age (AGE): 60 ≤ … < 70）',
      zh: 'Sex (SEX): F 且 （ECOG at Baseline (ECOGBL): 0、1 或 Age (AGE): 60 ≤ … < 70）',
    });
    expect(say({ not: SEX })).toEqual({
      en: 'not (Sex (SEX): F)',
      ja: '「Sex (SEX): F」ではない',
      zh: '非（Sex (SEX): F）',
    });
    expect(say({ and: [] }).en).toBe('no condition');
    expect(say({ or: [] }).zh).toBe('无人');
  });
  it('exists: the dataset, at least n records, and the condition on them', () => {
    const grade = {
      exists: 'ADAE',
      where: { field: 'ADAE.ATOXGRN', op: 'between', value: { min: 3, max: 5 } },
    };
    expect(say({ and: [grade] })).toEqual({
      en: 'ADAE ≥ 1 record: Analysis Toxicity Grade (ATOXGRN): 3 to 5',
      ja: 'ADAE ≥ 1 件：Analysis Toxicity Grade (ATOXGRN): 3 〜 5',
      zh: 'ADAE ≥ 1 条：Analysis Toxicity Grade (ATOXGRN): 3 至 5',
    });
    expect(say({ ...grade, atLeast: 2 }).en).toBe(
      'ADAE ≥ 2 records: Analysis Toxicity Grade (ATOXGRN): 3 to 5',
    );
    expect(say({ exists: 'ADTR', where: { and: [] } }).zh).toBe('ADTR ≥ 1 条');
  });
});

describe('every shape the column filter writes reads as one flat sentence', () => {
  const b = (key: string | number | null, extra: Partial<DistBucket> = {}): DistBucket => ({
    key,
    count: 1,
    subjects: 1,
    ...extra,
  });
  const ecog = [0, 1, 2].map((k) => b(k)).concat(b(null));
  const age = [6, 7].map((k) => b(k, { min: k * 10, max: k * 10 + 10 })).concat(b(null));
  const rand = [
    b('2023-01-01', { from: '2023-01-01', to: '2023-01-31' }),
    b('2023-02-01', { from: '2023-02-01', to: '2023-02-28' }),
    b(null),
  ];
  const fl = [b('Y'), b('N'), b(null)];
  const gr = [1, 2, 3].map((k) => b(k)).concat(b(null));
  const field = (id: string, kind: string, dataset: string | null = null) => ({
    id,
    kind,
    dataset,
  });
  const cases: [string, ReturnType<typeof brushCondition>, string][] = [
    [
      'values',
      brushCondition(field('ADSL.ECOGBL', 'ordinal'), ecog, [0, 2]),
      'ECOG at Baseline (ECOGBL): 0, 2',
    ],
    [
      'adjacent values',
      brushCondition(field('ADSL.ECOGBL', 'ordinal'), ecog, [0, 1]),
      'ECOG at Baseline (ECOGBL): 0–1',
    ],
    [
      'one value',
      brushCondition(field('ADSL.ECOGBL', 'ordinal'), ecog, [2]),
      'ECOG at Baseline (ECOGBL): 2',
    ],
    [
      'missing only',
      brushCondition(field('ADSL.ECOGBL', 'ordinal'), ecog, [null]),
      'ECOG at Baseline (ECOGBL): missing',
    ],
    [
      'values + missing',
      brushCondition(field('ADSL.ECOGBL', 'ordinal'), ecog, [0, null]),
      'ECOG at Baseline (ECOGBL): 0 or missing',
    ],
    ['bins', brushCondition(field('ADSL.AGE', 'number'), age, [6, 7]), 'Age (AGE): 60 ≤ … < 80'],
    [
      'bin + missing',
      brushCondition(field('ADSL.AGE', 'number'), age, [7, null]),
      'Age (AGE): 70 ≤ … < 80 or missing',
    ],
    [
      'periods',
      brushCondition(field('ADSL.RANDDT', 'date'), rand, ['2023-01-01', '2023-02-01']),
      'RANDDT: 2023-01-01 to 2023-02-28',
    ],
    ['flag', brushCondition(field('ADSL.ITTFL', 'flag'), fl, ['Y']), 'ITTFL: Y'],
    [
      'flag both',
      brushCondition(field('ADSL.ITTFL', 'flag'), fl, ['Y', 'N']),
      'ITTFL: not missing',
    ],
    [
      'records',
      brushCondition(field('ADAE.ATOXGRN', 'ordinal', 'ADAE'), gr, [2, 3]),
      'ADAE ≥ 1 record: Analysis Toxicity Grade (ATOXGRN): 2–3',
    ],
    [
      'records + missing',
      brushCondition(field('ADAE.ATOXGRN', 'ordinal', 'ADAE'), gr, [3, null]),
      'ADAE ≥ 1 record: Analysis Toxicity Grade (ATOXGRN): 3 or missing',
    ],
  ];
  for (const [name, r, want] of cases)
    it(name, () => {
      if (!r.ok) throw new Error(r.reason);
      const text = describeCondition(r.condition, T.en, label, order);
      expect(text).toBe(want);
      expect(text).not.toMatch(/\(\(| and |^\(/);
    });
});

describe('ordinal spans and the two parts of a tag', () => {
  it('adjacent ordinal values as a span; values with a gap one by one', () => {
    const g = (value: unknown[]) => ({ field: 'ADAE.ATOXGRN', op: 'in', value });
    expect(describeCondition(g([3, 4, 5]), T.en, label, order)).toBe(
      'Analysis Toxicity Grade (ATOXGRN): 3–5',
    );
    expect(describeCondition(g([1, 3]), T.en, label, order)).toBe(
      'Analysis Toxicity Grade (ATOXGRN): 1, 3',
    );
    // a named ordinal is always listed: "CR–SD" would hide PR
    expect(
      describeCondition(
        { field: 'DERIVED.BOR', op: 'in', value: ['CR', 'PR', 'SD'] },
        T.en,
        label,
        order,
      ),
    ).toBe('BOR: CR, PR, SD');
    // without an order (not an ordinal) the values are listed
    expect(describeCondition(g([3, 4, 5]), T.en, label)).toBe(
      'Analysis Toxicity Grade (ATOXGRN): 3, 4, 5',
    );
  });
  it('head: the variable with the record prefix; tail: the values', () => {
    const rec = {
      and: [
        {
          exists: 'ADAE',
          where: { and: [{ field: 'ADAE.ATOXGRN', op: 'in', value: [3, 4, 5] }] },
        },
      ],
    };
    expect(describeParts(rec, T.en, label, order)).toEqual({
      head: 'ADAE ≥ 1 record: Analysis Toxicity Grade (ATOXGRN): ',
      tail: '3–5',
    });
    expect(describeParts(rec, T.zh, label, order)).toEqual({
      head: 'ADAE ≥ 1 条：Analysis Toxicity Grade (ATOXGRN): ',
      tail: '3–5',
    });
    // a list over several fields has no head: all of it is the values part
    const both = {
      or: [
        { field: 'ADSL.SEX', op: 'in', value: ['F'] },
        { field: 'ADSL.AGE', op: 'lt', value: 40 },
      ],
    };
    expect(describeParts(both, T.en, label)).toEqual({
      head: '',
      tail: 'Sex (SEX): F or Age (AGE): < 40',
    });
  });
});
