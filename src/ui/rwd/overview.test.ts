import { readFileSync } from 'node:fs';
import { createTranslator } from 'next-intl';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../../i18n/en.json';
import ja from '../../i18n/ja.json';
import zh from '../../i18n/zh.json';
import { DAYS_PER_MONTH } from '../../engine/analysis/types.ts';
import { kaplanMeier, kmMedian } from '../../engine/stats/km.ts';
import { RWD_PUBLISHED_SEED, runRwd, type RwdAnl } from '../../pipeline/rwd/index.ts';
import type { Ctx } from '../charts/build/types.ts';
import { makeFormat, type Locale } from '../charts/format.ts';
import { makeLabels } from '../charts/labels.ts';
import { namePalette } from '../charts/tokens.ts';
import {
  CANCERS,
  COMPLETENESS,
  COMPLETENESS_ONLY,
  INDEX_YEARS,
  KM_MIN_AT_RISK,
  overview,
} from '../../engine/analysis/rwd-overview.ts';
import {
  CANCER_TOKEN,
  cancerName,
  completenessView,
  compositionView,
  enrolmentView,
  heatLevel,
  kmView,
  kpis,
  survivalTable,
  type RwdT,
} from './overviewBuild.ts';

/**
 * The cohort overview (Step 44a) on the published cohort: every number against a plain count of
 * the analysis datasets, the shapes the page relies on, and the words it shows in three languages.
 */
let anl: RwdAnl;
beforeAll(() => {
  anl = runRwd(RWD_PUBLISHED_SEED).anl;
});
const adsl = () => anl.datasets.ADSL;
const rwos = () => anl.datasets.ADTTE.filter((r) => r['PARAMCD'] === 'RWOS');

const MESSAGES = { en, ja, zh } as const;
const translator = (locale: Locale, namespace: string) => {
  const t = createTranslator({
    locale,
    messages: MESSAGES[locale] as never,
    namespace: namespace as never,
  });
  return (k: string, v?: Record<string, string | number>) =>
    (t as (a: string, b?: unknown) => string)(k, v);
};
function kit(locale: Locale): { t: RwdT; ctx: Ctx } {
  const t = translator(locale, 'rwd');
  const tc = translator(locale, 'chart');
  const names = Object.fromEntries(CANCERS.map((c) => [c, cancerName(t, c)]));
  const labels = makeLabels(
    { fields: {}, values: { CANCTYPE: names } },
    tc,
    makeFormat(locale, tc('nr')),
  );
  return {
    t,
    ctx: { palette: namePalette(), labels, mode: 'light', width: 900, labelWidth: 150 },
  };
}

describe('the overview model, against plain counts', () => {
  it('patients, cancers, recorded deaths and two or more lines', () => {
    const m = overview(anl);
    expect(m.n).toBe(adsl().length);
    expect(m.n).toBe(2600);
    expect(m.cancers).toBe(4);
    expect(m.deaths).toBe(adsl().filter((r) => r['DTHFL'] === 'Y').length);
    expect(m.twoLines).toBe(adsl().filter((r) => (r['NLOT'] as number) >= 2).length);
    expect(m.byCancer.map((b) => b.n)).toEqual(
      CANCERS.map((c) => adsl().filter((r) => r['CANCTYPE'] === c).length),
    );
    expect(m.byCancer.reduce((a, b) => a + b.n, 0)).toBe(m.n);
  });
  it('patients by index year: every year of the window, split by cancer', () => {
    const m = overview(anl);
    expect(m.byYear.map((y) => y.year)).toEqual([...INDEX_YEARS]);
    expect(m.byYear.reduce((a, y) => a + y.n, 0)).toBe(m.n);
    for (const y of m.byYear) {
      expect(y.cancers.reduce((a, b) => a + b, 0)).toBe(y.n);
      expect(y.n).toBe(adsl().filter((r) => r['INDEXYR'] === y.year).length);
    }
  });
  it('rwOS per cancer: one record per patient, events are the recorded deaths', () => {
    const m = overview(anl);
    expect(m.rows.rwos).toBe(m.n);
    expect(m.km.curves.map((c) => c.key)).toEqual([...CANCERS]);
    for (const s of m.survival) {
      const deaths = adsl().filter((r) => r['CANCTYPE'] === s.cancer && r['DTHFL'] === 'Y').length;
      expect(s.events, s.cancer).toBe(deaths);
      const recs = rwos().filter((r) => r['CANCTYPE'] === s.cancer);
      const km = kaplanMeier(
        recs.map((r) => r['AVAL'] as number),
        recs.map((r) => 1 - (r['CNSR'] as number)),
      );
      expect(s.median).toEqual(kmMedian(km));
      expect(s.n).toBe(recs.length);
    }
    // the numbers at risk every 12 months, starting with every patient
    expect(m.km.riskTimes[1]).toBeCloseTo(12 * DAYS_PER_MONTH, 9);
    for (const c of m.km.curves) expect(c.atRisk[0]!.n).toBe(c.n);
  });
  it('each curve stops at its last time with at least 10 still followed; the rest is unchanged', () => {
    const m = overview(anl);
    expect(KM_MIN_AT_RISK).toBe(10);
    for (const c of m.km.curves) {
      const recs = rwos().filter((r) => r['CANCTYPE'] === c.key);
      const full = kaplanMeier(
        recs.map((r) => r['AVAL'] as number),
        recs.map((r) => 1 - (r['CNSR'] as number)),
      );
      const kept = full.rows.filter((r) => r.nRisk >= 10);
      expect(c.rows, String(c.key)).toEqual(kept);
      // a cut, not a gap: the kept rows are the first ones, the next has fewer than 10 at risk
      expect(full.rows.slice(0, kept.length)).toEqual(kept);
      const next = full.rows[kept.length];
      if (next) expect(next.nRisk).toBeLessThan(10);
      // the numbers at risk, the events and the median still count every patient
      expect(c.n).toBe(full.n);
      expect(c.events).toBe(full.events);
      expect(c.median).toEqual(kmMedian(full));
    }
    // the published cohort: breast falls to 0% only past the cut (2 patients left); drawn, it
    // ends well above it
    const breast = m.km.curves.find((c) => c.key === 'BREAST')!;
    const all = kaplanMeier(
      rwos()
        .filter((r) => r['CANCTYPE'] === 'BREAST')
        .map((r) => r['AVAL'] as number),
      rwos()
        .filter((r) => r['CANCTYPE'] === 'BREAST')
        .map((r) => 1 - (r['CNSR'] as number)),
    );
    expect(all.rows.at(-1)!.surv).toBe(0);
    expect(breast.rows.at(-1)!.surv).toBeGreaterThan(0.1);
  });
  it('the median follow-up is the reverse Kaplan–Meier median of rwOS', () => {
    const m = overview(anl);
    const km = kaplanMeier(
      rwos().map((r) => r['AVAL'] as number),
      rwos().map((r) => r['CNSR'] as number),
    );
    expect(m.followUp).toEqual(kmMedian(km));
    expect(m.followUp.t).not.toBeNull();
  });
  it('completeness: a marker of another cancer does not apply; NOT TESTED is not recorded', () => {
    const m = overview(anl);
    expect(m.completeness.map((r) => r.key)).toEqual([...COMPLETENESS]);
    for (const row of m.completeness)
      row.cells.forEach((c, i) => {
        const only = COMPLETENESS_ONLY[row.key];
        if (only && only !== CANCERS[i]) expect(c, `${row.key} ${CANCERS[i]}`).toBeNull();
        else expect(c, `${row.key} ${CANCERS[i]}`).not.toBeNull();
      });
    const nsclc = adsl().filter((r) => r['CANCTYPE'] === 'NSCLC');
    const egfr = m.completeness.find((r) => r.key === 'egfrAlk')!.cells[0]!;
    expect(egfr.of).toBe(nsclc.length);
    expect(egfr.recorded).toBe(nsclc.filter((r) => r['EGFR'] !== 'NOT TESTED').length);
    expect(egfr.recorded).toBeLessThan(egfr.of);
    const ecog = m.completeness.find((r) => r.key === 'ecog')!;
    expect(ecog.cells.reduce((a, c) => a + c!.recorded, 0)).toBe(
      adsl().filter((r) => r['ECOG'] !== null).length,
    );
  });
  it('a subset of patients is counted alone', () => {
    const some = new Set(
      adsl()
        .filter((r) => r['CANCTYPE'] === 'BREAST')
        .map((r) => r['USUBJID'] as string),
    );
    const m = overview(anl, some);
    expect(m.n).toBe(some.size);
    expect(m.cancers).toBe(1);
    expect(m.byCancer.find((b) => b.cancer === 'BREAST')!.n).toBe(some.size);
  });
  it('reads no metastasis variable (Step 44a: no site table, no survival by number of sites)', () => {
    const src = ['../../engine/analysis/rwd-overview.ts', 'overviewBuild.ts', 'RwdOverviewPage.tsx']
      .map((f) => readFileSync(new URL(f, import.meta.url), 'utf8'))
      .join('\n');
    expect(src).not.toMatch(/NMETS|OSK-MET/);
  });
});

describe('the views in three languages', () => {
  it('every cancer keeps its colour: the composition bars and the KM curves alike', () => {
    const { t, ctx } = kit('en');
    const m = overview(anl);
    const km = kmView(m, t, ctx);
    expect(km.legend.map((l) => l.token)).toEqual(CANCERS.map((c) => CANCER_TOKEN[c]));
    const bars = (
      compositionView(m, t, ctx).option as {
        series: { data: { itemStyle: { color: string } }[] }[];
      }
    ).series[0]!.data.map((d) => d.itemStyle.color);
    expect(bars).toEqual(CANCERS.map((c) => ctx.palette[CANCER_TOKEN[c]]));
    expect(new Set(Object.values(CANCER_TOKEN)).size).toBe(4);
  });
  it('the KM chart has the cohort axes: a tick every 12 months, months since the advanced diagnosis', () => {
    const { t, ctx } = kit('en');
    const o = kmView(overview(anl), t, ctx).option as {
      xAxis: { interval: number; name: string };
      yAxis: { name: string };
    };
    expect(o.xAxis.interval).toBe(12);
    expect(o.xAxis.name).toBe('Months since the advanced diagnosis');
    expect(o.yAxis.name).toBe('Patients alive');
    expect(kmView(overview(anl), t, ctx).notes).toContain(
      'Each curve stops where fewer than 10 of its patients are still followed; the numbers at risk go on.',
    );
  });
  it('the tables carry the model numbers', () => {
    const { t, ctx } = kit('en');
    const m = overview(anl);
    const s = survivalTable(m, t, ctx);
    expect(s.rows.map((r) => r.cells[1]!.value)).toEqual(m.survival.map((x) => x.events));
    const e = enrolmentView(m, t, ctx).table;
    expect(e.rows.map((r) => r.cells[0]!.value)).toEqual(m.byYear.map((y) => y.n));
    const k = kpis(m, t, ctx);
    expect(k.patients).toBe('2,600');
    expect(k.followUp).toMatch(/^\d+\.\d months$/);
  });
  it('the heat steps: five shares, one step each; a cell that does not apply has none', () => {
    expect([0, 0.19, 0.2, 0.5, 0.79, 0.8, 1].map(heatLevel)).toEqual([0, 0, 1, 2, 3, 4, 4]);
    // by the share as shown: 79.96% is shown 80.0%, in the top step; 79.94% is 79.9%
    expect(heatLevel(0.7996)).toBe(4);
    expect(heatLevel(0.7994)).toBe(3);
    expect(heatLevel(0.19996)).toBe(1);
    expect(heatLevel(null)).toBeNull();
    const { t, ctx } = kit('en');
    const v = completenessView(overview(anl), t, ctx);
    const pd = v.rows.find((r) => r.key === 'pdl1')!;
    expect(pd.cells.map((c) => c.level === null)).toEqual([false, true, true, true]);
    expect(pd.cells[1]!.text).toBe('–');
    expect(pd.cells[1]!.label).toBe('Does not apply');
  });
  for (const locale of ['en', 'ja', 'zh'] as const)
    it(`${locale}: every value, variable and head shown is a word of the dictionary, never a code`, () => {
      const { t, ctx } = kit(locale);
      const m = overview(anl);
      const raw = (s: string) =>
        /^(NSCLC|BREAST|PROSTATE|RCC)$|OSK-|^rwd\.|^(cancer|completeness|survival|km)\./.test(s);
      const texts: string[] = [];
      for (const c of CANCERS) texts.push(cancerName(t, c));
      for (const v of [compositionView(m, t, ctx), enrolmentView(m, t, ctx), kmView(m, t, ctx)]) {
        texts.push(v.summary, ...v.legend.map((l) => l.label));
        // the first column's head is empty by design (the rows are named)
        for (const col of v.table.columns.slice(1)) texts.push(col.label);
        for (const r of v.table.rows) texts.push(r.head);
      }
      const h = completenessView(m, t, ctx);
      texts.push(h.summary, ...h.columns, ...h.rows.map((r) => r.head));
      texts.push(...h.rows.flatMap((r) => r.cells.map((c) => c.label)));
      const st = survivalTable(m, t, ctx);
      texts.push(...st.columns.map((c) => c.label), ...st.rows.map((r) => r.head));
      for (const s of texts) {
        expect(s, s).not.toBe('');
        expect(raw(s), s).toBe(false);
      }
      // the CANCTYPE values of the data all have a name
      const values = new Set(anl.datasets.ADSL.map((r) => r['CANCTYPE'] as string));
      expect([...values].sort()).toEqual([...CANCERS].sort());
    });
});
