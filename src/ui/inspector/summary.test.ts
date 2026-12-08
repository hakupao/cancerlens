import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../i18n/en.json';
import ja from '../../i18n/ja.json';
import zh from '../../i18n/zh.json';
import { resultSummary, type Translate } from './summary.ts';

const tr = (locale: string, messages: typeof en): Translate => {
  const t = createTranslator({ locale, messages, namespace: 'inspector.summary' });
  return (key, values) => (t as (k: string, v?: unknown) => string)(key, values);
};
const pops = (messages: typeof en) => (p: string) =>
  (messages.chart.populations as Record<string, string>)[p]!;
const fmt = (n: number) => n.toLocaleString('en-US');
const say = (r: unknown) => resultSummary(r as never, tr('en', en), pops(en), fmt);
const sayZh = (r: unknown) =>
  resultSummary(r as never, tr('zh', zh as typeof en), pops(zh as typeof en), fmt);

const ITT = { population: 'ITT', count: 467, base: 467 };
const arm = (events: number) => ({ events });

describe('the first line of the Result tab (D58 ④)', () => {
  it('km: the population by name, N, the events of the curves, ADTTE', () => {
    const km = { ok: true, type: 'km', group: ITT, param: 'PFS', reverse: false };
    expect(say({ ...km, curves: [arm(131), arm(158)] })).toBe(
      'Randomized patients (intention-to-treat, ITT): 467 subjects · 289 events (131 | 158) · dataset ADTTE (PFS)',
    );
    expect(sayZh({ ...km, curves: [arm(131), arm(158)] })).toBe(
      '随机化患者（意向性治疗人群，ITT）：467 例 · 事件 289（131 | 158） · 数据集 ADTTE（PFS）',
    );
    expect(say({ ...km, curves: [arm(289)] })).toContain('· 289 events ·');
    expect(say({ ...km, reverse: true, curves: [arm(178), arm(111)] })).toBe(
      'Randomized patients (intention-to-treat, ITT): 467 subjects · median follow-up: censoring counted as the event · dataset ADTTE (PFS)',
    );
  });
  it('a group that is part of its population: N of the population', () => {
    const r = {
      ok: true,
      type: 'response',
      group: { population: 'SAF', count: 105, base: 460 },
      param: 'CBOR',
    };
    expect(say(r)).toBe('Safety population: 105 of 460 subjects · dataset ADRS (CBOR)');
  });
  it('tte: stratified or not; forest: the All patients row', () => {
    const tte = { ok: true, type: 'tte', group: ITT, param: 'OS', arms: [arm(90), arm(110)] };
    expect(say({ ...tte, stratified: true })).toContain(
      '· 200 events (90 | 110) · stratified · dataset ADTTE (OS)',
    );
    expect(say({ ...tte, stratified: false })).toContain('· unstratified ·');
    const forest = { ok: true, type: 'forest', group: ITT, param: 'PFS' };
    expect(say({ ...forest, overall: { arms: [arm(131), arm(158)] } })).toContain(
      '· 289 events (131 | 158) · dataset ADTTE (PFS)',
    );
    expect(say({ ...forest, overall: null })).toBe(
      'Randomized patients (intention-to-treat, ITT): 467 subjects · dataset ADTTE (PFS)',
    );
  });
  it('table1 and flow: ADSL; aggregate: the total and its source', () => {
    expect(say({ ok: true, type: 'table1', group: ITT })).toContain('· dataset ADSL');
    expect(say({ ok: true, type: 'flow', group: ITT })).toContain('· dataset ADSL');
    const agg = { ok: true, type: 'aggregate', group: ITT, source: 'ADAE' };
    expect(
      say({ ...agg, metric: { count: 'records' }, total: { subjects: 400, value: 3120 } }),
    ).toContain('· total 3,120 records · dataset ADAE');
    expect(
      say({ ...agg, metric: { count: 'subjects' }, total: { subjects: 400, value: 400 } }),
    ).toContain('· total 400 subjects · dataset ADAE');
    expect(
      say({ ...agg, metric: { summary: 'ADSL.AGE' }, total: { subjects: 467, value: {} } }),
    ).toBe('Randomized patients (intention-to-treat, ITT): 467 subjects · dataset ADAE');
  });
});

describe('one subject, one event, one record: singular in English; Chinese and Japanese unchanged', () => {
  const ONE = { population: 'ITT', count: 1, base: 1 };
  const sayJa = (r: unknown) =>
    resultSummary(r as never, tr('ja', ja as typeof en), pops(ja as typeof en), fmt);
  const km = { ok: true, type: 'km', group: ONE, param: 'PFS', reverse: false };
  it('km with one subject and one event', () => {
    expect(say({ ...km, curves: [arm(1)] })).toBe(
      'Randomized patients (intention-to-treat, ITT): 1 subject · 1 event · dataset ADTTE (PFS)',
    );
    expect(say({ ...km, curves: [arm(1), arm(0)] })).toContain('· 1 event (1 | 0) ·');
    expect(say({ ...km, curves: [arm(0)] })).toContain('· 0 events ·');
    expect(sayZh({ ...km, curves: [arm(1)] })).toBe(
      '随机化患者（意向性治疗人群，ITT）：1 例 · 事件 1 · 数据集 ADTTE（PFS）',
    );
    expect(sayJa({ ...km, curves: [arm(1)] })).toContain('：1 例 · イベント 1 · ');
  });
  it('one of a population; one record, one subject in total', () => {
    const part = { population: 'SAF', count: 1, base: 460 };
    expect(say({ ok: true, type: 'table1', group: part })).toContain(': 1 of 460 subjects ·');
    const agg = { ok: true, type: 'aggregate', group: ITT, source: 'ADAE' };
    expect(
      say({ ...agg, metric: { count: 'records' }, total: { subjects: 1, value: 1 } }),
    ).toContain('· total 1 record · dataset ADAE');
    expect(
      say({ ...agg, metric: { count: 'subjects' }, total: { subjects: 1, value: 1 } }),
    ).toContain('· total 1 subject · dataset ADAE');
    expect(
      sayZh({ ...agg, metric: { count: 'records' }, total: { subjects: 1, value: 1 } }),
    ).toContain('合计 1 条记录');
  });
});
