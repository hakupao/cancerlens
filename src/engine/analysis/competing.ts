/**
 * Inputs derived at run time from the published ADaM data, without new ADaM variables
 * (docs/statistical-methods.md §8.3 and §9): the competing-risk codings CIF-A and CIF-B, and the
 * ORV-BM1 cut-point data. Plain arrays out, for the functions of ../stats/. `competingRisks` and
 * `cutpointRun` run them for a set of subjects (the analysis page's current group).
 */
import type { Row } from '../../pipeline/adam/types.ts';
import { cumulativeIncidence, grayTest, type Cif, type Gray } from '../stats/cif.ts';
import { coxph, type Cox } from '../stats/cox.ts';
import { cutpointAnalysis, type CutRow } from '../stats/cutpoint.ts';
import { logRank, type LogRank } from '../stats/logrank.ts';

export type { Cif, CifRow, Gray } from '../stats/cif.ts';
export type { Cox } from '../stats/cox.ts';
export type { CutRow, CutSide } from '../stats/cutpoint.ts';
export type { LogRank } from '../stats/logrank.ts';

/** The reference arm (TRTP / TRT01P). */
export const CONTROL_ARM = 'Chemotherapy + Biologic';

/** Causes of death in ADSL.DTHCAUS, the choices of CIF-B's cause of interest. */
export const DEATH_CAUSES = ['PROGRESSIVE DISEASE', 'ADVERSE EVENT', 'OTHER'] as const;
export type DeathCause = (typeof DEATH_CAUSES)[number];

export interface CompetingData {
  usubjid: string[];
  /** Days (AVAL). */
  time: number[];
  /** 0 = censored, 1 = the event of interest, 2 = the competing event. */
  status: (0 | 1 | 2)[];
  /** 1 = experimental arm, 0 = reference. */
  arm: (0 | 1)[];
}

/** The experimental arm (TRTP / TRT01P). */
export const EXPERIMENTAL_ARM = 'KVR-3318 + Chemotherapy + Biologic';

/** 0 for the reference arm, 1 for the experimental arm; any other value is an error (a renamed
 * arm must not silently put every subject in one group). */
function armOf(trtp: unknown): 0 | 1 {
  if (trtp === CONTROL_ARM) return 0;
  if (trtp === EXPERIMENTAL_ARM) return 1;
  throw new Error(`unknown arm ${String(trtp)}`);
}

/**
 * CIF-A: progression vs death without documented progression. ADTTE PFS: an event with EVNTDESC
 * DISEASE PROGRESSION is 1, an event with EVNTDESC DEATH is 2, a censoring is 0. Time AVAL.
 */
export function cifA(adtte: readonly Row[]): CompetingData {
  const out: CompetingData = { usubjid: [], time: [], status: [], arm: [] };
  for (const r of adtte) {
    if (r['PARAMCD'] !== 'PFS') continue;
    let s: 0 | 1 | 2 = 0;
    if (r['CNSR'] === 0) {
      if (r['EVNTDESC'] === 'DISEASE PROGRESSION') s = 1;
      else if (r['EVNTDESC'] === 'DEATH') s = 2;
      else
        throw new Error(
          `CIF-A: PFS event ${String(r['EVNTDESC'])} is neither progression nor death`,
        );
    }
    out.usubjid.push(r['USUBJID'] as string);
    out.time.push(r['AVAL'] as number);
    out.status.push(s);
    out.arm.push(armOf(r['TRTP']));
  }
  return out;
}

/**
 * CIF-B: death by cause. ADTTE OS joined with ADSL.DTHCAUS by USUBJID: a death of the chosen cause
 * is 1, a death of any other cause is 2, a censoring is 0. Time AVAL.
 */
export function cifB(
  adtte: readonly Row[],
  adsl: readonly Row[],
  cause: DeathCause = 'PROGRESSIVE DISEASE',
): CompetingData {
  const dthcaus = new Map<unknown, unknown>(adsl.map((r) => [r['USUBJID'], r['DTHCAUS']]));
  const out: CompetingData = { usubjid: [], time: [], status: [], arm: [] };
  for (const r of adtte) {
    if (r['PARAMCD'] !== 'OS') continue;
    let s: 0 | 1 | 2 = 0;
    if (r['CNSR'] === 0) {
      const c = dthcaus.get(r['USUBJID']);
      if (typeof c !== 'string')
        throw new Error(`CIF-B: death of ${String(r['USUBJID'])} without a cause`);
      s = c === cause ? 1 : 2;
    }
    out.usubjid.push(r['USUBJID'] as string);
    out.time.push(r['AVAL'] as number);
    out.status.push(s);
    out.arm.push(armOf(r['TRTP']));
  }
  return out;
}

export interface CutpointData {
  usubjid: string[];
  /** ADSL.ORVBM1BL, U/mL. */
  value: number[];
  time: number[];
  event: (0 | 1)[];
  arm: (0 | 1)[];
}

/**
 * The cut-point data: ITT subjects (ADSL.ITTFL = Y) with an ORV-BM1 value, their PFS (ADTTE, event
 * = CNSR 0) and arm (TRT01P), in ADSL order.
 */
export function cutpointData(
  adtte: readonly Row[],
  adsl: readonly Row[],
  paramcd = 'PFS',
): CutpointData {
  const tte = new Map<unknown, Row>();
  for (const r of adtte) if (r['PARAMCD'] === paramcd) tte.set(r['USUBJID'], r);
  const out: CutpointData = { usubjid: [], value: [], time: [], event: [], arm: [] };
  for (const s of adsl) {
    const v = s['ORVBM1BL'];
    if (s['ITTFL'] !== 'Y' || typeof v !== 'number') continue;
    const r = tte.get(s['USUBJID']);
    if (!r) throw new Error(`no ${paramcd} record for ${String(s['USUBJID'])}`);
    out.usubjid.push(s['USUBJID'] as string);
    out.value.push(v);
    out.time.push(r['AVAL'] as number);
    out.event.push(r['CNSR'] === 0 ? 1 : 0);
    out.arm.push(armOf(s['TRT01P']));
  }
  return out;
}

/** One stratum label per subject: the three randomization factors of ADSL (as `tte`). */
function strataOf(adsl: readonly Row[], usubjid: readonly string[]): string[] {
  const of = new Map<unknown, string>(
    adsl.map((r) => [r['USUBJID'], JSON.stringify([r['STRAT1R'], r['STRAT2R'], r['STRAT3R']])]),
  );
  return usubjid.map((u) => of.get(u) ?? 'null');
}

const ofSubjects = (rows: readonly Row[], subjects: ReadonlySet<string>) =>
  rows.filter((r) => subjects.has(r['USUBJID'] as string));

export interface CompetingArm {
  /** The planned arm (TRTP). */
  key: string;
  cif: Cif;
}

export interface CompetingResult {
  /** Subjects with a record of the parameter (PFS for CIF-A, OS for CIF-B). */
  n: number;
  /** Events of the cause of interest, and competing events, in both arms. */
  events: number;
  competing: number;
  /** The experimental arm, then the reference (an arm without subjects has n = 0). */
  arms: CompetingArm[];
  /** Gray's test of the cause of interest, stratified by the randomization factors; null
   * without subjects. */
  gray: Gray | null;
}

/**
 * CIF-A (`cause` null) or CIF-B (the cause of interest) of the given subjects: the cumulative
 * incidence per planned arm and Gray's test stratified by STRAT1R x STRAT2R x STRAT3R, as the
 * `tte` comparison of the arms.
 */
export function competingRisks(
  adtte: readonly Row[],
  adsl: readonly Row[],
  subjects: ReadonlySet<string>,
  cause: DeathCause | null,
): CompetingResult {
  const rows = ofSubjects(adtte, subjects);
  const d = cause === null ? cifA(rows) : cifB(rows, adsl, cause);
  const arms = ([1, 0] as const).map((a): CompetingArm => {
    const idx = d.arm.flatMap((x, i) => (x === a ? [i] : []));
    return {
      key: a === 1 ? EXPERIMENTAL_ARM : CONTROL_ARM,
      cif: cumulativeIncidence(
        idx.map((i) => d.time[i]!),
        idx.map((i) => d.status[i]!),
      ),
    };
  });
  const n = d.time.length;
  return {
    n,
    events: arms.reduce((s, a) => s + a.cif.events, 0),
    competing: arms.reduce((s, a) => s + a.cif.competing, 0),
    arms,
    gray: n === 0 ? null : grayTest(d.time, d.status, d.arm, { strata: strataOf(adsl, d.usubjid) }),
  };
}

export interface CutpointResult {
  /** ITT subjects with a value. */
  n: number;
  /** Of them, in the experimental arm and in the reference. */
  n1: number;
  n0: number;
  events: number;
  /** One row per percentile, in order. */
  rows: CutRow[];
  /** Every subject with a value, unstratified (Efron ties). */
  overall: Cox;
  overallLogRank: LogRank;
}

/** The cut-point analysis (§9) of the given subjects' PFS; null when none has a value. */
export function cutpointRun(
  adtte: readonly Row[],
  adsl: readonly Row[],
  subjects: ReadonlySet<string>,
): CutpointResult | null {
  const d = cutpointData(ofSubjects(adtte, subjects), ofSubjects(adsl, subjects));
  if (d.value.length === 0) return null;
  const n1 = d.arm.reduce<number>((s, a) => s + a, 0);
  return {
    n: d.value.length,
    n1,
    n0: d.value.length - n1,
    events: d.event.reduce<number>((s, e) => s + e, 0),
    rows: cutpointAnalysis(d.value, d.time, d.event, d.arm),
    overall: coxph(d.time, d.event, d.arm),
    overallLogRank: logRank(d.time, d.event, d.arm),
  };
}
