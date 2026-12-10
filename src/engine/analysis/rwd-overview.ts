/**
 * The OSKELAN-RW cohort overview's numbers (Step 44a), from its analysis datasets (ANL) for the
 * cohort's current group (Step 44c: the group built on the cohort's search page). Pure: no text, no DOM; every count and
 * estimate the cohort's overview page shows is a field of `RwdOverview`, and its builders
 * (`src/ui/rwd/overviewBuild.ts`) only format them. The statistics are the engine's own (`engine/stats`):
 * Kaplan–Meier with its Brookmeyer–Crowley median interval, the reverse Kaplan–Meier for the
 * follow-up.
 *
 * Not shown, by design: metastasis sites and their number (the overview gives no site table and
 * no survival by the number of sites), and survival by the number of treatment lines received
 * (`docs/rwd-data-spec.md` §9).
 */
import { atRisk, kaplanMeier, kmMedian, type KmQuantile } from '../stats/km.ts';
import { DAYS_PER_MONTH, type Excluded, type KmCurve } from './types.ts';
import type { RwdAnl } from '../../pipeline/rwd/analysis.ts';

/** The four cancers, in the order of every chart and table (the colours follow it). */
export const CANCERS = ['NSCLC', 'BREAST', 'PROSTATE', 'RCC'] as const;
export type Cancer = (typeof CANCERS)[number];

/** Index years of the cohort (`docs/rwd-data-spec.md` §1). */
export const INDEX_YEARS = [2017, 2018, 2019, 2020, 2021, 2022, 2023] as const;

/** The numbers at risk are given every 12 months (the cohort follows patients up to 8.5 years). */
export const RISK_STEP_MONTHS = 12;

/** A curve is drawn while at least this many of its patients are still followed: beyond, one
 * death moves it by a tenth or more (a curve of 2 patients falls to 0% with the last death, and
 * would read as the worst). The numbers at risk, the median and its interval use every patient. */
export const KM_MIN_AT_RISK = 10;

/** rwOS by cancer in the shape the KM chart builder reads (`src/ui/charts/build/km.ts`
 * `KmInput`): the trial's `km` result without its population, which the cohort does not have. */
export interface RwdKm {
  type: 'km';
  param: 'RWOS';
  by: 'CANCTYPE';
  reverse: false;
  /** Patients of the cohort (`base`) and of the group (`count`). */
  group: { base: number; count: number };
  /** The cancers in their fixed order: each curve's colour and line type are its cancer's, in
   * every group (a cancer without patients in the group keeps its place). */
  levels: readonly Cancer[];
  excluded: Excluded;
  riskTimes: number[];
  /** The curves, each cut where fewer than KM_MIN_AT_RISK patients are still followed. */
  curves: KmCurve[];
}

/** Variables of the completeness matrix, in its order: those of every cancer, then each cancer's
 * own markers (null in the other cancers' cells: not applicable, never 0%). */
export const COMPLETENESS = [
  'stage',
  'ecog',
  'smoking',
  'initDate',
  'birthDate',
  'egfrAlk',
  'pdl1',
  'receptor',
  'hormone',
  'hrr',
  'riskGroup',
] as const;
export type CompletenessKey = (typeof COMPLETENESS)[number];

/** The ADSL variable each row reads (the ⓘ and the Inspector). */
export const COMPLETENESS_FIELDS: Record<CompletenessKey, string> = {
  stage: 'ADSL.STAGEGR',
  ecog: 'ADSL.ECOG',
  smoking: 'ADSL.SMOKE',
  initDate: 'ADSL.INITDTF',
  birthDate: 'ADSL.AGEIMPFL',
  egfrAlk: 'ADSL.EGFR',
  pdl1: 'ADSL.PDL1',
  receptor: 'ADSL.RECEPTOR',
  hormone: 'ADSL.HORMONE',
  hrr: 'ADSL.HRR',
  riskGroup: 'ADSL.RISKGR',
};

type Row = RwdAnl['datasets']['ADSL'][number];

/** The cancer a marker row belongs to; the other rows apply to every cancer. */
export const COMPLETENESS_ONLY: Partial<Record<CompletenessKey, Cancer>> = {
  egfrAlk: 'NSCLC',
  pdl1: 'NSCLC',
  receptor: 'BREAST',
  hormone: 'PROSTATE',
  hrr: 'PROSTATE',
  riskGroup: 'RCC',
};

/** Whether a patient's value is recorded. A marker "NOT TESTED" is not recorded (never the same as
 * negative); a date or birth date imputed from the month or the year is not known to the day. EGFR
 * and ALK come from one sample, so one row stands for both. */
const RECORDED: Record<CompletenessKey, (r: Row) => boolean> = {
  stage: (r) => r['STAGEGR'] !== null,
  ecog: (r) => r['ECOG'] !== null,
  smoking: (r) => r['SMOKE'] !== null,
  initDate: (r) => r['INITDTF'] === null,
  birthDate: (r) => r['AGEIMPFL'] === 'N',
  egfrAlk: (r) => r['EGFR'] !== null && r['EGFR'] !== 'NOT TESTED',
  pdl1: (r) => r['PDL1'] !== null && r['PDL1'] !== 'NOT TESTED',
  receptor: (r) => r['RECEPTOR'] !== null && r['RECEPTOR'] !== 'NOT TESTED',
  hormone: (r) => r['HORMONE'] !== null,
  hrr: (r) => r['HRR'] !== null && r['HRR'] !== 'NOT TESTED',
  riskGroup: (r) => r['RISKGR'] !== null,
};

const num = (r: Row, k: string) => r[k] as number;
const str = (r: Row, k: string) => r[k] as string;

export interface Completeness {
  recorded: number;
  of: number;
}

export interface CancerSurvival {
  cancer: Cancer;
  n: number;
  /** Recorded deaths. */
  events: number;
  median: KmQuantile;
}

export interface RwdOverview {
  /** Patients of the group. */
  n: number;
  /** Cancers with at least one patient. */
  cancers: number;
  /** Median follow-up: the reverse Kaplan–Meier median of rwOS (days; null when not reached). */
  followUp: KmQuantile;
  /** Recorded deaths (ADSL DTHFL = Y). */
  deaths: number;
  /** Patients with two or more derived treatment lines (ADSL NLOT ≥ 2), of every patient. */
  twoLines: number;
  byCancer: { cancer: Cancer; n: number }[];
  /** Patients per index year, every year of the window, in all and per cancer (CANCERS order). */
  byYear: { year: number; n: number; cancers: number[] }[];
  /** rwOS Kaplan–Meier curves by cancer (the chart builder's input). */
  km: RwdKm;
  /** One row per cancer: rwOS patients, recorded deaths, median and its interval. */
  survival: CancerSurvival[];
  /** Completeness per variable and cancer; null where the variable does not apply. */
  completeness: { key: CompletenessKey; cells: (Completeness | null)[] }[];
  /** ADSL and ADTTE rows read. */
  rows: { adsl: number; rwos: number };
}

const isCancer = (c: string): c is Cancer => (CANCERS as readonly string[]).includes(c);

/** The overview of the patients in `subjects` (every ADSL patient when null). */
export function overview(anl: RwdAnl, subjects: ReadonlySet<string> | null = null): RwdOverview {
  const adsl = anl.datasets.ADSL.filter((r) => !subjects || subjects.has(str(r, 'USUBJID')));
  const ids = new Set(adsl.map((r) => str(r, 'USUBJID')));
  const rwos = anl.datasets.ADTTE.filter(
    (r) => r['PARAMCD'] === 'RWOS' && ids.has(str(r, 'USUBJID')),
  );

  const byCancer = CANCERS.map((cancer) => ({
    cancer,
    n: adsl.filter((r) => r['CANCTYPE'] === cancer).length,
  }));
  const byYear = INDEX_YEARS.map((year) => {
    const of = adsl.filter((r) => r['INDEXYR'] === year);
    return {
      year,
      n: of.length,
      cancers: CANCERS.map((c) => of.filter((r) => r['CANCTYPE'] === c).length),
    };
  });

  // rwOS per cancer; the numbers at risk every 12 months through the last time
  let last = 0;
  for (const r of rwos) last = Math.max(last, num(r, 'AVAL'));
  const step = RISK_STEP_MONTHS * DAYS_PER_MONTH;
  const riskTimes: number[] = [];
  for (let k = 0; k * step <= last; k++) riskTimes.push(k * step);
  const curves = CANCERS.map((cancer) => {
    const recs = rwos.filter((r) => r['CANCTYPE'] === cancer);
    const km = kaplanMeier(
      recs.map((r) => num(r, 'AVAL')),
      recs.map((r) => 1 - num(r, 'CNSR')),
    );
    return {
      key: cancer,
      missing: false,
      n: km.n,
      events: km.events,
      median: kmMedian(km),
      // the curve stops at its last time with KM_MIN_AT_RISK or more still followed
      rows: km.rows.filter((r) => r.nRisk >= KM_MIN_AT_RISK),
      atRisk: atRisk(km, riskTimes),
    };
  });
  const km: RwdKm = {
    type: 'km',
    group: { base: anl.datasets.ADSL.length, count: adsl.length },
    param: 'RWOS',
    by: 'CANCTYPE',
    levels: CANCERS,
    reverse: false,
    excluded: { noRecord: adsl.length - rwos.length, invalid: 0 },
    riskTimes,
    curves,
  };

  // the follow-up: time to the last record, death being the censoring (reverse Kaplan–Meier)
  const followUp = kmMedian(
    kaplanMeier(
      rwos.map((r) => num(r, 'AVAL')),
      rwos.map((r) => num(r, 'CNSR')),
    ),
  );

  return {
    n: adsl.length,
    cancers: new Set(adsl.map((r) => str(r, 'CANCTYPE')).filter(isCancer)).size,
    followUp,
    deaths: adsl.filter((r) => r['DTHFL'] === 'Y').length,
    twoLines: adsl.filter((r) => num(r, 'NLOT') >= 2).length,
    byCancer,
    byYear,
    km,
    survival: curves.map((c) => ({
      cancer: c.key,
      n: c.n,
      events: c.events,
      median: c.median,
    })),
    completeness: COMPLETENESS.map((key) => ({
      key,
      cells: CANCERS.map((cancer) => {
        const only = COMPLETENESS_ONLY[key];
        if (only && only !== cancer) return null;
        const of = adsl.filter((r) => r['CANCTYPE'] === cancer);
        return { recorded: of.filter(RECORDED[key]).length, of: of.length };
      }),
    })),
    rows: { adsl: adsl.length, rwos: rwos.length },
  };
}
