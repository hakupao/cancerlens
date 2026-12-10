import { createTranslator } from 'next-intl';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../../i18n/en.json';
import ja from '../../i18n/ja.json';
import zh from '../../i18n/zh.json';
import {
  endKey,
  explore,
  FLOW_ENDS,
  lineFlow,
  MARKERS,
  RECORDS_END_DAYS,
  type RwdFlow,
} from '../../engine/analysis/rwd-explore.ts';
import { CANCERS, INDEX_YEARS, overview, type Cancer } from '../../engine/analysis/rwd-overview.ts';
import { RWD_SPEC } from '../../pipeline/rwd/design.ts';
import {
  RWD_PUBLISHED_SEED,
  runRwd,
  visitIndex,
  visitsOf,
  type RwdAnl,
  type RwdVisits,
} from '../../pipeline/rwd/index.ts';
import type { Ctx } from '../charts/build/types.ts';
import { makeFormat, type Locale } from '../charts/format.ts';
import { makeLabels } from '../charts/labels.ts';
import { namePalette } from '../charts/tokens.ts';
import { fieldNames } from '../components/fieldNames.ts';
import { pickField } from '../explore/fields.ts';
import { COHORT_GAP_DAYS } from '../timeline/model.ts';
import { cohortPatient, firstPatient, timelineTable } from './CohortTimeline.tsx';
import {
  ageView,
  flowLabelPlan,
  flowLabels,
  flowView,
  markerView,
  rateView,
  stackView,
  type RwdNames,
} from './exploreBuild.ts';
import { RWD_FIELD_SET } from './fields.ts';
import {
  CANCER_TOKEN,
  completenessView,
  kmView,
  survivalTable,
  type RwdT,
} from './overviewBuild.ts';

/**
 * The cohort's search page (Step 44c) on the published cohort: every distribution against a
 * plain count of the analysis datasets, the treatment-line flow's conservation, the patient
 * timeline's parts, the overview under a group, and the words in three languages.
 */
let anl: RwdAnl;
let visits: RwdVisits;
beforeAll(() => {
  const d = runRwd(RWD_PUBLISHED_SEED);
  anl = d.anl;
  visits = visitIndex(d.cdm);
});
const adsl = () => anl.datasets.ADSL;
const ids = (pred: (r: Record<string, unknown>) => boolean) =>
  new Set(
    adsl()
      .filter(pred)
      .map((r) => r['USUBJID'] as string),
  );
const CLASSES = (c: Cancer) => RWD_SPEC.cancers[c].regimens.map((r) => r.class);

const MESSAGES = { en, ja, zh } as const;
const translator = (locale: Locale, namespace: string) => {
  const t = createTranslator({
    locale,
    messages: MESSAGES[locale] as never,
    namespace: namespace as never,
    onError: (e) => {
      throw e;
    },
  });
  return (k: string, v?: Record<string, string | number>) =>
    (t as (a: string, b?: unknown) => string)(k, v);
};
function kit(locale: Locale, values: Record<string, unknown> = {}) {
  const t = translator(locale, 'rwd') as RwdT;
  const tc = translator(locale, 'chart');
  const labels = makeLabels(values, tc, makeFormat(locale, tc('nr')));
  const ctx: Ctx = { palette: namePalette(), labels, mode: 'light', width: 900, labelWidth: 150 };
  const rwd = MESSAGES[locale].rwd as Record<string, unknown>;
  const names: RwdNames = fieldNames({ fields: rwd['fields'], values: rwd['values'] });
  return { t, ctx, names };
}

describe('the distributions, against plain counts', () => {
  it('age bins of five years add up to each cancer’s patients; the first and last are open', () => {
    const m = explore(anl);
    expect(m.age.bins[0]).toEqual({ lo: null, hi: 35 });
    expect(m.age.bins.at(-1)).toEqual({ lo: 90, hi: null });
    expect(m.age.bins).toHaveLength(13);
    expect(m.n).toBe(2600);
    for (const c of m.age.cancers) {
      const of = adsl().filter((r) => r['CANCTYPE'] === c.cancer);
      expect(c.n).toBe(of.length);
      expect(c.counts.reduce((a, b) => a + b, 0) + c.missing).toBe(c.n);
      expect(c.missing).toBe(0);
      m.age.bins.forEach((b, i) => {
        const lo = b.lo ?? -Infinity;
        const hi = b.hi ?? Infinity;
        expect(c.counts[i]).toBe(
          of.filter((r) => (r['AGE'] as number) >= lo && (r['AGE'] as number) < hi).length,
        );
      });
    }
  });
  it('stage and ECOG keep "not recorded" as a level of its own', () => {
    const m = explore(anl);
    for (const [rows, v] of [
      [m.stage, 'STAGEGR'],
      [m.ecog, 'ECOG'],
    ] as const)
      for (const c of rows) {
        const of = adsl().filter((r) => r['CANCTYPE'] === c.cancer);
        expect(c.missing).toBe(of.filter((r) => r[v] === null).length);
        expect(c.counts.reduce((a, b) => a + b, 0) + c.missing).toBe(of.length);
      }
    // ECOG 4 exists in this cohort and is counted, not folded into 3
    expect(m.ecog.reduce((a, c) => a + c.counts[4]!, 0)).toBe(
      adsl().filter((r) => r['ECOG'] === 4).length,
    );
  });
  it('markers belong to their cancer; "not tested" is never a result; assessments are "not recorded"', () => {
    const m = explore(anl);
    expect(m.markers.map((x) => x.key)).toEqual(MARKERS.map((x) => x.key));
    for (const x of m.markers) {
      const of = adsl().filter((r) => r['CANCTYPE'] === x.cancer);
      expect(x.n).toBe(of.length);
      expect(x.tested + x.notTested).toBe(x.n);
      expect(x.results.map((r) => r.value)).not.toContain('NOT TESTED');
      for (const r of x.results)
        expect(r.n).toBe(of.filter((p) => p[x.variable] === r.value).length);
    }
    const risk = m.markers.find((x) => x.key === 'riskGroup')!;
    expect(risk.test).toBe(false);
    expect(risk.notTested).toBe(
      adsl().filter((r) => r['CANCTYPE'] === 'RCC' && r['RISKGR'] === null).length,
    );
    expect(m.markers.find((x) => x.key === 'hormone')!.notTested).toBe(0);
  });
  it('the testing rate by year: the cancer’s patients of that year and those with a result', () => {
    const m = explore(anl);
    const egfr = m.rates.find((r) => r.key === 'egfrAlk')!;
    expect(egfr.years.map((y) => y.year)).toEqual([...INDEX_YEARS]);
    for (const y of egfr.years) {
      const of = adsl().filter((r) => r['CANCTYPE'] === 'NSCLC' && r['INDEXYR'] === y.year);
      expect(y.of).toBe(of.length);
      expect(y.tested).toBe(of.filter((r) => r['EGFR'] !== 'NOT TESTED').length);
    }
  });
  it('a group of one cancer: the other cancers’ markers and rates are left out', () => {
    const m = explore(
      anl,
      ids((r) => r['CANCTYPE'] === 'BREAST'),
    );
    expect(m.markers.map((x) => x.key)).toEqual(['receptor']);
    expect(m.rates.map((r) => r.key)).toEqual(['receptor']);
    expect(m.stage.find((c) => c.cancer === 'NSCLC')!.n).toBe(0);
  });
});

/** Every line node's patients leave it, every later node's patients arrived by a link. */
function conserved(f: RwdFlow) {
  for (const n of f.nodes) {
    const out = f.links.filter((l) => l.step === n.step && l.from === n.key);
    const inn = f.links.filter((l) => l.step + 1 === n.step && l.to === n.key);
    const ends = n.key.startsWith('__');
    if (!ends)
      expect(
        out.reduce((a, l) => a + l.subjects, 0),
        `${n.step} ${n.key}`,
      ).toBe(n.subjects);
    else expect(out).toEqual([]);
    if (n.step > 0)
      expect(
        inn.reduce((a, l) => a + l.subjects, 0),
        `${n.step} ${n.key}`,
      ).toBe(n.subjects);
  }
}

describe('the treatment-line flow', () => {
  for (const cancer of CANCERS)
    it(`${cancer}: flow conserved at every line; line 1 is ADLOT's; treated + untreated = patients`, () => {
      const f = lineFlow(anl, null, cancer, CLASSES(cancer));
      conserved(f);
      const lots = anl.datasets.ADLOT.filter((l) => l['CANCTYPE'] === cancer);
      const pts = adsl().filter((r) => r['CANCTYPE'] === cancer);
      expect(f.patients).toBe(pts.length);
      expect(f.group.count + f.untreated).toBe(f.patients);
      expect(f.untreated).toBe(pts.filter((r) => r['NLOT'] === 0).length);
      for (const k of [1, 2, 3]) {
        const at = f.nodes.filter((n) => n.step === k - 1 && !n.key.startsWith('__'));
        expect(at.reduce((a, n) => a + n.subjects, 0)).toBe(
          lots.filter((l) => l['LOT'] === k).length,
        );
        for (const n of at)
          expect(n.subjects).toBe(
            lots.filter((l) => l['LOT'] === k && l['REGCLASS'] === n.key).length,
          );
      }
      // a fourth line is an end after line 3 only; ends are mutually exclusive and add up
      const four = f.nodes.find((n) => n.key === endKey('LINE4'));
      expect(four?.step ?? 3).toBe(3);
      expect(four?.subjects ?? 0).toBe(lots.filter((l) => l['LOT'] === 4).length);
      const ends = f.nodes.filter((n) => n.key.startsWith('__'));
      expect(ends.reduce((a, n) => a + n.subjects, 0)).toBe(f.group.count);
      expect(f.steps[0]!.subjects).toBe(f.group.count);
    });

  it('an end: death first, then records stopped (> 180 days before the cut-off), else no next line', () => {
    const f = lineFlow(anl, null, 'NSCLC', CLASSES('NSCLC'));
    const one = adsl().filter((r) => r['CANCTYPE'] === 'NSCLC' && r['NLOT'] === 1);
    const n = (e: (typeof FLOW_ENDS)[number]) =>
      f.nodes.find((x) => x.step === 1 && x.key === endKey(e))?.subjects ?? 0;
    const death = one.filter((r) => r['DTHFL'] === 'Y');
    const stopped = one.filter(
      (r) =>
        r['DTHFL'] !== 'Y' &&
        (r['DCUTDT'] as number) - (r['LSTRECDT'] as number) > RECORDS_END_DAYS,
    );
    expect(n('DEATH')).toBe(death.length);
    expect(n('RECORDS_END')).toBe(stopped.length);
    expect(n('NO_NEXT')).toBe(one.length - death.length - stopped.length);
  });

  it('the table view names every node and link with its step: no two rows alike', () => {
    for (const cancer of CANCERS) {
      const { t, ctx } = kit('en');
      const f = lineFlow(anl, null, cancer, CLASSES(cancer));
      const labels = makeLabels(flowLabels(t, CLASSES(cancer)), ctx.labels.t, ctx.labels.fmt);
      const heads = flowView(f, t, { ...ctx, labels }).table.rows.map((r) => r.head);
      expect(new Set(heads).size, cancer).toBe(heads.length);
      expect(heads.length).toBe(f.nodes.length + f.links.length + 1);
    }
  });

  it('the names drawn: at least one per column, never two closer than a name’s height', () => {
    for (const cancer of CANCERS) {
      const f = lineFlow(anl, null, cancer, CLASSES(cancer));
      const plan = flowLabelPlan(f.nodes, f.steps.length, 900, 560);
      for (let d = 0; d < f.steps.length; d++)
        expect(
          plan.show.some((s, i) => s && f.nodes[i]!.step === d),
          `${cancer} ${d}`,
        ).toBe(true);
      // the biggest node of each column is named
      for (let d = 0; d < f.steps.length; d++) {
        const col = f.nodes.map((n, i) => ({ n, i })).filter((x) => x.n.step === d);
        const big = col.reduce((a, x) => (x.n.subjects > a.n.subjects ? x : a));
        expect(plan.show[big.i], `${cancer} ${d}`).toBe(true);
      }
      expect(plan.width.every((w) => w > 100)).toBe(true);
    }
  });

  it('under a group: only its patients, still conserved; a group without the cancer is empty', () => {
    const g = ids((r) => r['SEX'] === 'F' && r['CANCTYPE'] === 'NSCLC');
    const f = lineFlow(anl, g, 'NSCLC', CLASSES('NSCLC'));
    conserved(f);
    expect(f.patients).toBe(g.size);
    const none = lineFlow(anl, g, 'PROSTATE', CLASSES('PROSTATE'));
    expect(none.patients).toBe(0);
    expect(none.nodes).toEqual([]);
  });
});

describe('the patient timeline', () => {
  it('a lane per patient: its lines, every visit, the gaps of more than 180 days', () => {
    const all = adsl().map((_, i) => i);
    const i = firstPatient(anl, visits, all);
    const p = cohortPatient(anl, visits, i);
    const id = adsl()[i]!['USUBJID'];
    expect(p.lane.bars.length).toBe(adsl()[i]!['NLOT']);
    expect(p.lane.bars.length).toBeGreaterThanOrEqual(2);
    expect(p.gaps.length).toBeGreaterThan(0);
    for (const g of p.gaps) {
      expect(g.days).toBeGreaterThan(COHORT_GAP_DAYS);
      expect(g.from.day).toBeGreaterThanOrEqual(p.domain[0]);
    }
    const own = visitsOf(visits, adsl()[i]!['SUBJID'] as string);
    expect(p.visits.length).toBe(own.to - own.from);
    expect(p.lane.bars.map((b) => b.line)).toEqual(p.lane.bars.map((_, k) => k + 1));
    const lots = anl.datasets.ADLOT.filter((l) => l['USUBJID'] === id);
    expect(p.lane.bars.map((b) => b.value)).toEqual(lots.map((l) => l['REGCLASS']));
    expect(p.lane.marks[0]!.kind).toBe(adsl()[i]!['DTHFL'] === 'Y' ? 'death' : 'last');
    // day 1 is the advanced diagnosis
    expect(p.lane.randdt).toBe(adsl()[i]!['INDEXDT']);
  });
  it('the visits per patient match the CDM: 54,525 in all, each patient’s own (by SUBJID)', () => {
    expect(visits.offsets[adsl().length]).toBe(54525);
    expect(visits.days.length).toBe(54525);
    // the entry rule: a visit in the 75 days up to the index date; none after the last record
    expect(new Set(visits.persons).size).toBe(adsl().length);
    adsl().forEach((r) => {
      const v = visitsOf(visits, r['SUBJID'] as string);
      expect(v.to, String(r['USUBJID'])).toBeGreaterThan(v.from);
      const ds = Array.from(visits.days.subarray(v.from, v.to));
      const index = r['INDEXDT'] as number;
      expect(
        ds.some((d) => d <= index && d >= index - 75),
        String(r['USUBJID']),
      ).toBe(true);
      expect(Math.max(...ds)).toBeLessThanOrEqual(r['LSTRECDT'] as number);
    });
  });
  it('the table view lists every part, in date order', () => {
    const { t } = kit('en');
    const p = cohortPatient(
      anl,
      visits,
      firstPatient(
        anl,
        visits,
        adsl().map((_, i) => i),
      ),
    );
    const table = timelineTable(p, t, (c) => t(`regimen.${c}`));
    expect(table.rows.length).toBe(p.visits.length + p.lane.bars.length + p.gaps.length + 1);
  });
});

describe('the overview under a group (Step 44c)', () => {
  it('one cancer only: its curve keeps its colour; the others have no estimate', () => {
    const { t, ctx } = kit('en', { values: { CANCTYPE: { RCC: 'Kidney (RCC)' } } });
    const m = overview(
      anl,
      ids((r) => r['CANCTYPE'] === 'RCC'),
    );
    const km = kmView(m, t, ctx);
    expect(km.legend.map((l) => l.token)).toEqual([CANCER_TOKEN.RCC]);
    const st = survivalTable(m, t, ctx);
    expect(st.rows[0]!.cells.map((c) => c.text)).toEqual(['0', '0', '–', '–']);
    expect(km.summary).not.toMatch(/Lung|Breast|Prostate/);
    const heat = completenessView(m, t, ctx);
    const stage = heat.rows.find((r) => r.key === 'stage')!;
    expect(stage.cells.map((c) => c.empty === true)).toEqual([true, true, true, false]);
    expect(stage.cells[0]!.label).toContain('No patient of this cancer in the group');
  });
  it('a cancer with fewer than 10 patients is still drawn, from 100%; no patient at all: empty', () => {
    const { t, ctx } = kit('en');
    const few = new Set(
      adsl()
        .filter((r) => r['CANCTYPE'] === 'BREAST')
        .slice(0, 5)
        .map((r) => r['USUBJID'] as string),
    );
    const m = overview(anl, few);
    expect(m.km.curves.find((c) => c.key === 'BREAST')!.rows).toEqual([]);
    expect(kmView(m, t, ctx).legend.map((l) => l.token)).toEqual([CANCER_TOKEN.BREAST]);
    const none = overview(anl, new Set());
    expect(none.n).toBe(0);
    expect(kmView(none, t, ctx).summary).toBeTruthy();
  });
});

describe('the cohort builder’s fields are the cohort’s own', () => {
  it('ids shared with the trial name other fields there', () => {
    expect(RWD_FIELD_SET.pick('ADSL.AGE')!.label).toBe('Age at Index (years)');
    expect(pickField('ADSL.AGE')!.label).not.toBe('Age at Index (years)');
    expect(RWD_FIELD_SET.pick('ADSL.ITTFL')).toBeNull();
    expect(RWD_FIELD_SET.recordDatasets).toEqual([]);
    expect(RWD_FIELD_SET.sections(null).map((s) => s.id)).toEqual(['common', 'ADSL']);
  });
});

describe('the views in three languages', () => {
  for (const locale of ['en', 'ja', 'zh'] as const)
    it(`${locale}: every text is a word of the dictionary, never a code or a missing key`, () => {
      const { t, ctx, names } = kit(locale);
      const m = explore(anl);
      const raw = (s: string) =>
        /^(NSCLC|BREAST|PROSTATE|RCC)$|OSK-|NOT TESTED|POSITIVE|UNCLASSIFIED|__|^rwd\.|explore\./.test(
          s,
        );
      const texts: string[] = [];
      const views = [
        ageView(m, t, ctx),
        stackView('stage', m.stage, t, names, ctx),
        stackView('ecog', m.ecog, t, names, ctx),
        markerView(m, t, names, ctx),
        rateView(m, t, ctx, INDEX_YEARS),
      ];
      for (const cancer of CANCERS) {
        const f = lineFlow(anl, null, cancer, CLASSES(cancer));
        const labels = makeLabels(flowLabels(t, CLASSES(cancer)), ctx.labels.t, ctx.labels.fmt);
        views.push(flowView(f, t, { ...ctx, labels }));
      }
      for (const v of views) {
        texts.push(v.summary, ...v.legend.map((l) => l.label), ...(v.notes ?? []));
        for (const c of v.table.columns) if (c.label) texts.push(c.label);
        for (const r of v.table.rows) texts.push(r.head, ...r.cells.map((c) => c.text));
      }
      for (const f of RWD_FIELD_SET.all) {
        texts.push(names.field(f.id) ?? '');
        for (const v of f.values ?? []) texts.push(names.value(f.id, v) ?? '');
      }
      for (const s of texts) {
        expect(s, s).not.toBe('');
        expect(raw(s), s).toBe(false);
      }
    });
});
