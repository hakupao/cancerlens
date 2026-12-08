import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../i18n/en.json';
import ja from '../../i18n/ja.json';
import zh from '../../i18n/zh.json';
import { brushCondition, recordDataset } from '../grid/brush.ts';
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

describe('names of fields and values (Step 21 U1, P11)', () => {
  // the pages pass the dictionary's names; here a small stand-in
  const NAMES: Record<string, Record<string, string>> = {
    'ADSL.SEX': { F: '女', M: '男' },
    'ADSL.ECOGBL': { '0': 'ECOG 0', '1': 'ECOG 1', '2': 'ECOG 2' },
    'DERIVED.BOR': { CR: '完全缓解', PR: '部分缓解', SD: '疾病稳定' },
  };
  const FIELD: Record<string, string> = {
    'ADSL.SEX': '性别',
    'ADSL.ECOGBL': 'ECOG 体能状态',
    'DERIVED.BOR': '最佳总体疗效',
  };
  const name = (f: string, v: unknown) => NAMES[f]?.[String(v)] ?? null;
  const zh = (node: unknown) => describeCondition(node, T.zh, (f) => FIELD[f] ?? null, order, name);
  it('a field by its name, the variable in brackets; values by name', () => {
    expect(zh(SEX)).toBe('性别 (SEX)：女');
    expect(zh({ field: 'ADSL.SEX', op: 'notIn', value: ['F'] })).toBe('性别 (SEX)：不是 女');
  });
  it('a span of adjacent ordinal values: the names at both ends (P12)', () => {
    expect(zh(ECOG)).toBe('ECOG 体能状态 (ECOGBL)：ECOG 0–ECOG 1');
    expect(zh({ field: 'ADSL.ECOGBL', op: 'in', value: [0, 1, 2] })).toBe(
      'ECOG 体能状态 (ECOGBL)：ECOG 0–ECOG 2',
    );
  });
  it('a range of an ordinal by name; a value without a name as stored', () => {
    expect(zh({ field: 'DERIVED.BOR', op: 'between', value: { min: 'CR', max: 'SD' } })).toBe(
      '最佳总体疗效 (BOR)：完全缓解 至 疾病稳定（含两端）',
    );
    expect(zh({ field: 'DERIVED.BOR', op: 'in', value: ['NE'] })).toBe('最佳总体疗效 (BOR)：NE');
  });
});

describe('a condition in words, in three languages', () => {
  it('leaves: label (name): values; one bin as a ≤ … < b', () => {
    expect(say(ECOG)).toEqual({
      en: 'ECOG at Baseline (ECOGBL): 0, 1',
      ja: 'ECOG at Baseline (ECOGBL)：0、1',
      zh: 'ECOG at Baseline (ECOGBL)：0、1',
    });
    expect(say({ and: [ECOG] }).en).toBe('ECOG at Baseline (ECOGBL): 0, 1');
    expect(say(BIN)).toEqual({
      en: 'Age (AGE): 60 ≤ … < 70',
      ja: 'Age (AGE)：60 ≤ … < 70',
      zh: 'Age (AGE)：60 ≤ … < 70',
    });
  });
  it('every operator', () => {
    const f = 'ADSL.AGE';
    expect(say({ field: f, op: 'between', value: { min: 3, max: 5 } })).toEqual({
      en: 'Age (AGE): 3 to 5 (inclusive)',
      ja: 'Age (AGE)：3 〜 5（両端を含む）',
      zh: 'Age (AGE)：3 至 5（含两端）',
    });
    // negative numbers with the minus sign (U+2212)
    expect(say({ field: f, op: 'between', value: { min: -40, max: -20 } }).en).toBe(
      'Age (AGE): \u221240 to \u221220 (inclusive)',
    );
    expect(say({ field: f, op: 'lt', value: -30 }).en).toBe('Age (AGE): < \u221230');
    // dates: words between the two days, never a dash next to their hyphens
    expect(
      say({ field: 'ADSL.RANDDT', op: 'between', value: { min: '2024-01-01', max: '2024-06-30' } }),
    ).toEqual({
      en: 'RANDDT: 2024-01-01 to 2024-06-30 (inclusive)',
      ja: 'RANDDT：2024-01-01 〜 2024-06-30（両端を含む）',
      zh: 'RANDDT：2024-01-01 至 2024-06-30（含两端）',
    });
    expect(say({ field: f, op: 'between', value: { min: 3 } }).en).toBe('Age (AGE): ≥ 3');
    expect(say({ field: f, op: 'between', value: { max: 5 } }).en).toBe('Age (AGE): ≤ 5');
    expect(say({ field: f, op: 'lt', value: 5 }).en).toBe('Age (AGE): < 5');
    expect(say({ field: f, op: 'gt', value: 5 }).en).toBe('Age (AGE): > 5');
    expect(say({ field: f, op: 'isMissing' })).toEqual({
      en: 'Age (AGE): missing',
      ja: 'Age (AGE)：欠測',
      zh: 'Age (AGE)：缺失',
    });
    expect(say({ field: f, op: 'notMissing' })).toEqual({
      en: 'Age (AGE): not missing',
      ja: 'Age (AGE)：欠測でない',
      zh: 'Age (AGE)：非缺失',
    });
    expect(say({ field: 'ADSL.SEX', op: 'notIn', value: ['F', 'M'] })).toEqual({
      en: 'Sex (SEX): none of: F, M',
      ja: 'Sex (SEX)：F、M 以外',
      zh: 'Sex (SEX)：不是 F、M',
    });
    // a flag in the Explore page's words (Step 21 Part B fix round)
    expect(say({ field: 'ADSL.DTHFL', op: 'is', value: 'Y' })).toEqual({
      en: 'DTHFL: Yes (Y)',
      ja: 'DTHFL：はい（Y）',
      zh: 'DTHFL：是（Y）',
    });
    expect(say({ field: 'ADSL.DTHFL', op: 'is', value: 'N' }).en).toBe('DTHFL: No (N)');
  });
  it('values and missing on one field read as one', () => {
    expect(say({ or: [{ and: [ECOG] }, { field: 'ADSL.ECOGBL', op: 'isMissing' }] })).toEqual({
      en: 'ECOG at Baseline (ECOGBL): 0, 1 or missing',
      ja: 'ECOG at Baseline (ECOGBL)：0、1 または 欠測',
      zh: 'ECOG at Baseline (ECOGBL)：0、1 或 缺失',
    });
    expect(say({ or: [BIN, { field: 'ADSL.AGE', op: 'isMissing' }] }).en).toBe(
      'Age (AGE): 60 ≤ … < 70 or missing',
    );
  });
  it('and, or, not, with brackets around a list inside a list', () => {
    expect(say({ and: [SEX, { or: [ECOG, BIN] }] })).toEqual({
      en: 'Sex (SEX): F and (ECOG at Baseline (ECOGBL): 0, 1 or Age (AGE): 60 ≤ … < 70)',
      ja: 'Sex (SEX)：F かつ（ECOG at Baseline (ECOGBL)：0、1 または Age (AGE)：60 ≤ … < 70）',
      zh: 'Sex (SEX)：F 且（ECOG at Baseline (ECOGBL)：0、1 或 Age (AGE)：60 ≤ … < 70）',
    });
    // no half-width space between a connective and a full-width bracket, on either side
    expect(say({ or: [{ or: [ECOG, BIN] }, SEX] })).toEqual({
      en: '(ECOG at Baseline (ECOGBL): 0, 1 or Age (AGE): 60 ≤ … < 70) or Sex (SEX): F',
      ja: '（ECOG at Baseline (ECOGBL)：0、1 または Age (AGE)：60 ≤ … < 70）または Sex (SEX)：F',
      zh: '（ECOG at Baseline (ECOGBL)：0、1 或 Age (AGE)：60 ≤ … < 70）或 Sex (SEX)：F',
    });
    const grades = { field: 'ADAE.ATOXGRN', op: 'in', value: [1, 2] };
    const twoLists = { or: [{ and: [grades, SEX] }, { and: [SEX, ECOG] }] };
    expect(say(twoLists).ja).toBe(
      '（Analysis Toxicity Grade (ATOXGRN)：1、2 かつ Sex (SEX)：F）または（Sex (SEX)：F かつ ECOG at Baseline (ECOGBL)：0、1）',
    );
    expect(say(twoLists).zh).toBe(
      '（Analysis Toxicity Grade (ATOXGRN)：1、2 且 Sex (SEX)：F）或（Sex (SEX)：F 且 ECOG at Baseline (ECOGBL)：0、1）',
    );
    expect(say(twoLists).en).toBe(
      '(Analysis Toxicity Grade (ATOXGRN): 1, 2 and Sex (SEX): F) or (Sex (SEX): F and ECOG at Baseline (ECOGBL): 0, 1)',
    );
    expect(say({ not: SEX })).toEqual({
      en: 'not (Sex (SEX): F)',
      ja: '「Sex (SEX)：F」ではない',
      zh: '非（Sex (SEX)：F）',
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
      en: 'ADAE ≥ 1 record: Analysis Toxicity Grade (ATOXGRN): 3 to 5 (inclusive)',
      ja: 'ADAE ≥ 1 件：Analysis Toxicity Grade (ATOXGRN)：3 〜 5（両端を含む）',
      zh: 'ADAE ≥ 1 条：Analysis Toxicity Grade (ATOXGRN)：3 至 5（含两端）',
    });
    expect(say({ ...grade, atLeast: 2 }).en).toBe(
      'ADAE ≥ 2 records: Analysis Toxicity Grade (ATOXGRN): 3 to 5 (inclusive)',
    );
    expect(say({ exists: 'ADTR', where: { and: [] } }).zh).toBe('ADTR ≥ 1 条');
  });
});

describe('a list whose values hold the list separator is joined with semicolons', () => {
  // every registered field of the published data with such a value
  // (scripts/tests/grid-describe-separators.test.ts enumerates them from the data)
  const PRIMSITE = ['COLON, ASCENDING', 'COLON, HEPATIC FLEXURE', 'COLON, TRANSVERSE', 'RECTUM'];
  it('PRIMSITE: four values, not seven', () => {
    const c = { field: 'ADSL.PRIMSITE', op: 'in', value: PRIMSITE };
    expect(say(c)).toEqual({
      en: 'PRIMSITE: COLON, ASCENDING; COLON, HEPATIC FLEXURE; COLON, TRANSVERSE; RECTUM',
      // no value holds 、: the Chinese and Japanese lists are as before
      ja: 'PRIMSITE：COLON, ASCENDING、COLON, HEPATIC FLEXURE、COLON, TRANSVERSE、RECTUM',
      zh: 'PRIMSITE：COLON, ASCENDING、COLON, HEPATIC FLEXURE、COLON, TRANSVERSE、RECTUM',
    });
    expect(say({ ...c, op: 'notIn' }).en).toBe(
      'PRIMSITE: none of: COLON, ASCENDING; COLON, HEPATIC FLEXURE; COLON, TRANSVERSE; RECTUM',
    );
    // one value with a comma is enough; one value alone has no separator to choose
    expect(say({ ...c, value: ['RECTUM', 'COLON, SIGMOID'] }).en).toBe(
      'PRIMSITE: RECTUM; COLON, SIGMOID',
    );
    expect(say({ ...c, value: ['COLON, SIGMOID'] }).en).toBe('PRIMSITE: COLON, SIGMOID');
    expect(say({ ...c, value: ['RECTUM', 'CAECUM'] }).en).toBe('PRIMSITE: RECTUM, CAECUM');
  });
  it('ARMNRS, SCRFREAS, ADAE.AEDECOD', () => {
    expect(
      say({ field: 'ADSL.ARMNRS', op: 'in', value: ['ASSIGNED, NOT TREATED', 'SCREEN FAILURE'] })
        .en,
    ).toBe('ARMNRS: ASSIGNED, NOT TREATED; SCREEN FAILURE');
    expect(
      say({
        field: 'ADSL.SCRFREAS',
        op: 'in',
        value: ['Known RAS, BRAF V600E and MMR / MSI status from tumour testing', 'Other'],
      }).en,
    ).toBe('SCRFREAS: Known RAS, BRAF V600E and MMR / MSI status from tumour testing; Other');
    expect(say({ field: 'ADAE.AEDECOD', op: 'in', value: ['Dry, itchy skin', 'Nausea'] }).en).toBe(
      'AEDECOD: Dry, itchy skin; Nausea',
    );
  });
  it('Chinese and Japanese: a value with 、 (spaces ignored) switches to ；', () => {
    const c = { field: 'ADSL.SEX', op: 'in', value: ['A 、 B', 'C'] };
    expect(say(c)).toEqual({
      en: 'Sex (SEX): A 、 B, C',
      ja: 'Sex (SEX)：A 、 B；C',
      zh: 'Sex (SEX)：A 、 B；C',
    });
    expect(say({ ...c, value: ['A, B', 'C'] }).zh).toBe('Sex (SEX)：A, B、C');
    // the separator without its space counts too
    expect(say({ ...c, value: ['A,B', 'C'] }).en).toBe('Sex (SEX): A,B; C');
  });
});

describe('a value that holds a semicolon: every value quoted, then semicolons', () => {
  const V1 =
    'Histologically confirmed metastatic adenocarcinoma of the colon or rectum, not amenable to curative resection';
  const V2 =
    'No prior systemic therapy for metastatic disease; adjuvant therapy completed more than 6 months before recurrence';
  const V3 = 'Known RAS, BRAF V600E and MMR / MSI status from tumour testing';
  const c = (v: string) => ({ field: 'ADSL.SCRFREAS', op: 'in', value: [v, 'Other'] });
  it('SCRFREAS, a comma only: semicolons (English), as before (Chinese, Japanese)', () => {
    expect(say(c(V1))).toEqual({
      en: `SCRFREAS: ${V1}; Other`,
      ja: `SCRFREAS：${V1}、Other`,
      zh: `SCRFREAS：${V1}、Other`,
    });
    expect(say(c(V3)).en).toBe(`SCRFREAS: ${V3}; Other`);
  });
  it('SCRFREAS, a semicolon: quoted in every language', () => {
    expect(say(c(V2))).toEqual({
      en: `SCRFREAS: “${V2}”; “Other”`,
      ja: `SCRFREAS：『${V2}』；『Other』`,
      zh: `SCRFREAS：“${V2}”；“Other”`,
    });
    expect(say({ ...c(V2), op: 'notIn' }).en).toBe(`SCRFREAS: none of: “${V2}”; “Other”`);
    // all three: quoted too
    expect(say({ field: 'ADSL.SCRFREAS', op: 'in', value: [V1, V2, V3] }).en).toBe(
      `SCRFREAS: “${V1}”; “${V2}”; “${V3}”`,
    );
  });
  it('Japanese: inside a negation the quotes are 『』, and no space next to a quote', () => {
    expect(say({ not: c(V2) }).ja).toBe(`「SCRFREAS：『${V2}』；『Other』」ではない`);
    expect(say({ not: c(V2) }).zh).toBe(`非（SCRFREAS：“${V2}”；“Other”）`);
    const both = { or: [SEX, c(V2)] };
    expect(say(both)).toEqual({
      en: `Sex (SEX): F or SCRFREAS: “${V2}”; “Other”`,
      ja: `Sex (SEX)：F または SCRFREAS：『${V2}』；『Other』`,
      zh: `Sex (SEX)：F 或 SCRFREAS：“${V2}”；“Other”`,
    });
    const last = { or: [c(V2), SEX] };
    expect(say(last).ja).toBe(`SCRFREAS：『${V2}』；『Other』または Sex (SEX)：F`);
    // Chinese: no space between a curly quote and 或; before the Latin letter the space stays (D57 ④)
    expect(say(last).zh).toBe(`SCRFREAS：“${V2}”；“Other”或 Sex (SEX)：F`);
    expect(say(last).en).toBe(`SCRFREAS: “${V2}”; “Other” or Sex (SEX): F`);
  });
  it('Japanese: no space between かつ / または and a negation that opens with 「', () => {
    const notM = { not: { field: 'ADSL.SEX', op: 'in', value: ['M'] } };
    expect(say({ and: [ECOG, notM] }).ja).toBe(
      'ECOG at Baseline (ECOGBL)：0、1 かつ「Sex (SEX)：M」ではない',
    );
    expect(say({ or: [ECOG, notM] }).ja).toBe(
      'ECOG at Baseline (ECOGBL)：0、1 または「Sex (SEX)：M」ではない',
    );
    // after the negation the connective keeps its space: ではない is not a quote
    expect(say({ or: [notM, ECOG] }).ja).toBe(
      '「Sex (SEX)：M」ではない または ECOG at Baseline (ECOGBL)：0、1',
    );
  });
  it('Chinese quotes a value with “” (D56 ④), Japanese with 『』; no 「」 in Chinese', () => {
    const q = { field: 'ADSL.SEX', op: 'in', value: ['A;B', 'C'] };
    expect(say(q).zh).toBe('Sex (SEX)：“A;B”；“C”');
    expect(say(q).ja).toBe('Sex (SEX)：『A;B』；『C』');
    for (const node of [q, { not: q }, { and: [ECOG, q] }, { or: [q, SEX] }])
      expect(say(node).zh).not.toMatch(/[「」『』]/);
    // no space between a quote and a Chinese character (D57 ④); a Latin letter or digit, or
    // the colon after the variable, keeps its space
    expect(say({ and: [q, ECOG] }).zh).toBe(
      'Sex (SEX)：“A;B”；“C”且 ECOG at Baseline (ECOGBL)：0、1',
    );
    expect(say({ ...q, op: 'notIn' }).zh).toBe('Sex (SEX)：不是“A;B”；“C”');
    const two = { or: [q, { field: 'ADSL.SEX', op: 'in', value: ['D;E'] }] };
    expect(say(two).zh).toBe('Sex (SEX)：“A;B”；“C”或“D;E”');
    expect(say(two).en).toBe('Sex (SEX): “A;B”; “C” or “D;E”');
    const many = { field: 'ADSL.SEX', op: 'in', value: ['A;B', 'C', 'D', 'E', 'F', 'G'] };
    expect(describeParts(many, T.zh, label).tail).toBe('“A;B”；“C”；“D”及另外 3 个');
    expect(describeParts(many, T.en, label).tail).toBe('“A;B”; “C”; “D” and 3 more');
    for (const node of [q, { not: q }, { and: [ECOG, q] }, { or: [q, SEX] }, two])
      expect(say(node).zh, JSON.stringify(node)).not.toMatch(
        /[\u3000-\u9fff\uff00-\uffef] “|” [\u3000-\u9fff\uff00-\uffef]/,
      );
  });
  it('a full-width semicolon counts in Chinese and Japanese only', () => {
    const w = { field: 'ADSL.SEX', op: 'in', value: ['A；B', 'C'] };
    expect(say(w)).toEqual({
      en: 'Sex (SEX): A；B, C',
      ja: 'Sex (SEX)：『A；B』；『C』',
      zh: 'Sex (SEX)：“A；B”；“C”',
    });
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
      'RANDDT: 2023-01-01 to 2023-02-28 (inclusive)',
    ],
    ['flag', brushCondition(field('ADSL.ITTFL', 'flag'), fl, ['Y']), 'ITTFL: Yes (Y)'],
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
      head: 'ADAE ≥ 1 条：Analysis Toxicity Grade (ATOXGRN)：',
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

describe('a filter of a column joined from ADSL reads as an ADSL condition', () => {
  it('no record prefix, in three languages', () => {
    const b = brushCondition(
      { id: 'ADSL.SEX', kind: 'category', dataset: recordDataset('ADSL.SEX') },
      [
        { key: 'F', count: 1200, subjects: 210 },
        { key: 'M', count: 1300, subjects: 249 },
      ],
      ['F'],
    );
    if (!b.ok) throw new Error('brush');
    expect(say(b.condition)).toEqual({
      en: 'Sex (SEX): F',
      ja: 'Sex (SEX)：F',
      zh: 'Sex (SEX)：F',
    });
    expect(describeParts(b.condition, T.en, label)).toEqual({ head: 'Sex (SEX): ', tail: 'F' });
    // the same column of ADAE itself would carry the prefix
    const own = brushCondition(
      { id: 'ADAE.ATOXGRN', kind: 'ordinal', dataset: recordDataset('ADAE.ATOXGRN') },
      [
        { key: 3, count: 10, subjects: 9 },
        { key: 4, count: 2, subjects: 2 },
      ],
      [3],
    );
    if (!own.ok) throw new Error('brush');
    expect(say(own.condition).en).toBe('ADAE ≥ 1 record: Analysis Toxicity Grade (ATOXGRN): 3');
    expect(say(own.condition).zh).toBe('ADAE ≥ 1 条：Analysis Toxicity Grade (ATOXGRN)：3');
  });
});

describe('a tag shortens a list of more than 5 values; the full text keeps every value', () => {
  const six = {
    field: 'ADSL.COUNTRY',
    op: 'in',
    value: ['USA', 'CAN', 'DEU', 'FRA', 'ESP', 'ITA'],
  };
  const five = { ...six, value: six.value.slice(0, 5) };
  it('six values: the first 3 and "3 more", in three languages', () => {
    expect(describeParts(six, T.en, label).tail).toBe('USA, CAN, DEU and 3 more');
    expect(describeParts(six, T.ja, label).tail).toBe('USA、CAN、DEU ほか 3 件');
    expect(describeParts(six, T.zh, label).tail).toBe('USA、CAN、DEU 及另外 3 个');
    expect(describeParts({ ...six, op: 'notIn' }, T.en, label).tail).toBe(
      'none of: USA, CAN, DEU and 3 more',
    );
    expect(say(six).en).toBe('COUNTRY: USA, CAN, DEU, FRA, ESP, ITA');
  });
  it('five values and a span are written whole', () => {
    expect(describeParts(five, T.en, label).tail).toBe('USA, CAN, DEU, FRA, ESP');
    const grades = { field: 'ADSL.ECOGBL', op: 'in', value: [0, 1, 2, 3, 4] };
    expect(describeParts(grades, T.en, label, order).tail).toBe('0–4');
    const six2 = { field: 'ADAE.ATOXGRN', op: 'in', value: [1, 2, 3, 4, 5, 1] };
    expect(describeParts(six2, T.en, label, order).tail).toBe('1, 2, 3 and 3 more');
  });
  it('inside and / or and exists', () => {
    expect(
      describeParts({ or: [six, { field: 'ADSL.SEX', op: 'in', value: ['F'] }] }, T.en, label).tail,
    ).toBe('COUNTRY: USA, CAN, DEU and 3 more or Sex (SEX): F');
  });
});

describe('without the variable names (D58 ⑧: "Labels" mode and the pages outside the data page)', () => {
  const ex = {
    and: [
      SEX,
      { exists: 'ADAE', where: { and: [{ field: 'ADAE.ATOXGRN', op: 'in', value: [3] }] } },
    ],
  };
  it('a labelled field is its label alone; a field without a label keeps its name', () => {
    expect(describeCondition(SEX, T.en, label, order, undefined, false)).toBe('Sex: F');
    expect(describeCondition(SEX, T.zh, label, order, undefined, false)).toBe('Sex：F');
    expect(describeCondition(ECOG, T.ja, label, order, undefined, false)).toBe(
      'ECOG at Baseline：0–1',
    );
    const country = { field: 'ADSL.COUNTRY', op: 'in', value: ['USA'] };
    expect(describeCondition(country, T.en, label, order, undefined, false)).toBe('COUNTRY: USA');
    expect(describeCondition(ex, T.en, label, order, undefined, false)).toBe(
      'Sex: F and ADAE ≥ 1 record: Analysis Toxicity Grade: 3',
    );
  });
  it('the parts too; codes stay by default', () => {
    expect(describeParts(SEX, T.en, label, order, undefined, false)).toEqual({
      head: 'Sex: ',
      tail: 'F',
    });
    expect(describeParts(SEX, T.en, label).head).toBe('Sex (SEX): ');
    expect(describeCondition(SEX, T.en, label)).toBe('Sex (SEX): F');
  });
});
