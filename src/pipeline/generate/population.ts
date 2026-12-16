import {
  FAIL_MIX,
  FIRST_RANDOMIZATION,
  LEFT_SITES,
  MONTH,
  MULTI_SITE_WEIGHTS,
  ORGAN_COUNT_MIX,
  PLANNED_N,
  RACE_BY_GROUP,
  raceGroup,
  RIGHT_SITES,
  SCREEN_FAILURE_RATE,
  SINGLE_SITE_MIX,
  SITES,
  TARGET_ORGANS,
  type FailReason,
  type Site,
} from './constants.ts';
import { exp, pow } from './math.ts';
import type { Rng } from './rng.ts';

export interface Lesion {
  id: string; // T01.., NT01..
  organ: string;
  target: boolean;
  size: number; // baseline longest diameter, whole mm (targets only)
}

export interface AdjuvantTherapy {
  trt: string;
  start: number;
  end: number;
  partial: boolean; // day unknown on the CRF
}

/** One screened person. All dates are integer days since 1970-01-01. */
export interface Candidate {
  index: number; // screening order, the key of every per-person random stream
  site: Site;
  subjid: string;
  consent: number;
  screen: number; // screening visit: baseline scan and all screening forms
  plannedRand: number; // consent + screening duration, used only if eligible
  fail: FailReason | null;
  failDate: number;
  sex: 'M' | 'F';
  race: string;
  ethnic: string;
  birth: number;
  ecog: number; // 0 / 1 for the eligible; 2 for ECOG failures
  msiHigh: boolean;
  kras: boolean;
  nras: boolean;
  braf: boolean;
  gfTested: boolean;
  gfDate: number;
  right: boolean;
  primarySite: string;
  synchronous: boolean;
  initialDx: number;
  initialDxPartial: boolean;
  metastaticDx: number;
  stage: string;
  adjuvant: AdjuvantTherapy | null;
  lesions: Lesion[];
  method: 'CT SCAN' | 'MRI';
}

export interface Strata {
  ras: 'RAS WILD-TYPE' | 'RAS MUTANT';
  side: 'LEFT' | 'RIGHT';
  ecog: '0' | '1';
}

export interface Randomized extends Candidate {
  rand: number;
  arm: 'KVR' | 'SOC';
  irt: Strata; // as entered in the IRT (may differ from source data: mis-stratification)
  misStratified: boolean;
  chemo: 'FOLFOX' | 'FOLFIRI';
  biologic: 'BEVACIZUMAB' | 'CETUXIMAB' | 'PANITUMUMAB';
}

const rasMutant = (c: Candidate) => c.kras || c.nras;

/** Biologic rule (study-design §1): anti-EGFR only if RAS wt, BRAF wt and left-sided. */
export const antiEgfrEligible = (c: Candidate): boolean => !rasMutant(c) && !c.braf && !c.right;

export const sourceStrata = (c: Candidate): Strata => ({
  ras: rasMutant(c) ? 'RAS MUTANT' : 'RAS WILD-TYPE',
  side: c.right ? 'RIGHT' : 'LEFT',
  ecog: c.ecog === 0 ? '0' : '1',
});

function drawAge(rng: Rng): number {
  for (;;) {
    const a = rng.normal(62.5, 9.5);
    // Bounds kept from generator version 3, when the CRF had no birth day and AGE could come out up
    // to a month high. Changing them would change the number of draws, and so every later baseline
    // draw of the subjects near a bound.
    if (a >= 25.1 && a < 86.9) return a;
  }
}

function drawLesions(rng: Rng): { lesions: Lesion[]; organs: string[] } {
  let organs: string[];
  for (;;) {
    const n = rng.weighted(ORGAN_COUNT_MIX);
    if (n === 1) organs = [rng.weighted(SINGLE_SITE_MIX)];
    else {
      let pool = MULTI_SITE_WEIGHTS.slice();
      organs = [];
      for (let i = 0; i < n; i += 1) {
        const o = rng.weighted(pool);
        organs.push(o);
        pool = pool.filter(([x]) => x !== o);
      }
    }
    if (organs.some((o) => (TARGET_ORGANS as readonly string[]).includes(o))) break;
  }
  const targetOrgans: string[] = [];
  for (const o of organs) {
    if (!(TARGET_ORGANS as readonly string[]).includes(o)) continue;
    targetOrgans.push(o);
    if (rng.chance(0.5)) targetOrgans.push(o); // at most 2 per organ
  }
  const targets = targetOrgans.slice(0, 5);
  // Baseline SLD: log-normal, median 70 mm, truncated 10-300 mm; every target >= 10 mm.
  let sld: number;
  for (;;) {
    sld = 70 * exp(rng.normal(0, 0.55));
    if (sld >= 10 && sld <= 300 && sld >= 10 * targets.length + 2) break;
  }
  const w = targets.map(() => rng.exponential(1) + 0.3);
  const wSum = w.reduce((a, b) => a + b, 0);
  const lesions: Lesion[] = targets.map((organ, i) => ({
    id: `T${String(i + 1).padStart(2, '0')}`,
    organ,
    target: true,
    size: Math.round(10 + ((sld - 10 * targets.length) * (w[i] as number)) / wSum),
  }));
  const nonTargets: string[] = [];
  for (const o of organs) {
    const isTargetOrgan = targets.includes(o);
    if (!isTargetOrgan) {
      nonTargets.push(o);
      if (rng.chance(0.3)) nonTargets.push(o);
    } else if (rng.chance(0.35)) nonTargets.push(o);
  }
  nonTargets
    .slice(0, 5)
    .forEach((organ, i) =>
      lesions.push({ id: `NT${String(i + 1).padStart(2, '0')}`, organ, target: false, size: 0 }),
    );
  return { lesions, organs };
}

const STAGE_EARLY: readonly (readonly [string, number])[] = [
  ['STAGE I', 0.08],
  ['STAGE IIA', 0.2],
  ['STAGE IIB', 0.05],
  ['STAGE IIC', 0.03],
  ['STAGE IIIA', 0.06],
  ['STAGE IIIB', 0.38],
  ['STAGE IIIC', 0.2],
];

/** Draw one screened person's baseline. `rng` is this person's own stream. */
function drawCandidate(rng: Rng, index: number, site: Site, consent: number): Candidate {
  const fail = rng.chance(SCREEN_FAILURE_RATE) ? rng.weighted(FAIL_MIX) : null;
  const screen = consent + rng.int(0, 2);
  const plannedRand = consent + Math.min(21, 3 + Math.floor(rng.exponential(1 / 4)));
  const failDate = consent + rng.int(3, 21);
  const sex = rng.chance(0.57) ? 'M' : 'F';
  const group = raceGroup(site.COUNTRY);
  const race = rng.weighted(RACE_BY_GROUP[group] ?? []);
  const ethnic =
    group === 'NA'
      ? rng.weighted([
          ['HISPANIC OR LATINO', 0.12],
          ['NOT HISPANIC OR LATINO', 0.84],
          ['NOT REPORTED', 0.04],
        ] as const)
      : rng.weighted([
          ['HISPANIC OR LATINO', 0.02],
          ['NOT HISPANIC OR LATINO', 0.92],
          ['NOT REPORTED', 0.06],
        ] as const);
  const birth = consent - Math.round(drawAge(rng) * 365.2425);
  const ecog = fail === 'ECOG' ? 2 : rng.chance(0.44) ? 1 : 0;
  const msiHigh = fail === 'MSI';
  // Biomarkers (study-design §5.1): RAS higher on the right; BRAF only in RAS wild-type.
  const right = rng.chance(0.27);
  const rasMut = rng.chance(right ? 0.45 : 0.36);
  const kras = rasMut && rng.chance(0.9);
  const nras = rasMut && !kras;
  const braf = !rasMut && rng.chance(right ? 0.28 : 0.07);
  const primarySite = rng.weighted(right ? RIGHT_SITES : LEFT_SITES);
  const synchronous = rng.chance(0.62);
  const metastaticDx = screen - rng.int(14, 70);
  const gfTested = fail === null || fail === 'MSI' || (fail !== 'WITHDREW' && rng.chance(0.6));
  const gfDate = metastaticDx + rng.int(0, screen - metastaticDx);
  const { lesions, organs } = drawLesions(rng);
  let stage: string;
  let initialDx: number;
  let initialDxPartial = false;
  let adjuvant: AdjuvantTherapy | null = null;
  if (synchronous) {
    initialDx = metastaticDx;
    stage = organs.includes('PERITONEUM')
      ? 'STAGE IVC'
      : organs.length >= 2
        ? 'STAGE IVB'
        : 'STAGE IVA';
  } else {
    stage = rng.weighted(STAGE_EARLY);
    const pAdj = stage === 'STAGE I' ? 0 : stage.startsWith('STAGE III') ? 0.85 : 0.55;
    const hasAdj = rng.chance(pAdj);
    // Adjuvant therapy must end > 6 months before the metastatic recurrence (IN03).
    initialDx = metastaticDx - (hasAdj ? rng.int(430, 2190) : rng.int(365, 2190));
    initialDxPartial = rng.chance(0.15);
    if (hasAdj) {
      const start = initialDx + rng.int(21, 60);
      adjuvant = {
        trt: rng.weighted([
          ['CAPECITABINE + OXALIPLATIN', 0.45],
          ['FLUOROURACIL + LEUCOVORIN + OXALIPLATIN', 0.35],
          ['CAPECITABINE', 0.2],
        ] as const),
        start,
        end: start + rng.int(90, 180),
        partial: rng.chance(0.25),
      };
    }
  }
  return {
    index,
    site,
    subjid: '',
    consent,
    screen,
    plannedRand,
    fail,
    failDate,
    sex,
    race,
    ethnic,
    birth,
    ecog,
    msiHigh,
    kras,
    nras,
    braf,
    gfTested,
    gfDate,
    right,
    primarySite,
    synchronous,
    initialDx,
    initialDxPartial,
    metastaticDx,
    stage,
    adjuvant,
    lesions,
    method: rng.chance(0.85) ? 'CT SCAN' : 'MRI',
  };
}

const stratumKey = (s: Strata) => `${s.ras}|${s.side}|${s.ecog}`;

/**
 * Screening and randomization (study-design §1, §4.2, §5.1).
 * Consents arrive with the ramped accrual (t/18)^1.35. Screening closes when the PLANNED_N-th
 * eligible person is randomized; people already in screening at that moment are still
 * randomized if eligible (slight over-enrolment). The first randomization is anchored to
 * FIRST_RANDOMIZATION.
 */
export function screenAndRandomize(
  root: Rng,
  plannedN = PLANNED_N,
): { screened: Candidate[]; randomized: Randomized[] } {
  const accrual = root.fork('accrual');
  const siteWeights = SITES.map((s) => [s, 0.4 + accrual.next()] as const);
  const expectedScreened = plannedN / (1 - SCREEN_FAILURE_RATE);
  const all: Candidate[] = [];
  let cumulative = 0;
  let capDate = Infinity;
  for (let i = 0; ; i += 1) {
    cumulative += accrual.exponential(1);
    const months = 18 * pow(cumulative / expectedScreened, 1 / 1.35);
    const consent = Math.round(months * MONTH);
    if (consent > capDate) break;
    const c = drawCandidate(
      root.fork('baseline').fork(i),
      i,
      accrual.weighted(siteWeights),
      consent,
    );
    all.push(c);
    const eligibleRand = all
      .filter((x) => x.fail === null)
      .map((x) => x.plannedRand)
      .sort((a, b) => a - b);
    if (eligibleRand.length >= plannedN) capDate = eligibleRand[plannedN - 1] as number;
  }
  const screened = all.filter((c) => c.consent <= capDate);
  // Anchor the calendar: the first randomization falls on FIRST_RANDOMIZATION.
  const firstRand = Math.min(...screened.filter((c) => c.fail === null).map((c) => c.plannedRand));
  const shift = FIRST_RANDOMIZATION - firstRand;
  for (const c of screened) {
    for (const k of [
      'consent',
      'screen',
      'plannedRand',
      'failDate',
      'birth',
      'gfDate',
      'initialDx',
      'metastaticDx',
    ] as const) {
      c[k] += shift;
    }
    if (c.adjuvant) {
      c.adjuvant.start += shift;
      c.adjuvant.end += shift;
    }
  }
  // Subject numbers: 4-digit sequence within site, in consent order.
  const perSite = new Map<string, number>();
  for (const c of screened) {
    const n = (perSite.get(c.site.SITEID) ?? 0) + 1;
    perSite.set(c.site.SITEID, n);
    c.subjid = String(n).padStart(4, '0');
  }
  // Randomization: stratified permuted blocks of 4 within 8 IRT strata, in randomization order.
  const irtRng = root.fork('irt');
  const nextArm = new Map<string, () => 'KVR' | 'SOC'>();
  const order = screened
    .filter((c) => c.fail === null)
    .sort((a, b) => a.plannedRand - b.plannedRand || a.index - b.index);
  const randomized: Randomized[] = order.map((c) => {
    const r = irtRng.fork(c.index);
    const src = sourceStrata(c);
    const misStratified = r.chance(0.02);
    const irt: Strata = { ...src };
    if (misStratified) {
      const which = r.int(0, 2);
      if (which === 0) irt.ras = src.ras === 'RAS MUTANT' ? 'RAS WILD-TYPE' : 'RAS MUTANT';
      else if (which === 1) irt.side = src.side === 'LEFT' ? 'RIGHT' : 'LEFT';
      else irt.ecog = src.ecog === '0' ? '1' : '0';
    }
    const key = stratumKey(irt);
    let draw = nextArm.get(key);
    if (!draw) {
      draw = root
        .fork('randomization')
        .fork(key)
        .blocks(['KVR', 'SOC'] as const, 2);
      nextArm.set(key, draw);
    }
    const egfr = antiEgfrEligible(c);
    return {
      ...c,
      rand: c.plannedRand,
      arm: draw(),
      irt,
      misStratified,
      chemo: r.chance(0.7) ? 'FOLFOX' : 'FOLFIRI',
      biologic: egfr ? (r.chance(0.5) ? 'CETUXIMAB' : 'PANITUMUMAB') : 'BEVACIZUMAB',
    };
  });
  return { screened, randomized };
}
