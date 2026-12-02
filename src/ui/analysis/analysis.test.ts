import { describe, expect, it } from 'vitest';
import { evaluate, prepare, run, type ForestResult, type KmResult } from '../../engine/index.ts';
import { PUBLISHED_SEED, runPipeline } from '../../pipeline/index.ts';
import { forestBody, kmBody } from '../pages/requests.ts';
import { DEFAULT_STATE, readState, readSub, writeState, type AnalysisState } from './address.ts';
import { readAt, step, stopsOf } from './crosshairReading.ts';
import { subgroupGroup } from './subgroup.ts';

const q = (s: string) => readState(new URLSearchParams(s));

describe('address', () => {
  it('no parameter is the default; defaults are left out when written', () => {
    expect(q('')).toEqual(DEFAULT_STATE);
    expect(writeState(DEFAULT_STATE)).toBe('');
  });
  it('round trip', () => {
    const states: AnalysisState[] = [
      { ...DEFAULT_STATE, ep: 'OS', km: 'ADSL.SEX', tests: true },
      {
        ...DEFAULT_STATE,
        ep: 'DOR',
        km: 'ADSL.TRT01P',
        sub: { field: 'ADSL.ECOGBL', key: 1 },
        tests: false,
        cbor: true,
        subj: 'ORVANTA-301-101-0001',
        aeRel: true,
      },
      {
        ...DEFAULT_STATE,
        ep: 'PFS',
        km: 'ADSL.TRT01P',
        sub: { field: 'ADSL.LIVMETFL', key: 'N' },
        tests: false,
        cbor: false,
        subj: null,
        aeG3: true,
        aeAll: true,
      },
      { ...DEFAULT_STATE, km: 'DERIVED.BOR', cbor: true },
      { ...DEFAULT_STATE, aeRel: true, aeG3: true, aeAll: true },
    ];
    for (const s of states) expect(q(writeState(s))).toEqual(s);
  });
  it('each bad value falls back on its own', () => {
    expect(q('ep=pfs&km=ADSL.AGE&t1=true')).toEqual(DEFAULT_STATE);
    expect(q('ep=OS&km=ADSL.USUBJID')).toEqual({ ...DEFAULT_STATE, ep: 'OS' });
    expect(q('km=ADAE.AEDECOD&t1=1')).toEqual({ ...DEFAULT_STATE, tests: true });
    // the confirmed-response switch: only `1`
    for (const v of ['0', 'true', 'CBOR', '', '11'])
      expect(q(`cbor=${v}`), v).toEqual(DEFAULT_STATE);
    expect(q('cbor=1&t1=x')).toEqual({ ...DEFAULT_STATE, cbor: true, subj: null });
    expect(writeState({ ...DEFAULT_STATE, cbor: true, subj: null })).toBe('cbor=1');
    // the safety section's switches: only `1`, each on its own
    for (const k of ['aerel', 'aeg3', 'aeall'])
      for (const v of ['0', 'true', 'Y', '', '11', 'yes'])
        expect(q(`${k}=${v}`), `${k}=${v}`).toEqual(DEFAULT_STATE);
    expect(q('aerel=1&aeg3=x&aeall=1')).toEqual({ ...DEFAULT_STATE, aeRel: true, aeAll: true });
    expect(writeState({ ...DEFAULT_STATE, aeRel: true, aeG3: true, aeAll: true })).toBe(
      'aerel=1&aeg3=1&aeall=1',
    );
  });
  it('a subgroup: a listed level of a forest field, the value with its own type; missing', () => {
    expect(readSub('ADSL.ECOGBL:1')).toEqual({ field: 'ADSL.ECOGBL', key: 1 });
    expect(readSub('ADSL.ECOGBL:x')).toBeNull();
    expect(readSub('ADSL.ECOGBL:1.0')).toEqual({ field: 'ADSL.ECOGBL', key: 1 });
    expect(readSub('ADSL.SEX:F')).toEqual({ field: 'ADSL.SEX', key: 'F' });
    expect(readSub('ADSL.SEX:Q')).toBeNull();
    expect(readSub('ADSL.SEX:')).toEqual({ field: 'ADSL.SEX', key: null });
    expect(readSub('ADSL.RACE:WHITE')).toBeNull(); // not a forest subgroup
    expect(readSub('ADSL.LIVMETFL:Y')).toEqual({ field: 'ADSL.LIVMETFL', key: 'Y' });
    expect(readSub('ADSL.METORGGR:>=2')).toEqual({ field: 'ADSL.METORGGR', key: '>=2' });
    expect(readSub('nocolon')).toBeNull();
  });
  it('sub wins over km', () => {
    expect(q('km=ADSL.SEX&sub=ADSL.SEX:M').km).toBe('ADSL.TRT01P');
    expect(
      writeState({
        ...DEFAULT_STATE,
        ep: 'PFS',
        km: 'ADSL.SEX',
        sub: { field: 'ADSL.SEX', key: 'M' },
        tests: false,
        cbor: false,
        subj: null,
      }),
    ).toBe('sub=ADSL.SEX%3AM');
  });
});

describe('crosshair reading (the three quantities)', () => {
  // rows: t, nRisk, nEvent, nCensor, surv, lower, upper
  const rows = [
    { t: 5, nRisk: 10, nEvent: 1, nCensor: 0, surv: 0.9, se: 0, lower: 0.5, upper: 0.98 },
    { t: 8, nRisk: 9, nEvent: 0, nCensor: 2, surv: 0.9, se: 0, lower: 0.5, upper: 0.98 },
    { t: 12, nRisk: 7, nEvent: 2, nCensor: 1, surv: 0.9 * (5 / 7), se: 0, lower: 0.3, upper: 0.9 },
  ];
  const c = { rows };
  it('before the first event: S = 1, no interval, everyone at risk, no events', () => {
    expect(readAt(c, 0)).toEqual({ surv: 1, lower: null, upper: null, atRisk: 10, events: 0 });
    expect(readAt(c, 4)).toEqual({ surv: 1, lower: null, upper: null, atRisk: 10, events: 0 });
  });
  it('exactly at an event time: that row (right-continuous), at risk = its nRisk', () => {
    expect(readAt(c, 5)).toEqual({ surv: 0.9, lower: 0.5, upper: 0.98, atRisk: 10, events: 1 });
    expect(readAt(c, 12)).toMatchObject({ surv: 0.9 * (5 / 7), atRisk: 7, events: 3 });
  });
  it('a censoring-only time and between rows: the last row at or before, no interpolation', () => {
    expect(readAt(c, 8)).toEqual({ surv: 0.9, lower: 0.5, upper: 0.98, atRisk: 9, events: 1 });
    expect(readAt(c, 10)).toEqual({ surv: 0.9, lower: 0.5, upper: 0.98, atRisk: 7, events: 1 });
  });
  it('after the last row: nobody at risk', () => {
    expect(readAt(c, 13)).toMatchObject({ atRisk: 0, events: 3 });
  });
  it('stops and steps', () => {
    const stops = stopsOf([c, { rows: [{ ...rows[0]!, t: 6 }] }]);
    expect(stops).toEqual([5, 6, 8, 12]);
    expect(step(stops, null, 1)).toBe(5);
    expect(step(stops, null, -1)).toBe(12);
    expect(step(stops, 5, 1)).toBe(6);
    expect(step(stops, 7, -1)).toBe(6);
    expect(step(stops, 12, 1)).toBe(12);
    expect(step(stops, 5, -1)).toBe(5);
    expect(step([], 3, 1)).toBeNull();
  });
});

describe('subgroup on the published seed: KM per arm = the forest row', () => {
  const P = prepare(runPipeline(PUBLISHED_SEED).adam);
  const ITT = { v: 1, population: 'ITT', where: { and: [] } } as const;
  it('every row of PFS, OS and DoR', () => {
    let n = 0;
    for (const ep of ['PFS', 'OS', 'DOR'] as const) {
      const f = run(P, { ...forestBody(ep), group: ITT }) as ForestResult;
      for (const row of f.rows) {
        const g = subgroupGroup(ITT as never, {
          field: row.field!,
          key: row.missing ? null : row.key,
        });
        if (!g.ok) throw new Error(g.code);
        const e = evaluate(P, g.group);
        expect(e.ok).toBe(true);
        const km = run(P, { ...kmBody(ep), group: g.group }) as KmResult;
        for (const a of row.arms) {
          const c = km.curves.find((x) => x.key === a.key)!;
          expect([c.n, c.events], `${ep} ${row.field} ${row.key}`).toEqual([a.n, a.events]);
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(150);
  });
  it('the missing level of a subgroup is isMissing (hand-made data)', () => {
    const Q = prepare({
      datasets: {
        ADSL: ['F', 'M', null, null].map((sex, i) => ({
          USUBJID: `S${i}`,
          ITTFL: 'Y',
          TRT01P: 'Chemotherapy + Biologic',
          SEX: sex,
        })),
      },
    });
    const g = subgroupGroup(ITT as never, { field: 'ADSL.SEX', key: null });
    expect(g.ok && JSON.stringify(g.group)).toContain('isMissing');
    const e = g.ok ? evaluate(Q, g.group) : null;
    expect(e?.ok && e.count).toBe(2);
  });
  it('a group at the depth limit cannot take a subgroup: the code, not a wrong group', () => {
    let node: unknown = { field: 'ADSL.SEX', op: 'in', value: ['F'] };
    for (let i = 0; i < 11; i++) node = { and: [node] };
    const r = subgroupGroup({ v: 1, population: 'ITT', where: node } as never, {
      field: 'ADSL.SEX',
      key: 'M',
    });
    expect(r).toEqual({ ok: false, code: 'TOO_DEEP' });
  });
});

describe('risk-table mark and Table 1 shares (view model)', () => {
  it('the marked column is the last risk time at or before t', async () => {
    const { markedTime } = await import('../charts/RiskTable.tsx');
    expect(markedTime([0, 91, 182], null)).toBeNull();
    expect(markedTime([0, 91, 182], 0)).toBe(0);
    expect(markedTime([0, 91, 182], 91)).toBe(91);
    expect(markedTime([0, 91, 182], 150)).toBe(91);
    expect(markedTime([10, 91], 5)).toBeNull();
  });
  it('a share is out of the column patients with a value; the missing row has no share', async () => {
    const { table1Model } = await import('../charts/build/table1.ts');
    const { makeLabels } = await import('../charts/labels.ts');
    const { makeFormat } = await import('../charts/format.ts');
    const labels = makeLabels({}, (k, v) => `${k}${v ? JSON.stringify(v) : ''}`, makeFormat('en'));
    const ctx = { labels } as never;
    const P = prepare({
      datasets: {
        ADSL: [
          { USUBJID: 'a', ITTFL: 'Y', TRT01P: 'Chemotherapy + Biologic', SEX: 'F' },
          { USUBJID: 'b', ITTFL: 'Y', TRT01P: 'Chemotherapy + Biologic', SEX: 'M' },
          { USUBJID: 'c', ITTFL: 'Y', TRT01P: 'Chemotherapy + Biologic', SEX: null },
          { USUBJID: 'd', ITTFL: 'Y', TRT01P: 'Chemotherapy + Biologic', SEX: 'M' },
        ],
      },
    });
    const r = run(P, {
      v: 1,
      type: 'table1',
      group: { v: 1, population: 'ITT', where: { and: [] } },
      by: 'ADSL.TRT01P',
      rows: ['ADSL.SEX'],
    });
    const m = table1Model(r as never, ctx);
    const lines = m.blocks[0]!.lines;
    // columns: KVR-3318 (0 patients), control, total; F 1 of 3 with a value
    expect(lines[0]!.cells.map((c) => c.share)).toEqual([null, 1 / 3, 1 / 3]);
    expect(lines[1]!.cells.map((c) => c.share)).toEqual([null, 2 / 3, 2 / 3]);
    expect(lines[2]!.missing).toBe(true);
    expect(lines[2]!.cells.map((c) => [c.value, c.share])).toEqual([
      [0, undefined],
      [1, undefined],
      [1, undefined],
    ]);
  });
  it('the χ² mark: an expected count below 5, not at 5', async () => {
    const { table1Model } = await import('../charts/build/table1.ts');
    const { makeLabels } = await import('../charts/labels.ts');
    const { makeFormat } = await import('../charts/format.ts');
    const ctx = { labels: makeLabels({}, (k) => k, makeFormat('en')) } as never;
    const t = (minExpected: number) =>
      table1Model(
        {
          ok: true,
          type: 'table1',
          group: { population: 'ITT', base: 1, count: 1 },
          by: 'ADSL.TRT01P',
          columns: [],
          total: 0,
          rows: [
            {
              field: 'ADSL.SEX',
              kind: 'category',
              n: [],
              nTotal: 0,
              levels: [],
              missing: { counts: [], total: 0 },
              test: { name: 'chisq', status: 'ok', statistic: 1, df: 1, p: 0.5, minExpected },
            },
          ],
        },
        ctx,
      ).blocks[0]!.test.lowExpected;
    expect(t(4.99)).toBe(true);
    expect(t(5)).toBe(false);
  });
});

describe('the analysis page in three languages (Step 17a fix round 1)', async () => {
  const { createTranslator } = await import('next-intl');
  const { FIELDS } = await import('../../engine/fields.ts');
  const { makeFormat } = await import('../charts/format.ts');
  const { makeLabels, msgKey } = await import('../charts/labels.ts');
  const { table1Model, table1Table, shownLines } = await import('../charts/build/table1.ts');
  const { SUBGROUPS, TABLE1_ROWS } = await import('../pages/requests.ts');
  const dicts = {
    en: (await import('../../i18n/en.json')).default,
    ja: (await import('../../i18n/ja.json')).default,
    zh: (await import('../../i18n/zh.json')).default,
  } as Record<string, Record<string, unknown>>;
  const reg = new Map([...FIELDS.fields, ...FIELDS.derived].map((f) => [f.id, f]));
  const ctxOf = (locale: 'en' | 'ja' | 'zh') => {
    const messages = dicts[locale]!;
    const t = createTranslator({
      locale,
      messages: messages as never,
      namespace: 'chart' as never,
    });
    const tt = (k: string, v?: Record<string, string | number>) =>
      (t as (a: string, b?: unknown) => string)(k, v);
    return { labels: makeLabels(messages, tt, makeFormat(locale, tt('nr'))) } as never;
  };

  it('every Table 1 row and forest subgroup has a name, and every listed value a translation', () => {
    for (const [l, d] of Object.entries(dicts)) {
      const fields = d['fields'] as Record<string, unknown>;
      const values = d['values'] as Record<string, Record<string, unknown>>;
      for (const id of new Set([...TABLE1_ROWS, ...SUBGROUPS])) {
        expect(typeof fields[msgKey(id)], `${l} fields.${id}`).toBe('string');
        const f = reg.get(id)!;
        if (f.kind === 'number') {
          // a number with a unit: the name for a running text, without the unit, too
          if (f.unit)
            expect(typeof fields[`${msgKey(id)}__text`], `${l} ${id}__text`).toBe('string');
          continue;
        }
        for (const v of f.values ?? [])
          expect(typeof values[msgKey(id)]?.[msgKey(String(v))], `${l} values.${id}.${v}`).toBe(
            'string',
          );
      }
    }
  });
  it('every field the curves can be drawn by has a name in the three languages', async () => {
    const { fieldSections } = await import('../explore/fields.ts');
    const { isGrouping } = await import('./address.ts');
    const ids = new Set(
      fieldSections(null).flatMap((x) => x.fields.filter((f) => isGrouping(f.id)).map((f) => f.id)),
    );
    expect(ids.size).toBeGreaterThan(40);
    for (const [l, d] of Object.entries(dicts))
      for (const id of ids)
        expect(typeof (d['fields'] as Record<string, unknown>)[msgKey(id)], `${l} ${id}`).toBe(
          'string',
        );
  });
  it('the names of two different fields differ (primary tumour location vs side)', () => {
    for (const d of Object.values(dicts)) {
      const fields = d['fields'] as Record<string, string>;
      const names = [...new Set([...TABLE1_ROWS, ...SUBGROUPS])].map((id) => fields[msgKey(id)]);
      expect(new Set(names).size).toBe(names.length);
    }
  });
  it('a screening failure is written as what happened: criterion not met or exclusion met', () => {
    const values = reg.get('ADSL.SCRFREAS')!.values as string[];
    const prefix = {
      en: ['Not met: ', 'Exclusion criterion met: '],
      ja: ['基準を満たさず：', '除外基準に該当：'],
      zh: ['未满足：', '符合排除条件：'],
    } as const;
    for (const [l, d] of Object.entries(dicts)) {
      const own = (d['analysis'] as { consort: { screenReason: Record<string, string> } }).consort
        .screenReason;
      expect(Object.keys(own).length, l).toBe(values.length);
      // study-design §1.1: 7 inclusion criteria, then 5 exclusion criteria, then a withdrawal
      values.forEach((v, i) => {
        const text = own[msgKey(v)]!;
        expect(typeof text, `${l} ${v}`).toBe('string');
        const [notMet, met] = prefix[l as keyof typeof prefix];
        if (i < 7) expect(text.startsWith(notMet), `${l} ${text}`).toBe(true);
        else if (i < 12) expect(text.startsWith(met), `${l} ${text}`).toBe(true);
        else expect(text.startsWith(notMet) || text.startsWith(met), text).toBe(false);
      });
    }
  });

  it('the two screening reasons with their full meaning (N2-L2)', () => {
    const want = {
      en: [
        'Not met: no earlier treatment for metastatic disease (adjuvant therapy ended more than 6 months before the recurrence)',
        'Exclusion criterion met: earlier treatment with a drug of the same class as the study drug',
      ],
      ja: [
        '基準を満たさず：転移に対する治療歴なし（術後補助療法は再発の 6 か月以上前に終了）',
        '除外基準に該当：試験薬と同系統の薬剤による治療歴',
      ],
      zh: [
        '未满足：转移后未接受过全身治疗（辅助治疗在复发前 6 个月以上结束）',
        '符合排除条件：曾用与试验药同类的药物治疗',
      ],
    } as const;
    const keys = [
      'No prior systemic therapy for metastatic disease; adjuvant therapy completed more than 6 months before recurrence',
      'Prior treatment with an agent of the same class',
    ];
    for (const [l, d] of Object.entries(dicts)) {
      const own = (d['analysis'] as { consort: { screenReason: Record<string, string> } }).consort
        .screenReason;
      expect(keys.map((k) => own[msgKey(k)])).toEqual(want[l as keyof typeof want]);
    }
  });

  const P = prepare(runPipeline(PUBLISHED_SEED).adam);
  const t1 = (group: unknown) =>
    run(P, { v: 1, type: 'table1', group, by: 'ADSL.TRT01P', rows: TABLE1_ROWS });
  const ITT = { v: 1, population: 'ITT', where: { and: [] } };
  it('Table 1 shows no code or upper-case stored value in ja / zh', async () => {
    for (const l of ['ja', 'zh'] as const) {
      const m = table1Model(t1(ITT) as never, ctxOf(l));
      const { pickField } = await import('../explore/fields.ts');
      for (const b of m.blocks) {
        // not the ADaM label (the fallback of a field without a dictionary name)
        expect(b.label, b.field).not.toBe(pickField(b.field)!.label);
        // not a stored value such as NOT REPORTED or CECUM (the fallback of a value): every
        // line of a listed value is the dictionary's text
        const own = (dicts[l]!['values'] as Record<string, Record<string, string>>)[
          msgKey(b.field)
        ];
        const listed = reg.get(b.field)!.values ?? [];
        listed.forEach((v, i) => {
          if (own && b.lines[i] && !b.lines[i]!.missing)
            expect(b.lines[i]!.label, `${l} ${b.field}`).toBe(own[msgKey(String(v))]);
        });
      }
    }
  });
  it('the data table: test and p only with the tests switched on; * as words', () => {
    const ctx = ctxOf('en');
    const m = table1Model(t1(ITT) as never, ctx);
    const off = table1Table(m, ctx);
    expect(off.columns.map((c) => c.label)).not.toContain('Test');
    expect(off.rows.every((r) => r.cells.length === m.columns.length)).toBe(true);
    const on = table1Table(m, ctx, true);
    expect(on.columns.slice(-2).map((c) => c.label)).toEqual(['Test', 'p']);
    const race = on.rows.find((r) => r.head.startsWith('Race'))!;
    expect(race.cells.at(-2)!.text).toBe('χ² test (an expected count below 5)');
    const age = on.rows.find((r) => r.head.startsWith('Age, years'))!;
    expect(age.cells.at(-2)!.text).toBe('Wilcoxon rank-sum test');
  });
  it('a test that cannot be done says so, without a p value (one arm only)', () => {
    const ctx = ctxOf('en');
    const one = {
      v: 1,
      population: 'ITT',
      where: { field: 'ADSL.TRT01P', op: 'in', value: ['Chemotherapy + Biologic'] },
    };
    const m = table1Model(t1(one) as never, ctx);
    expect(m.blocks.length).toBe(TABLE1_ROWS.length);
    for (const b of m.blocks) {
      expect(b.test.p, b.field).toBe('not testable');
      expect(b.test.value).toBeNull();
    }
    const tab = table1Table(m, ctx, true);
    for (const r of tab.rows.filter((x) => x.cells.at(-1)!.text !== ''))
      expect(r.cells.at(-1)!.text).toBe('not testable');
  });
  it('a value no patient of the group has: hidden in the drawn table, kept in the data table', () => {
    const ctx = ctxOf('en');
    const m = table1Model(t1(ITT) as never, ctx);
    const ecog = m.blocks.find((b) => b.field === 'ADSL.ECOGBL')!;
    expect(ecog.lines.map((l) => l.label)).toEqual([
      'ECOG 0',
      'ECOG 1',
      'ECOG 2',
      'ECOG 3',
      'ECOG 4',
    ]);
    expect(shownLines(ecog, true).map((l) => l.label)).toEqual(['ECOG 0', 'ECOG 1']);
    expect(shownLines(ecog, false)).toHaveLength(5);
    expect(table1Table(m, ctx).rows.filter((r) => r.head.startsWith('ECOG'))).toHaveLength(5);
  });
  it('numbers take the brackets of the language (ja / zh full width)', () => {
    for (const [l, open] of [
      ['en', ' ('],
      ['ja', '（'],
      ['zh', '（'],
    ] as const) {
      const m = table1Model(t1(ITT) as never, ctxOf(l));
      const age = m.blocks.find((b) => b.field === 'ADSL.AGE')!;
      for (const line of age.lines.slice(1, 3))
        for (const c of line.cells) expect(c.text, `${l} ${c.text}`).toContain(open);
      if (l !== 'en')
        for (const line of age.lines) for (const c of line.cells) expect(c.text).not.toContain('(');
    }
  });
});
