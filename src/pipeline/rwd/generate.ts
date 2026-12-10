/**
 * OSKELAN-RW generator: N patients who already meet the entry rule (docs/rwd-data-spec.md §2),
 * drawn as a latent history first (diagnosis, markers, outcome, treatment lines, visits), then
 * written out as the two hospital systems' exports (SRC). Seeded streams only; integer days.
 *
 * Streams: `cohort` (cancer of each patient, system, index date, in patient order) and, per
 * patient i, `pt/i` with the children `demo`, `dx`, `bio`, `out`, `lot`, `enc`, `dq`. A new
 * draw goes into a new labelled stream so the existing ones do not shift.
 */
import { civilFromDays, daysFromCivil, isoDate } from '../generate/dates.ts';
import { Rng, weibullScaleForMedian } from '../generate/rng.ts';
import * as D from './design.ts';
import type { Cancer, Pdl1, Receptor, Risk, Smoking, StageGroup } from './design.ts';

export type System = 'A' | 'B';
export type VisitType = 'OP' | 'TX' | 'IP';
export type TestName = 'EGFR' | 'ALK' | 'PDL1' | 'RECEPTOR' | 'HRR' | 'HORMONE';

export interface LatentLine {
  number: number;
  cls: string;
  start: number;
  /** Last day the line could give a cycle (the planned stop, cut at the end of records). */
  stop: number;
}

/** One patient's latent history. Not part of any layer; kept for tests and audits. */
export interface LatentPatient {
  i: number;
  system: System;
  sourceId: string;
  cancer: Cancer;
  sex: 'M' | 'F';
  birth: number;
  age: number;
  smoking: Smoking;
  stage: StageGroup;
  substage: string;
  initialDx: number;
  initialMonthOnly: boolean;
  index: number;
  histology: string;
  metastases: string[];
  tests: { test: TestName; day: number; result: string }[];
  /** Treatment / survival subgroup (NSCLC EGFR / ALK / PDL1HI / OTHER, receptor, hormone, risk). */
  subgroup: string;
  hrrAltered: boolean;
  risk: Risk | null;
  ecog: number | null;
  /** True death day (null: alive at cut-off or transferred out first). */
  death: number | null;
  deathRecorded: boolean;
  transfer: number | null;
  /** Last day on which a record can exist. */
  end: number;
  gap: readonly [number, number] | null;
  lines: LatentLine[];
  visits: { day: number; type: VisitType; duplicate: boolean }[];
  admins: { day: number; code: string; dose: number; line: number }[];
}

type Row = Record<string, string | number>;
export interface RwdSrc {
  meta: {
    STUDYID: string;
    seed: number;
    n: number;
    generatorVersion: number;
    specVersion: number;
    DCUTDT: string;
    systems: Record<System, string>;
  };
  A: Record<'patient' | 'encounter' | 'diagnosis' | 'biomarker' | 'med_admin' | 'death', Row[]>;
  B: Record<'pat' | 'visit' | 'problem' | 'lab_test' | 'drug_given' | 'deceased', Row[]>;
}

export interface RwdGenerateOptions {
  /** Number of patients (default RWD_N); smaller runs are for tests. */
  n?: number;
}

const between = (r: Rng, [lo, hi]: readonly [number, number]) => r.int(lo, hi);
const weighted = <T>(r: Rng, items: readonly (readonly [T, number])[]) => r.weighted(items);

/** The same calendar day `years` earlier (29 February falls back to the 28th). */
function yearsBefore(day: number, years: number): number {
  const c = civilFromDays(day);
  return daysFromCivil(c.y - years, c.m, c.m === 2 && c.d === 29 ? 28 : c.d);
}

function cancerOrder(cohort: Rng, n: number): Cancer[] {
  const out: Cancer[] = [];
  for (const c of D.CANCERS) {
    const k = Math.round((n * D.CANCER_SHARE[c]) / 100);
    for (let j = 0; j < k; j += 1) out.push(c);
  }
  while (out.length < n) out.push('NSCLC');
  return cohort.shuffle(out.slice(0, n));
}

function rateFor(year: number, [a, b]: readonly [number, number]): number {
  return a + ((b - a) * Math.min(6, Math.max(0, year - 2017))) / 6;
}

function firstLineClass(r: Rng, cancer: Cancer, sub: string): string {
  const F = D.FIRST_LINE_CHOICE;
  switch (cancer) {
    case 'NSCLC':
      return weighted(r, F.NSCLC[sub as keyof typeof F.NSCLC]);
    case 'BREAST':
      return weighted(r, F.BREAST[sub as keyof typeof F.BREAST]);
    case 'PROSTATE':
      return weighted(r, F.PROSTATE[sub as keyof typeof F.PROSTATE]);
    case 'RCC':
      return weighted(r, sub === 'GOOD' ? F.RCC.GOOD : F.RCC.OTHER);
  }
}

function laterPool(cancer: Cancer, sub: string, hrr: boolean) {
  const L = D.LATER_LINE_CHOICE;
  switch (cancer) {
    case 'NSCLC':
      return sub === 'EGFR' || sub === 'ALK' ? L.NSCLC.DRIVER : L.NSCLC.OTHER;
    case 'BREAST':
      return L.BREAST[sub as keyof typeof L.BREAST];
    case 'PROSTATE':
      return hrr ? L.PROSTATE.HRR : L.PROSTATE.OTHER;
    case 'RCC':
      return L.RCC.ALL;
  }
}

function osMedian(cancer: Cancer, sub: string): number {
  const M = D.OS_MEDIAN;
  switch (cancer) {
    case 'NSCLC':
      return sub === 'EGFR' || sub === 'ALK' ? M.NSCLC.driver : M.NSCLC.other;
    case 'BREAST':
      return M.BREAST[sub as Receptor];
    case 'PROSTATE':
      return M.PROSTATE[sub as 'HS' | 'CR'];
    case 'RCC':
      return M.RCC[(sub === 'GOOD' || sub === 'POOR' ? sub : 'INTER') as Risk];
  }
}

function simulatePatient(
  root: Rng,
  i: number,
  cancer: Cancer,
  system: System,
  sourceId: string,
  index: number,
): LatentPatient {
  const p = root.fork(`pt/${i}`);
  const demo = p.fork('demo');
  const dx = p.fork('dx');
  const bio = p.fork('bio');
  const out = p.fork('out');
  const lot = p.fork('lot');
  const enc = p.fork('enc');
  const dq = p.fork('dq');
  const year = civilFromDays(index).y;

  // demographics
  const age = Math.min(
    D.AGE_MAX,
    Math.max(D.AGE_MIN, Math.round(demo.normal(D.AGE_MEDIAN[cancer], D.AGE_SD))),
  );
  const hi = yearsBefore(index, age);
  const lo = yearsBefore(index, age + 1) + 1;
  const birth = demo.int(lo, hi);
  const sex: 'M' | 'F' = demo.chance(D.MALE[cancer]) ? 'M' : 'F';
  const smoking = weighted(demo, D.SMOKING[cancer]);

  // diagnosis
  const stage = weighted(dx, D.STAGE[cancer]);
  let initialDx: number;
  if (stage === 'IV') initialDx = index;
  else if (stage === null) initialDx = dx.chance(D.UNKNOWN_STAGE_SAME_DAY) ? index : -1;
  else if (cancer === 'NSCLC' && stage === 'III' && dx.chance(D.NSCLC_III_UNRESECTABLE))
    initialDx = index;
  else initialDx = -1;
  const recurrence = between(dx, D.RECURRENCE_DAYS);
  if (initialDx < 0) initialDx = index - recurrence;
  const substage = stage === null ? '' : weighted(dx, D.SUBSTAGE);
  const histology = weighted(dx, D.HISTOLOGY[cancer]);
  const metastases = D.METASTASES[cancer].filter(([, pct]) => dx.chance(pct / 100)).map(([m]) => m);

  // markers and subgroup
  const tests: LatentPatient['tests'] = [];
  let subgroup = 'OTHER';
  let hrrAltered = false;
  let risk: Risk | null = null;
  if (cancer === 'NSCLC') {
    const tested = bio.chance(rateFor(year, D.RATE_EGFR_ALK));
    const egfr = bio.chance(D.EGFR_POS[histology] ?? 0);
    const alk = !egfr && bio.chance(D.ALK_POS_GIVEN_EGFR_NEG);
    const day = index + bio.int(0, 28);
    if (tested) {
      tests.push({ test: 'EGFR', day, result: egfr ? 'POS' : 'NEG' });
      tests.push({ test: 'ALK', day, result: alk ? 'POS' : 'NEG' });
      if (egfr) subgroup = 'EGFR';
      else if (alk) subgroup = 'ALK';
    }
    const pdTested = bio.chance(rateFor(year, D.RATE_PDL1));
    const band: Pdl1 = weighted(bio, D.PDL1);
    const pdDay = index + bio.int(0, 28);
    if (pdTested) {
      tests.push({ test: 'PDL1', day: pdDay, result: band });
      if (subgroup === 'OTHER' && band === 'GE50') subgroup = 'PDL1HI';
    }
  } else if (cancer === 'BREAST') {
    const rec: Receptor = weighted(bio, D.RECEPTOR);
    subgroup = rec;
    const day = index + bio.int(-14, 14);
    if (bio.chance(D.RATE_RECEPTOR)) tests.push({ test: 'RECEPTOR', day, result: rec });
  } else if (cancer === 'PROSTATE') {
    subgroup = bio.chance(D.HORMONE_SENSITIVE) ? 'HS' : 'CR';
    tests.push({ test: 'HORMONE', day: index, result: subgroup });
    const tested = bio.chance(rateFor(year, D.RATE_HRR));
    const altered = bio.chance(D.HRR_ALTERED);
    const day = index + bio.int(0, 90);
    if (tested) {
      tests.push({ test: 'HRR', day, result: altered ? 'ALTERED' : 'NOTALT' });
      hrrAltered = altered;
    }
  } else {
    const recorded = bio.chance(D.RISK_RECORDED);
    const r: Risk = weighted(bio, D.RISK);
    if (recorded) risk = r;
    subgroup = risk ?? 'UNRECORDED';
  }
  const ecogMissing = bio.chance(D.ECOG_MISSING);
  const ecogValue = weighted(bio, D.ECOG);
  const ecog = ecogMissing ? null : ecogValue;

  // outcome
  const shape = D.OS_SHAPE[cancer];
  const tDeath =
    index +
    Math.max(
      1,
      Math.round(
        out.weibull(shape, weibullScaleForMedian(osMedian(cancer, subgroup), shape)) * D.MONTH,
      ),
    );
  const tTransfer = index + Math.max(1, Math.round(out.exponential(D.TRANSFER_PER_YEAR / 365.25)));
  const deathRecordedDraw = out.chance(D.DEATH_RECORDED);
  const death = tDeath <= D.RWD_DCUTDT && tDeath <= tTransfer ? tDeath : null;
  const transfer = death === null && tTransfer < D.RWD_DCUTDT ? tTransfer : null;
  const end = death ?? transfer ?? D.RWD_DCUTDT;
  const deathRecorded = death !== null && deathRecordedDraw;

  // treatment lines (planned, cut at the end of records)
  const lines: LatentLine[] = [];
  if (lot.chance(D.FIRST_LINE[cancer])) {
    const used = new Set<string>();
    let start = index + between(lot, D.FIRST_LINE_DELAY);
    for (let n = 1; n <= 4 && start <= end; n += 1) {
      let cls: string | null;
      if (n === 1) cls = firstLineClass(lot, cancer, subgroup);
      else {
        const pool = laterPool(cancer, subgroup, hrrAltered).filter(([c]) => !used.has(c));
        cls = pool.length ? weighted(lot, pool) : null;
      }
      if (cls === null) break;
      used.add(cls);
      const rx = D.regimen(cancer, cls);
      const dur = Math.max(
        rx.cycleDays,
        Math.round(
          lot.weibull(D.LINE_SHAPE, weibullScaleForMedian(rx.medianMonths, D.LINE_SHAPE)) * D.MONTH,
        ),
      );
      const stop = Math.min(start + dur, end);
      lines.push({ number: n, cls, start, stop });
      if (n >= 4 || !lot.chance(D.NEXT_LINE[cancer][n - 1] ?? 0)) break;
      start = stop + between(lot, D.LINE_GAP);
    }
  }

  // visits and administrations
  // long gap: placed inside the patient's follow-up, with records before and after it
  const gapHas = enc.chance(D.LONG_GAP);
  const gapU = enc.next();
  const gapV = enc.next();
  const room = end - index - D.LONG_GAP_AFTER_INDEX - D.LONG_GAP_RETURN;
  let gap: readonly [number, number] | null = null;
  if (gapHas && room >= D.LONG_GAP_LENGTH[0]) {
    const lo = D.LONG_GAP_LENGTH[0];
    const len = lo + Math.floor(gapV * (Math.min(D.LONG_GAP_LENGTH[1], room) - lo + 1));
    const start = index + D.LONG_GAP_AFTER_INDEX + Math.floor(gapU * (room - len + 1));
    gap = [start, start + len - 1];
  }
  const inGap = (d: number) => gap !== null && d >= gap[0] && d <= gap[1];
  const visits: LatentPatient['visits'] = [];
  const admins: LatentPatient['admins'] = [];
  visits.push({ day: index - enc.int(0, D.ENTRY_LOOKBACK), type: 'OP', duplicate: false });
  if (initialDx < index) visits.push({ day: initialDx, type: 'OP', duplicate: false });
  let t = index + enc.int(1, 14);
  const offTreatmentUntil = (limit: number) => {
    while (t < limit && t <= end) {
      if (!inGap(t)) visits.push({ day: t, type: 'OP', duplicate: false });
      t += between(enc, D.OFF_TREATMENT_VISIT);
    }
  };
  for (const ln of lines) {
    offTreatmentUntil(ln.start);
    const rx = D.regimen(cancer, ln.cls);
    let last = ln.start;
    for (let c = ln.start, cycle = 1; c <= ln.stop; c += rx.cycleDays, cycle += 1) {
      const day = cycle === 1 ? c : c + between(enc, D.CYCLE_JITTER);
      const missed = cycle > 1 && enc.chance(D.CYCLE_MISSED);
      const reduced = enc.chance(D.DOSE_REDUCED);
      if (day > end || missed || inGap(day)) continue;
      visits.push({ day, type: 'TX', duplicate: false });
      for (const code of rx.components)
        admins.push({ day, code, dose: reduced ? 80 : 100, line: ln.number });
      last = day;
    }
    t = Math.max(t, last + between(enc, D.LINE_GAP));
  }
  offTreatmentUntil(D.RWD_DCUTDT + 1);
  if (death !== null && deathRecorded) visits.push({ day: death, type: 'IP', duplicate: false });
  visits.sort((a, b) => a.day - b.day || (a.type < b.type ? -1 : a.type > b.type ? 1 : 0));
  const withDuplicates: LatentPatient['visits'] = [];
  for (const v of visits) {
    withDuplicates.push(v);
    if (dq.chance(D.DUPLICATE_VISIT)) withDuplicates.push({ ...v, duplicate: true });
  }
  const initialMonthOnly = dq.chance(D.INITIAL_DX_MONTH_ONLY);

  return {
    i,
    system,
    sourceId,
    cancer,
    sex,
    birth,
    age,
    smoking,
    stage,
    substage,
    initialDx,
    initialMonthOnly,
    index,
    histology,
    metastases,
    tests,
    subgroup,
    hrrAltered,
    risk,
    ecog,
    death,
    deathRecorded,
    transfer,
    end,
    gap,
    lines,
    visits: withDuplicates,
    admins,
  };
}

/** The latent histories of all N patients, in patient order. */
export function simulate(seed: number, options: RwdGenerateOptions = {}): LatentPatient[] {
  const n = options.n ?? D.RWD_N;
  const root = new Rng(seed);
  const cohort = root.fork('cohort');
  const cancers = cancerOrder(cohort, n);
  const out: LatentPatient[] = [];
  const counter: Record<System, number> = { A: 0, B: 0 };
  for (let i = 0; i < n; i += 1) {
    const system: System = cohort.chance(D.SYSTEM_A_SHARE) ? 'A' : 'B';
    const year = cohort.weighted(D.INDEX_YEARS);
    const first = daysFromCivil(year, 1, 1);
    const index = first + cohort.int(0, daysFromCivil(year + 1, 1, 1) - first - 1);
    counter[system] += 1;
    const k = String(counter[system]).padStart(6, '0');
    const sourceId = system === 'A' ? `A-${k}` : `HB${k}`;
    out.push(simulatePatient(root, i, cancers[i] as Cancer, system, sourceId, index));
  }
  return out;
}

// ---------------------------------------------------------------- SRC writers

const pad2 = (n: number) => String(n).padStart(2, '0');
/** System B dates: DD/MM/YYYY (MM/YYYY when only the month is known). */
export function dmy(day: number): string {
  const c = civilFromDays(day);
  return `${pad2(c.d)}/${pad2(c.m)}/${c.y}`;
}
const my = (day: number) => dmy(day).slice(3);
const ym = (day: number) => isoDate(day).slice(0, 7);

const STAGE_B: Record<string, string> = { I: '1', II: '2', III: '3', IV: '4' };
const A_SEX = { M: 'M', F: 'F' };
const B_SEX = { M: 'Male', F: 'Female' };
const A_SMOKE: Record<string, string> = { CURRENT: 'CURRENT', FORMER: 'FORMER', NEVER: 'NEVER' };
const B_SMOKE: Record<string, string> = {
  CURRENT: 'Current smoker',
  FORMER: 'Ex-smoker',
  NEVER: 'Never smoked',
};
const A_RISK: Record<string, string> = { GOOD: 'FAVOURABLE', INTER: 'INTERMEDIATE', POOR: 'POOR' };
const B_RISK: Record<string, string> = { GOOD: 'Good', INTER: 'Intermediate', POOR: 'Poor' };
const A_VISIT: Record<VisitType, string> = { OP: 'OUTPATIENT', TX: 'TREATMENT', IP: 'INPATIENT' };
const B_VISIT: Record<VisitType, string> = { OP: 'Clinic', TX: 'Day unit', IP: 'Ward' };
const A_TEST: Record<TestName, string> = {
  EGFR: 'EGFR',
  ALK: 'ALK',
  PDL1: 'PDL1',
  RECEPTOR: 'RECEPTOR',
  HRR: 'HRR',
  HORMONE: 'HORMONE_STATUS',
};
const B_TEST: Record<TestName, string> = {
  EGFR: 'EGFR mutation',
  ALK: 'ALK fusion',
  PDL1: 'PD-L1 TPS',
  RECEPTOR: 'ER/PR/HER2',
  HRR: 'HRR panel',
  HORMONE: 'Hormone status',
};
const A_RESULT: Record<string, string> = {
  POS: 'POSITIVE',
  NEG: 'NEGATIVE',
  LT1: '<1%',
  '1TO49': '1-49%',
  GE50: '>=50%',
  HRPOS: 'HR+/HER2-',
  HER2POS: 'HER2+',
  TNEG: 'TNBC',
  ALTERED: 'ALTERED',
  NOTALT: 'NOT ALTERED',
  HS: 'SENSITIVE',
  CR: 'RESISTANT',
};
const B_RESULT: Record<string, string> = {
  POS: 'Detected',
  NEG: 'Not detected',
  LT1: 'TPS <1%',
  '1TO49': 'TPS 1-49%',
  GE50: 'TPS >=50%',
  HRPOS: 'HR+ HER2-',
  HER2POS: 'HER2+',
  TNEG: 'Triple negative',
  ALTERED: 'Alteration detected',
  NOTALT: 'No alteration',
  HS: 'Hormone sensitive',
  CR: 'Castration resistant',
};

function routeOf(cancer: Cancer, code: string): string {
  const c = D.RWD_SPEC.cancers[cancer].components.find((x) => x.code === code);
  if (!c) throw new Error(`rwd: no component ${code} for ${cancer}`);
  return c.route;
}

/** Write the latent histories as the two systems' exports. */
export function writeSrc(seed: number, patients: readonly LatentPatient[]): RwdSrc {
  const A: RwdSrc['A'] = {
    patient: [],
    encounter: [],
    diagnosis: [],
    biomarker: [],
    med_admin: [],
    death: [],
  };
  const B: RwdSrc['B'] = {
    pat: [],
    visit: [],
    problem: [],
    lab_test: [],
    drug_given: [],
    deceased: [],
  };
  for (const p of patients) {
    const id = p.sourceId;
    const dxCode = `OSK-DX-${p.cancer}`;
    const visible = p.tests.filter((x) => x.day <= p.end);
    if (p.system === 'A') {
      A.patient.push({
        patient_id: id,
        birth_year: civilFromDays(p.birth).y,
        sex: A_SEX[p.sex],
        smoking_status: p.smoking ? (A_SMOKE[p.smoking] as string) : '',
        ecog_at_dx: p.ecog === null ? '' : String(p.ecog),
        risk_group: p.risk ? (A_RISK[p.risk] as string) : '',
      });
      p.visits.forEach((v, k) =>
        A.encounter.push({
          encounter_id: `${id}-E${k + 1}`,
          patient_id: id,
          encounter_date: isoDate(v.day),
          encounter_type: A_VISIT[v.type],
        }),
      );
      A.diagnosis.push({
        patient_id: id,
        dx_code: dxCode,
        dx_date: p.initialMonthOnly ? ym(p.initialDx) : isoDate(p.initialDx),
        dx_kind: 'INITIAL',
        stage: p.stage === null ? '' : p.stage + p.substage,
        histology: p.histology,
      });
      A.diagnosis.push({
        patient_id: id,
        dx_code: dxCode,
        dx_date: isoDate(p.index),
        dx_kind: 'ADVANCED',
        stage: '',
        histology: p.histology,
      });
      for (const m of p.metastases)
        A.diagnosis.push({
          patient_id: id,
          dx_code: m,
          dx_date: isoDate(p.index),
          dx_kind: 'METASTASIS',
          stage: '',
          histology: '',
        });
      for (const x of visible)
        A.biomarker.push({
          patient_id: id,
          test_name: A_TEST[x.test],
          collected_date: isoDate(x.day),
          result_text: A_RESULT[x.result] as string,
        });
      for (const a of p.admins)
        A.med_admin.push({
          patient_id: id,
          admin_date: isoDate(a.day),
          drug_code: a.code,
          dose_pct: a.dose,
          route: routeOf(p.cancer, a.code),
        });
      if (p.death !== null && p.deathRecorded)
        A.death.push({ patient_id: id, death_date: isoDate(p.death) });
    } else {
      B.pat.push({
        PatID: id,
        BirthDate: dmy(p.birth),
        Gender: B_SEX[p.sex],
        Smoker: p.smoking ? (B_SMOKE[p.smoking] as string) : 'Not recorded',
        PerfStatus: p.ecog === null ? 'Not recorded' : `ECOG ${p.ecog}`,
        RiskCat: p.risk ? (B_RISK[p.risk] as string) : p.cancer === 'RCC' ? 'Not recorded' : '',
      });
      p.visits.forEach((v, k) =>
        B.visit.push({
          VisitID: `${id}/V${k + 1}`,
          PatID: id,
          VisitDate: dmy(v.day),
          VisitClass: B_VISIT[v.type],
        }),
      );
      B.problem.push({
        PatID: id,
        ProblemCode: dxCode,
        OnsetDate: p.initialMonthOnly ? my(p.initialDx) : dmy(p.initialDx),
        ProblemType: 'Primary',
        StageText: p.stage === null ? 'Unknown' : `Stage ${STAGE_B[p.stage]}${p.substage}`,
        Morphology: p.histology,
      });
      B.problem.push({
        PatID: id,
        ProblemCode: dxCode,
        OnsetDate: dmy(p.index),
        ProblemType: 'Advanced',
        StageText: '',
        Morphology: p.histology,
      });
      for (const m of p.metastases)
        B.problem.push({
          PatID: id,
          ProblemCode: m,
          OnsetDate: dmy(p.index),
          ProblemType: 'Metastasis',
          StageText: '',
          Morphology: '',
        });
      for (const x of visible)
        B.lab_test.push({
          PatID: id,
          TestName: B_TEST[x.test],
          SampleDate: dmy(x.day),
          Result: B_RESULT[x.result] as string,
        });
      for (const a of p.admins)
        B.drug_given.push({
          PatID: id,
          GivenDate: dmy(a.day),
          DrugCode: a.code,
          DosePercent: a.dose,
        });
      if (p.death !== null && p.deathRecorded)
        B.deceased.push({ PatID: id, DeathDate: dmy(p.death) });
    }
  }
  return {
    meta: {
      STUDYID: D.RWD_STUDYID,
      seed,
      n: patients.length,
      generatorVersion: D.RWD_GENERATOR_VERSION,
      specVersion: D.RWD_SPEC.specVersion,
      DCUTDT: isoDate(D.RWD_DCUTDT),
      systems: { A: D.RWD_SPEC.src.A.dates, B: D.RWD_SPEC.src.B.dates },
    },
    A,
    B,
  };
}

/** SRC layer of a seed. */
export function generateRwdSrc(seed: number, options: RwdGenerateOptions = {}): RwdSrc {
  return writeSrc(seed, simulate(seed, options));
}
