import { createTranslator } from 'next-intl';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../../i18n/en.json';
import ja from '../../i18n/ja.json';
import zh from '../../i18n/zh.json';
import { RWD_SPEC } from '../../pipeline/rwd/design.ts';
import { coxph } from '../../engine/stats/cox.ts';
import { kaplanMeier } from '../../engine/stats/km.ts';
import { RWD_FIELDS } from '../../engine/rwd-fields.ts';
import {
  causeOf,
  endpoints,
  SPLIT_FIELDS,
  SPLIT_MAX_LEVELS,
  splitChoices,
} from '../../engine/analysis/rwd-endpoints.ts';
import { KM_MIN_AT_RISK } from '../../engine/analysis/rwd-overview.ts';
import { RWD_PUBLISHED_SEED, runRwd, type RwdAnl } from '../../pipeline/rwd/index.ts';
import type { Ctx } from '../charts/build/types.ts';
import { makeFormat, type Locale } from '../charts/format.ts';
import { makeLabels } from '../charts/labels.ts';
import { namePalette } from '../charts/tokens.ts';
import { rwdLineage, type RwdSpecPart } from '../inspector/cohortLineage.ts';
import { cifView, grayText, hrTable, kmEndpointView } from './endpointsBuild.ts';
import type { RwdT } from './overviewBuild.ts';

/**
 * The cohort's real-world endpoints (Step 44d) on the published cohort: the model against plain
 * counts and the engine's own statistics, the split rules (baseline fields only, a marker's
 * cancer, one level, too many levels, exactly two for the hazard ratio), the competing-risk
 * coding, and the words of the views in three languages; the Inspector's cohort lineage.
 */
let anl: RwdAnl;
beforeAll(() => {
  anl = runRwd(RWD_PUBLISHED_SEED).anl;
});
const adsl = () => anl.datasets.ADSL;
const tte = (p: string) => anl.datasets.ADTTE.filter((r) => r['PARAMCD'] === p);
const ids = (pred: (r: Record<string, unknown>) => boolean) =>
  new Set(
    adsl()
      .filter(pred)
      .map((r) => r['USUBJID'] as string),
  );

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
function kit(locale: Locale): { t: RwdT; ctx: Ctx } {
  const t = translator(locale, 'rwd');
  const tc = translator(locale, 'chart');
  const rwd = MESSAGES[locale].rwd;
  const labels = makeLabels(
    { fields: rwd.fields, values: rwd.values as Record<string, unknown> },
    tc,
    makeFormat(locale, tc('nr')),
  );
  return {
    t,
    ctx: { palette: namePalette(), labels, mode: 'light', width: 900, labelWidth: 150 },
  };
}

describe('the fields the curves can be split by', () => {
  it('are the registry’s baseline fields with listed values: never lines, deaths or sites', () => {
    const ids = SPLIT_FIELDS.map((f) => f.id);
    expect(ids).toEqual(
      RWD_FIELDS.fields
        .filter((f) => (f.kind === 'category' || f.kind === 'ordinal') && !f.open)
        .map((f) => f.id),
    );
    for (const no of ['ADSL.NLOT', 'ADSL.DTHFL', 'ADSL.NMETS', 'ADSL.LOT1REG', 'ADSL.USUBJID'])
      expect(ids).not.toContain(no);
    expect(SPLIT_FIELDS.find((f) => f.id === 'ADSL.EGFR')?.cancer).toBe('NSCLC');
    expect(SPLIT_FIELDS.find((f) => f.id === 'ADSL.SEX')?.cancer).toBeNull();
  });
  it('a field with more levels than the chart tells apart is counted as such', () => {
    const c = new Map(splitChoices(anl, null).map((x) => [x.id, x.levels]));
    expect(c.get('ADSL.HISTOL')).toBe(10);
    expect(c.get('ADSL.HISTOL')).toBeGreaterThan(SPLIT_MAX_LEVELS);
    expect(c.get('ADSL.SEX')).toBe(2);
    // in a group of lung cancer only, the histology has three levels
    const nsclc = ids((r) => r['CANCTYPE'] === 'NSCLC');
    expect(new Map(splitChoices(anl, nsclc).map((x) => [x.id, x.levels])).get('ADSL.HISTOL')).toBe(
      3,
    );
  });
});

describe('the endpoints of every patient, against plain counts', () => {
  it('rwOS: every patient, the recorded deaths', () => {
    const e = endpoints(anl, null, null);
    expect(e.split.status).toBe('none');
    expect(e.rwos.curves).toHaveLength(1);
    expect(e.rwos.curves[0]!.n).toBe(2600);
    expect(e.rwos.curves[0]!.events).toBe(tte('RWOS').filter((r) => r['CNSR'] === 0).length);
    expect(e.rwos.curves[0]!.events).toBe(adsl().filter((r) => r['DTHFL'] === 'Y').length);
    // the curve stops where fewer than KM_MIN_AT_RISK are followed
    expect(e.rwos.curves[0]!.rows.every((r) => r.nRisk >= KM_MIN_AT_RISK)).toBe(true);
  });
  it('rwTTNT: the patients with a first line; its events are the next lines and the deaths', () => {
    const e = endpoints(anl, null, null);
    const withLine = adsl().filter((r) => (r['NLOT'] as number) >= 1).length;
    expect(e.rwttnt.curves[0]!.n).toBe(withLine);
    expect(e.cif.n).toBe(withLine);
    expect(e.rwttnt.curves[0]!.events).toBe(e.cif.nextLine + e.cif.death);
    expect(e.cif.nextLine + e.cif.death + e.cif.censored).toBe(e.cif.n);
    expect(e.cif.nextLine).toBe(tte('RWTTNT').filter((r) => r['EVNTDESC'] === 'NEXT LINE').length);
  });
  it('the two cumulative incidences add up to one minus the rwTTNT Kaplan–Meier curve', () => {
    const e = endpoints(anl, null, null);
    const recs = tte('RWTTNT');
    const km = kaplanMeier(
      recs.map((r) => r['AVAL'] as number),
      recs.map((r) => 1 - (r['CNSR'] as number)),
    );
    const { nextLine, death } = e.cif.levels[0]!;
    const at = (rows: { t: number; cif: number }[], t: number) =>
      rows.filter((r) => r.t <= t).at(-1)?.cif ?? 0;
    for (const row of km.rows.filter((_, i) => i % 50 === 0))
      expect(at(nextLine.rows, row.t) + at(death.rows, row.t)).toBeCloseTo(1 - row.surv, 10);
  });
  it('the competing-risk coding refuses an event it does not know', () => {
    expect(causeOf({ CNSR: 1, EVNTDESC: 'LAST RECORD' })).toBe(0);
    expect(causeOf({ CNSR: 0, EVNTDESC: 'NEXT LINE' })).toBe(1);
    expect(causeOf({ CNSR: 0, EVNTDESC: 'RECORDED DEATH' })).toBe(2);
    expect(() => causeOf({ CNSR: 0, EVNTDESC: 'DISCONTINUATION' })).toThrow(/neither/);
  });
});

describe('splits', () => {
  it('two levels: one curve each, Gray’s test, and the hazard ratio of the second against the first', () => {
    const e = endpoints(anl, null, 'ADSL.SEX');
    expect(e.split.status).toBe('ok');
    expect(e.split.levels.map((l) => l.key)).toEqual(['F', 'M']);
    expect(e.rwos.curves.map((c) => c.n)).toEqual([
      adsl().filter((r) => r['SEX'] === 'F').length,
      adsl().filter((r) => r['SEX'] === 'M').length,
    ]);
    expect(e.cif.gray?.nextLine.status).toBe('ok');
    expect(e.hr?.reference.key).toBe('F');
    expect(e.hr?.other.key).toBe('M');
    // the same as the engine's Cox model on the indicator M = 1
    const sex = new Map(adsl().map((r) => [r['USUBJID'], r['SEX']]));
    const recs = tte('RWOS');
    const direct = coxph(
      recs.map((r) => r['AVAL'] as number),
      recs.map((r) => 1 - (r['CNSR'] as number)),
      recs.map((r) => (sex.get(r['USUBJID']) === 'M' ? 1 : 0)),
    );
    expect(e.hr?.rwos.hr).toBe(direct.hr);
    expect(e.hr?.rwos.status).toBe('ok');
  });
  it('a marker keeps its cancer’s patients only; three levels: no hazard ratio', () => {
    const e = endpoints(anl, null, 'ADSL.EGFR');
    expect(e.scope).toBe('NSCLC');
    expect(e.n).toBe(adsl().filter((r) => r['CANCTYPE'] === 'NSCLC').length);
    expect(e.outOfScope).toBe(2600 - e.n);
    expect(e.split.levels.map((l) => l.key)).toEqual(['POSITIVE', 'NEGATIVE', 'NOT TESTED']);
    expect(e.hr).toBeNull();
    expect(e.cif.gray).not.toBeNull();
  });
  it('a missing value is a level of its own, last', () => {
    const e = endpoints(anl, null, 'ADSL.RISKGR');
    expect(e.split.levels.at(-1)).toMatchObject({ key: null, missing: true });
    expect(e.rwos.curves.at(-1)?.missing).toBe(true);
  });
  it('too many levels: one curve of every patient, no test, no ratio', () => {
    const e = endpoints(anl, null, 'ADSL.HISTOL');
    expect(e.split.status).toBe('too-many');
    expect(e.rwos.by).toBeNull();
    expect(e.rwos.curves).toHaveLength(1);
    expect(e.cif.gray).toBeNull();
    expect(e.hr).toBeNull();
  });
  it('one level in the group: the incidence of both events, as not split; Gray says why not', () => {
    const { t, ctx } = kit('en');
    const e = endpoints(
      anl,
      ids((r) => r['SEX'] === 'F'),
      'ADSL.SEX',
    );
    for (const cause of ['nextLine', 'death'] as const) {
      const c = cifView(e, cause, t, ctx);
      expect(c.legend.map((l) => l.label)).toEqual([
        'Next treatment line',
        'Death before a next line',
      ]);
      expect(c.gray).toBe('Gray’s test: one level only, so there is nothing to compare.');
      expect(c.confound).toBeNull();
    }
  });
  it('two levels, one of them not recorded: no ratio, and the page can say why', () => {
    const e = endpoints(
      anl,
      ids((r) => r['CANCTYPE'] === 'RCC' && (r['RISKGR'] === 'POOR' || r['RISKGR'] === null)),
      'ADSL.RISKGR',
    );
    expect(e.split.status).toBe('ok');
    expect(e.split.levels.map((l) => l.key)).toEqual(['POOR', null]);
    expect(e.hr).toBeNull();
    expect(e.hrMissingLevel).toBe(true);
    expect(endpoints(anl, null, 'ADSL.SEX').hrMissingLevel).toBe(false);
  });
  it('the incidence axis ends with the longest curve drawn; sex and cancer name their confounding', () => {
    const { t, ctx } = kit('en');
    const e = endpoints(anl, null, 'ADSL.EGFR');
    const c = cifView(e, 'nextLine', t, ctx);
    const last = Math.max(
      ...e.cif.levels.flatMap((l) =>
        l.nextLine.rows.filter((r) => r.nRisk >= KM_MIN_AT_RISK).map((r) => r.t),
      ),
    );
    const xMax = (c.option as { xAxis: { max: number } }).xAxis.max;
    expect(xMax).toBeCloseTo(last / 30.4375 + 0.5, 6);
    expect(xMax).toBeLessThan(e.cif.last / 30.4375);
    expect(c.confound).toBeNull();
    expect(cifView(endpoints(anl, null, 'ADSL.SEX'), 'nextLine', t, ctx).confound).toMatch(
      /cannot be put down to sex/,
    );
    expect(cifView(endpoints(anl, null, 'ADSL.CANCTYPE'), 'death', t, ctx).confound).toMatch(
      /cannot be put down to the cancer alone/,
    );
  });
  it('the KM charts name the median at the right end of the 50% line', () => {
    const { t, ctx } = kit('en');
    const v = kmEndpointView(endpoints(anl, null, null), 'rwttnt', t, ctx);
    const series = (
      v.option as { series: { type: string; data: { label?: { position: string } }[] }[] }
    ).series;
    const label = series
      .flatMap((x) => x.data)
      .find((d) => d.label?.position === 'insideBottomRight');
    expect(label).toBeDefined();
  });
  it('one level in the group: one curve named by it, nothing compared', () => {
    const e = endpoints(
      anl,
      ids((r) => r['SEX'] === 'F'),
      'ADSL.SEX',
    );
    expect(e.split.status).toBe('one-level');
    expect(e.rwos.by).toBe('ADSL.SEX');
    expect(e.rwos.curves).toHaveLength(1);
    expect(e.cif.gray).toBeNull();
    expect(e.hr).toBeNull();
  });
  it('an empty group, and a marker with no patient of its cancer in the group', () => {
    expect(endpoints(anl, new Set(), null).n).toBe(0);
    const e = endpoints(
      anl,
      ids((r) => r['CANCTYPE'] === 'BREAST'),
      'ADSL.EGFR',
    );
    expect(e.n).toBe(0);
    expect(e.scope).toBe('NSCLC');
  });
});

describe('the views in three languages', () => {
  for (const locale of ['en', 'ja', 'zh'] as const)
    it(`${locale}: every text is in the dictionary, the numbers are the model’s`, () => {
      const { t, ctx } = kit(locale);
      for (const by of [null, 'ADSL.SEX', 'ADSL.EGFR', 'ADSL.HISTOL', 'ADSL.RISKGR']) {
        const e = endpoints(anl, null, by);
        for (const k of ['rwos', 'rwttnt'] as const) {
          const v = kmEndpointView(e, k, t, ctx);
          expect(v.option).not.toBeNull();
          expect(v.table.rows).toHaveLength(e[k].curves.length);
          expect(v.summary).not.toMatch(/endpoints\./);
        }
        for (const cause of ['nextLine', 'death'] as const) {
          const c = cifView(e, cause, t, ctx);
          expect(c.option).not.toBeNull();
          // not split: both causes; split: the chosen cause per level
          expect(c.legend).toHaveLength(e.split.status === 'ok' ? e.cif.levels.length : 2);
          expect(c.gray === null).toBe(e.cif.gray === null);
        }
        const hr = hrTable(e, t, ctx);
        expect(hr === null).toBe(e.hr === null);
      }
      const two = endpoints(anl, null, 'ADSL.SEX');
      const hr = hrTable(two, t, ctx)!;
      expect(hr.rows).toHaveLength(2);
      expect(hr.rows[0]!.cells[2]!.text).toBe(
        `${ctx.labels.fmt.hr(two.hr!.rwos.hr)} (${ctx.labels.fmt.range(two.hr!.rwos.lower, two.hr!.rwos.upper, ctx.labels.fmt.hr)})`,
      );
      expect(grayText(two.cif.gray!.nextLine, t, ctx)).toContain(
        ctx.labels.fmt.p(two.cif.gray!.nextLine.p),
      );
      for (const s of ['one-group', 'no-events', 'singular', 'negative-statistic'])
        expect(t(`endpoints.cif.grayStatus.${s}`)).not.toBe('');
      for (const s of [
        'empty',
        'no-events',
        'constant-covariate',
        'monotone-likelihood',
        'not-converged',
        'out-of-range',
      ])
        expect(t(`endpoints.hr.status.${s}`)).not.toBe('');
    });
  it('the cumulative incidence is drawn while at least KM_MIN_AT_RISK are followed', () => {
    const { t, ctx } = kit('en');
    const e = endpoints(anl, null, null);
    const c = cifView(e, 'nextLine', t, ctx);
    const series = (c.option as { series: { data: [number, number][] }[] }).series;
    for (const [k, cause] of (['nextLine', 'death'] as const).entries()) {
      const cif = e.cif.levels[0]![cause];
      const drawn = cif.rows.filter((r) => r.nRisk >= KM_MIN_AT_RISK);
      // the whole estimate goes on further; the line stops at its last row of 10 or more
      expect(drawn.length).toBeLessThan(cif.rows.length);
      expect(series[k]!.data).toHaveLength(drawn.length + 1);
      expect(series[k]!.data.at(-1)![1]).toBe(drawn.at(-1)!.cif);
    }
    expect(c.notes).toEqual([
      `Each curve stops where fewer than ${KM_MIN_AT_RISK} of its patients are still followed; the numbers at risk go on.`,
    ]);
  });
  it('a level with fewer patients than a curve needs is named under the chart', () => {
    const { t, ctx } = kit('en');
    // the men among the breast cancer patients: 5 of them
    const e = endpoints(
      anl,
      ids((r) => r['CANCTYPE'] === 'BREAST'),
      'ADSL.SEX',
    );
    const men = e.rwos.curves.find((c) => c.key === 'M')!;
    expect(men.n).toBeLessThan(KM_MIN_AT_RISK);
    expect(men.rows).toEqual([]);
    const v = kmEndpointView(e, 'rwos', t, ctx);
    expect(v.notes).toContain(
      `Male: fewer than ${KM_MIN_AT_RISK} patients at the start, so no curve is drawn; the table view has their numbers.`,
    );
    // two levels still: the ratio is estimated or its status said, never a silent blank
    expect(e.hr).not.toBeNull();
    // the cumulative incidence stops as the KM curves: no line for the men, a note
    const c = cifView(e, 'nextLine', t, ctx);
    const series = (c.option as { series: { name: string; data: unknown[] }[] }).series;
    expect(series.find((x) => x.name === 'Male')!.data).toEqual([[0, 0]]);
    expect(c.notes).toContain(
      `Male: fewer than ${KM_MIN_AT_RISK} patients at the start, so no curve is drawn; the table view has their numbers.`,
    );
  });
});

describe('the Inspector’s cohort lineage (spec/rwd.json only)', () => {
  const spec = RWD_SPEC as unknown as RwdSpecPart;
  it('an analysis variable: its dataset and label', () => {
    expect(rwdLineage('ADTTE.AVAL', spec)).toEqual({
      kind: 'anl',
      field: 'ADTTE.AVAL',
      dataset: 'ADTTE',
      label: 'Analysis Value (days)',
      type: 'Num',
    });
  });
  it('a CDM column: the mapping rules of its table', () => {
    const n = rwdLineage('visit_occurrence.visit_start_date', spec);
    expect(n.kind).toBe('cdm');
    expect(n.kind === 'cdm' && n.rules.map((r) => r.id)).toEqual(['M04']);
    const p = rwdLineage('person.year_of_birth', spec);
    expect(p.kind === 'cdm' && p.rules.map((r) => r.id)).toEqual(['M01', 'M02']);
  });
  it('a trial variable the cohort does not have is not traced', () => {
    expect(rwdLineage('ADSL.TRT01P', spec).kind).toBe('unknown');
    expect(rwdLineage('ADTTE.TRTP', spec).kind).toBe('unknown');
  });
});
