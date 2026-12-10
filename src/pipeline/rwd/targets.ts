/**
 * Seed-selection targets of the cohort (spec/rwd-targets.json): each target's value computed
 * from the three layers, and the judgement of one seed. Values are rounded to 0.1 in integer
 * arithmetic, so a comparison cannot depend on the last bit of a division.
 */
import TARGETS_JSON from '../../../spec/rwd-targets.json' with { type: 'json' };
import { isoDays } from './cdm.ts';
import { conceptId } from './design.ts';
import type { RwdData } from './types.ts';

export interface RwdTarget {
  id: string;
  label: string;
  design: number;
  lo: number;
  hi: number;
}
export interface RwdTargetSpec {
  description: string;
  version: number;
  scan: { start: number };
  targets: RwdTarget[];
}
export const RWD_TARGETS = TARGETS_JSON as unknown as RwdTargetSpec;

/** a / b in %, rounded half up to one decimal (integers only). */
export function pct(a: number, b: number): number {
  if (b === 0) return 0;
  return Math.floor((2000 * a + b) / (2 * b)) / 10;
}
/** Median of whole numbers (mean of the middle two, to 0.5). */
export function median(xs: readonly number[]): number {
  const s = xs.slice().sort((a, b) => a - b);
  const n = s.length;
  if (n === 0) return 0;
  return n % 2 ? (s[(n - 1) / 2] as number) : ((s[n / 2 - 1] as number) + (s[n / 2] as number)) / 2;
}

/** Patients with more than 180 days between two consecutive dated CDM records on or after the
 * index date (the long gaps of the design, as the data shows them). */
function longGaps(d: RwdData): number {
  const T = d.cdm.tables;
  const index = new Map<unknown, string>();
  for (const c of T.condition_occurrence)
    if (c['condition_status_concept_id'] === conceptId('OSK-CST-ADVANCED'))
      index.set(c['person_id'], String(c['condition_start_date']));
  const dates = new Map<unknown, string[]>();
  const add = (pid: unknown, v: unknown) => {
    const s = String(v);
    if (s < (index.get(pid) ?? '')) return;
    const l = dates.get(pid);
    if (l) l.push(s);
    else dates.set(pid, [s]);
  };
  for (const r of T.visit_occurrence) add(r['person_id'], r['visit_start_date']);
  for (const r of T.drug_exposure) add(r['person_id'], r['drug_exposure_start_date']);
  for (const r of T.condition_occurrence) add(r['person_id'], r['condition_start_date']);
  for (const r of T.measurement) add(r['person_id'], r['measurement_date']);
  for (const r of T.observation) add(r['person_id'], r['observation_date']);
  for (const r of T.death) add(r['person_id'], r['death_date']);
  let n = 0;
  for (const l of dates.values()) {
    const days = l.map(isoDays).sort((a, b) => a - b);
    if (days.some((x, k) => k > 0 && x - (days[k - 1] as number) > 180)) n += 1;
  }
  return n;
}

export function targetValues(d: RwdData): Record<string, number> {
  const adsl = d.anl.datasets.ADSL;
  const n = adsl.length;
  const of = (ct: string) => adsl.filter((r) => r['CANCTYPE'] === ct);
  const count = (rows: typeof adsl, p: (r: (typeof adsl)[number]) => boolean) =>
    rows.filter(p).length;
  const ages = (ct: string) => of(ct).map((r) => r['AGE'] as number);
  const nsclc = of('NSCLC');
  const tested = nsclc.filter((r) => r['EGFR'] !== 'NOT TESTED');
  const visits = d.src.A.encounter.length + d.src.B.visit.length;
  const distinct =
    new Set(
      d.src.A.encounter.map(
        (r) => `${r['patient_id']}|${r['encounter_date']}|${r['encounter_type']}`,
      ),
    ).size +
    new Set(d.src.B.visit.map((r) => `${r['PatID']}|${r['VisitDate']}|${r['VisitClass']}`)).size;
  const monthOnly =
    d.src.A.diagnosis.filter((r) => /^\d{4}-\d{2}$/.test(String(r['dx_date']))).length +
    d.src.B.problem.filter((r) => /^\d{2}\/\d{4}$/.test(String(r['OnsetDate']))).length;
  return {
    R01: pct(
      count(adsl, (r) => r['SRCSYS'] === 'A'),
      n,
    ),
    R02: pct(
      count(adsl, (r) => r['SEX'] === 'M'),
      n,
    ),
    'R03.NSCLC': median(ages('NSCLC')),
    'R03.BREAST': median(ages('BREAST')),
    'R03.PROSTATE': median(ages('PROSTATE')),
    'R03.RCC': median(ages('RCC')),
    R04: pct(
      count(adsl, (r) => r['STAGEGR'] === null),
      n,
    ),
    R05: pct(
      count(adsl, (r) => r['ECOG'] === null),
      n,
    ),
    R06: pct(
      count(of('RCC'), (r) => r['RISKGR'] === null),
      of('RCC').length,
    ),
    R07: pct(
      count(tested, (r) => r['EGFR'] === 'POSITIVE'),
      tested.length,
    ),
    R08: pct(tested.length, nsclc.length),
    R09: pct(visits - distinct, visits),
    R10: pct(monthOnly, n),
    R11: pct(
      count(adsl, (r) => r['TRTFL'] === 'Y'),
      n,
    ),
    R12: pct(longGaps(d), n),
  };
}

export interface RwdJudgement {
  values: Record<string, number>;
  failed: string[];
  pass: boolean;
}
/** Every target in its interval, and no conformance ERROR (`errors`). */
export function judgeRwd(
  d: RwdData,
  errors: number,
  spec: RwdTargetSpec = RWD_TARGETS,
): RwdJudgement {
  const values = targetValues(d);
  const failed = spec.targets
    .filter((t) => {
      const v = values[t.id];
      return v === undefined || v < t.lo || v > t.hi;
    })
    .map((t) => t.id);
  if (errors > 0) failed.push('conformance');
  return { values, failed, pass: failed.length === 0 };
}
