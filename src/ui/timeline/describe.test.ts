import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../i18n/en.json';
import ja from '../../i18n/ja.json';
import zh from '../../i18n/zh.json';
import { fieldNames } from '../components/useFieldNames';
import { PUBLISHED_SEED, runPipeline } from '../../pipeline/index.ts';
import { itemWords, laneLabel, visitName, type Named, type Translate } from './describe';
import type { Lane } from './model';

/** A lane's screen-reader label in each language (Step 22): the language's punctuation and the
 * stored values (arm, line class, visit, cause of death) by their names in the dictionary. */
const MESSAGES = { en, ja: ja as typeof en, zh: zh as typeof en };
const tr = (l: keyof typeof MESSAGES): Translate => {
  const t = createTranslator({ locale: l, messages: MESSAGES[l], namespace: 'timeline' });
  return (k, v) => (t as (a: string, b?: unknown) => string)(k, v);
};
const named =
  (l: keyof typeof MESSAGES): Named =>
  (f, v) =>
    fieldNames(MESSAGES[l] as never).value(f, v) ?? v;

const LANE: Lane = {
  usubjid: 'ORVANTA-301-101-0001',
  arm: 'KVR-3318 + Chemotherapy + Biologic',
  randdt: 0,
  endDay: 300,
  lastDay: 300,
  treatmentDays: 170,
  bars: [
    {
      kind: 'trt',
      start: 2,
      end: 170,
      startDay: 3,
      endDay: 170,
      startIso: '2023-11-04',
      endIso: '2024-04-19',
      open: false,
      value: 'KVR-3318 + Chemotherapy + Biologic',
    },
    {
      kind: 'line2',
      start: 214,
      end: 280,
      startDay: 214,
      endDay: 280,
      startIso: '2024-06-04',
      endIso: '2024-08-09',
      open: false,
      value: 'CLINICAL TRIAL',
    },
  ],
  marks: [
    {
      kind: 'pd',
      date: 172,
      day: 172,
      iso: '2024-04-21',
      value: 'WEEK 24 TUMOR ASSESSMENT',
    },
    { kind: 'death', date: 300, day: 300, iso: '2024-08-30', value: 'OTHER' },
  ],
};

describe('a lane read out', () => {
  it('Chinese: full-width punctuation, every value by its name', () => {
    expect(laneLabel(LANE, tr('zh'), named('zh'))).toBe(
      'ORVANTA-301-101-0001，KVR-3318 组。研究治疗：2023-11-04 至 2024-04-19（第 3 至 170 天）；二线治疗：2024-06-04 至 2024-08-09（第 214 至 280 天），' +
        `${zh.values.ADSL_SUBL2C['CLINICAL TRIAL']}；首次进展：2024-04-21（第 172 天），访视：${zh.values.ADRS_AVISIT['WEEK 24 TUMOR ASSESSMENT']}；死亡：2024-08-30（第 300 天），死因：${zh.values.ADSL_DTHCAUS.OTHER}`,
    );
  });
  it('Japanese and Chinese: no stored English value and no half-width : ; ( )', () => {
    for (const l of ['ja', 'zh'] as const) {
      const s = laneLabel(LANE, tr(l), named(l));
      expect(s, l).not.toMatch(/Chemotherapy|CLINICAL|WEEK|OTHER/);
      expect(s.replace(LANE.usubjid, ''), l).not.toMatch(/[:;()]/);
    }
  });
  it('English keeps its punctuation; the values by their English names', () => {
    expect(laneLabel(LANE, tr('en'), named('en'))).toBe(
      'ORVANTA-301-101-0001, KVR-3318. Study treatment: 2023-11-04 to 2024-04-19 (days 3 to 170); ' +
        `Line 2 therapy: 2024-06-04 to 2024-08-09 (days 214 to 280), ${en.values.ADSL_SUBL2C['CLINICAL TRIAL']}; ` +
        `First progression: 2024-04-21 (day 172), at ${en.values.ADRS_AVISIT['WEEK 24 TUMOR ASSESSMENT']}; Death: 2024-08-30 (day 300), cause: ${en.values.ADSL_DTHCAUS.OTHER}`,
    );
  });
});

describe('a visit and a response at that visit: one name (Step 22 fix round 1)', () => {
  const tick = (visit: string) =>
    ({ kind: 'visit', date: 56, day: 57, iso: '2024-01-01', visit, visitnum: 8 }) as const;
  const resp = {
    kind: 'response',
    date: 56,
    day: 57,
    iso: '2024-01-01',
    value: 'PR',
    visit: 'WEEK 8 TUMOR ASSESSMENT',
  } as const;
  it('the visit row says the dictionary name the response row says, in every language', () => {
    for (const l of ['en', 'ja', 'zh'] as const) {
      const v = itemWords(tick('WEEK 8 TUMOR ASSESSMENT'), tr(l), named(l)).details;
      expect(v, l).toEqual([MESSAGES[l].values.ADRS_AVISIT['WEEK 8 TUMOR ASSESSMENT']]);
      const r = itemWords(resp, tr(l), named(l)).details.join('');
      expect(r, l).toContain(v[0]);
    }
  });
  it('the other visits by their names too; a visit without a name stays as stored', () => {
    expect(itemWords(tick('SCREENING'), tr('zh'), named('zh')).details).toEqual(['筛选期']);
    expect(itemWords(tick('CYCLE 3 DAY 1'), tr('ja'), named('ja')).details).toEqual([
      '第 3 サイクル 1\u00a0日目',
    ]);
    expect(itemWords(tick('UNPLANNED 1'), tr('zh'), named('zh')).details).toEqual(['UNPLANNED 1']);
  });
  it('a number stays with its word on a narrow line (fix round 3)', () => {
    expect(visitName(named('en'), 'SURVIVAL FOLLOW-UP 1')).toBe('Survival follow-up\u00a01');
    expect(visitName(named('ja'), 'SURVIVAL FOLLOW-UP 1')).toBe('生存追跡調査 1\u00a0回目');
    expect(visitName(named('ja'), 'CYCLE 12 DAY 1')).toBe('第 12 サイクル 1\u00a0日目');
  });
  it('every visit of the data has a name in the three languages (Step 22 fix round 1b)', () => {
    const { sdtm } = runPipeline(PUBLISHED_SEED);
    const visits = new Set(sdtm.domains['SV']!.map((r) => String(r['VISIT'])));
    expect(visits.size).toBeGreaterThan(70);
    for (const l of ['en', 'ja', 'zh'] as const)
      for (const v of visits) {
        const name = visitName(named(l), v);
        expect(name, `${l} ${v}`).not.toBe(v);
        if (l !== 'en') expect(name, `${l} ${v}`).not.toMatch(/[A-Za-z]/);
      }
  });
});
