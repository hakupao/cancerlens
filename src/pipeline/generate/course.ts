import { DCUTDT, MONTH } from './constants.ts';
import { pow } from './math.ts';
import { antiEgfrEligible, type Randomized } from './population.ts';
import { weibullScaleForMedian, type Rng } from './rng.ts';

/**
 * One randomized subject's whole course, decided before any form is written (two phases: draw
 * the latent timeline, then render). Dates are integer days; everything after DCUTDT is cut
 * here, so the forms never need to drop records afterwards.
 */
export interface Scan {
  week: number;
  date: number;
}
export interface Contact {
  visit: string;
  date: number;
  result: 'ALIVE' | 'DEAD' | 'UNKNOWN';
}
export interface TherapyLine {
  line: 2 | 3;
  regimen: string;
  start: number;
  end: number | null; // null: ongoing at the end of observation
}
export type TreatmentStop =
  | 'PROGRESSIVE DISEASE'
  | 'ADVERSE EVENT'
  | 'WITHDRAWAL BY SUBJECT'
  | 'PHYSICIAN DECISION'
  | 'DEATH';

export interface Course {
  latentProgression: number; // date of latent progression P (may be after the cut-off)
  firstDose: number | null;
  cycles: number[]; // dose dates, cycle 1 first
  stopDecision: { date: number; reason: TreatmentStop } | null; // null: on treatment at cut-off
  eot: { date: number; reason: TreatmentStop } | null; // F16 record
  scans: Scan[]; // post-baseline scans that took place
  pdScan: number | null; // date of the scan that shows PD
  death: number | null; // observed death (<= DCUTDT)
  deathCause: 'PROGRESSIVE DISEASE' | 'ADVERSE EVENT' | 'OTHER' | null;
  eos: { date: number; reason: 'DEATH' | 'LOST TO FOLLOW-UP' | 'WITHDRAWAL BY SUBJECT' } | null;
  contacts: Contact[]; // F18: safety and survival follow-up
  lines: TherapyLine[]; // F15: subsequent anticancer therapy
  newTherapyBeforePd: boolean;
  /** Latent dates behind the record (internal: for analysis, never written to a form). */
  latent: {
    death: number;
    lost: number;
    newTherapy: number | null;
    deathBeforeProgression: boolean;
    /** Latent progression time P in months, with the Weibull scale and shape it was drawn from. */
    progressionMonths: number;
    progressionScale: number;
    progressionShape: number;
  };
}

// Time-to-event model (study-design §5.2). Months.
const PFS_SHAPE = 1.3;
const PFS_MEDIAN_SOC = 9.5;
const TRUE_HR = 0.74;
const DEATH_BEFORE_PD_MEDIAN = 150;
const PPS_SHAPE = 1.2;
const PPS_MEDIAN = 20;
const PPS_HR = 0.95;
const LTFU_RATE = 0.004;
const NEW_THERAPY_BEFORE_PD = 0.06;
// Treatment stops other than PD / death, hazards per month from first dose (design choice,
// calibrated against study-design §5.4-5.5 disposition shares).
const AE_STOP_RATE = { SOC: 0.0095, KVR: 0.0135 } as const;
const WITHDRAWAL_RATE = 0.0033;
const PHYSICIAN_RATE = 0.0033;
const NEVER_TREATED = 0.012;
const SCAN_MISSED = 0.03;
const CONTACT_UNKNOWN = 0.04;

/** Planned scan days (study day 1 = randomization): q8w to week 48, then q12w. */
export const PLANNED_SCAN_WEEKS: readonly number[] = (() => {
  const w: number[] = [];
  for (let x = 8; x <= 48; x += 8) w.push(x);
  for (let x = 60; x <= 60 + 12 * 30; x += 12) w.push(x);
  return w;
})();

const months = (m: number) => Math.round(m * MONTH);

function regimen(rng: Rng, s: Randomized, line: 2 | 3, used: Set<string>): string | null {
  const egfrAllowed = antiEgfrEligibleForLater(s) && !used.has('EGFR');
  const switchDoublet = s.chemo === 'FOLFOX' ? 'FOLFIRI' : 'FOLFOX';
  const options: [string, number][] =
    line === 2
      ? [
          ['DOUBLET', 0.65],
          ['EGFR', egfrAllowed ? 0.2 : 0],
          ['ORAL', 0.05],
          ['TRIAL', 0.1],
        ]
      : [
          ['ORAL', 0.55],
          ['EGFR', egfrAllowed ? 0.2 : 0],
          ['TRIAL', 0.15],
          ['DOUBLET', used.has('DOUBLET') ? 0 : 0.1],
        ];
  const cls = rng.weighted(options);
  used.add(cls);
  switch (cls) {
    case 'DOUBLET':
      return rng.chance(0.7)
        ? `${switchDoublet} + BEVACIZUMAB`
        : rng.chance(0.2)
          ? 'CAPOX + BEVACIZUMAB'
          : switchDoublet;
    case 'EGFR':
      return `${rng.chance(0.6) ? 'FOLFIRI' : 'IRINOTECAN'} + ${rng.chance(0.5) ? 'CETUXIMAB' : 'PANITUMUMAB'}`;
    case 'ORAL':
      return rng.chance(0.6) ? 'TRIFLURIDINE/TIPIRACIL' : 'REGORAFENIB';
    default:
      return 'INVESTIGATIONAL AGENT';
  }
}

/** Anti-EGFR later: RAS wild-type only, and only if line 1 had none (study-design §5.5). */
const antiEgfrEligibleForLater = (s: Randomized) => !(s.kras || s.nras) && !antiEgfrEligible(s);

export function drawCourse(root: Rng, s: Randomized): Course {
  const r = s.rand;
  const tte = root.fork('tte').fork(s.index);
  const kvr = s.arm === 'KVR';
  // Latent times (months from randomization).
  const pScale = weibullScaleForMedian(
    PFS_MEDIAN_SOC * (kvr ? pow(1 / TRUE_HR, 1 / PFS_SHAPE) : 1),
    PFS_SHAPE,
  );
  const P = tte.weibull(PFS_SHAPE, pScale);
  const D0 = tte.exponential(Math.LN2 / DEATH_BEFORE_PD_MEDIAN);
  const ppsScale = weibullScaleForMedian(
    PPS_MEDIAN * (kvr ? pow(1 / PPS_HR, 1 / PPS_SHAPE) : 1),
    PPS_SHAPE,
  );
  const PPS = tte.weibull(PPS_SHAPE, ppsScale);
  const L = tte.exponential(LTFU_RATE);
  const nactDraw = tte.next();
  const nactAt = tte.uniform(1, Math.max(1, P));
  const deathBeforeP = D0 < P;
  const pDate = r + months(P);
  const deathLatent = r + Math.max(1, months(Math.min(D0, P + PPS)));
  const lostLatent = r + months(L);

  const c = root.fork('course').fork(s.index);
  const neverTreated = c.chance(NEVER_TREATED);
  const firstDoseDate = r + c.int(0, 3);
  // Scan schedule: planned study day 7w, date = rand + day - 1 + jitter (+-7), some missed.
  const schedule: Scan[] = [];
  for (const week of PLANNED_SCAN_WEEKS) {
    const date = r + week * 7 - 1 + c.int(-7, 7);
    const missed = c.chance(SCAN_MISSED);
    if (date > DCUTDT) break;
    if (!missed) schedule.push({ week, date });
  }
  const aeStop = firstDoseDate + Math.max(1, months(c.exponential(AE_STOP_RATE[s.arm])));
  const wdStop = firstDoseDate + Math.max(1, months(c.exponential(WITHDRAWAL_RATE)));
  const phStop = firstDoseDate + Math.max(1, months(c.exponential(PHYSICIAN_RATE)));
  let newTherapyBeforePd = !neverTreated && nactDraw < NEW_THERAPY_BEFORE_PD && P > 1.5;
  const nactDate = r + months(nactAt);
  // Treatment stops 7-28 days before the new therapy, but never before the first dose.
  const nactStop = Math.max(firstDoseDate + 1, nactDate - c.int(7, 28));
  if (newTherapyBeforePd && nactStop >= nactDate) newTherapyBeforePd = false;
  const nactReason: TreatmentStop = c.chance(0.6) ? 'PHYSICIAN DECISION' : 'WITHDRAWAL BY SUBJECT';
  const studyWithdrawalWithTreatment = c.chance(0.5);
  const sfuDelay = c.int(0, 7);
  const eotDelay = c.int(0, 7);
  const fatalIfOnTreatment = c.chance(0.4);
  const clinicalPdLead = c.int(7, 28);
  const fatalAeLead = c.int(1, 10);
  const pdCauseOther = c.chance(0.08);

  const firstPdScan = schedule.find((x) => x.date >= pDate && x.date < deathLatent) ?? null;

  const course: Course = {
    latentProgression: pDate,
    firstDose: null,
    cycles: [],
    stopDecision: null,
    eot: null,
    scans: [],
    pdScan: null,
    death: null,
    deathCause: null,
    eos: null,
    contacts: [],
    lines: [],
    newTherapyBeforePd,
    latent: {
      death: deathLatent,
      lost: lostLatent,
      newTherapy: newTherapyBeforePd ? nactDate : null,
      deathBeforeProgression: deathBeforeP,
      progressionMonths: P,
      progressionScale: pScale,
      progressionShape: PFS_SHAPE,
    },
  };

  // --- Treatment phase -----------------------------------------------------------------
  let studyWithdrawal = Infinity;
  if (neverTreated || deathLatent <= firstDoseDate) {
    const wd = r + c.int(1, 14);
    if (deathLatent <= wd && deathLatent <= DCUTDT) {
      course.death = deathLatent;
      course.deathCause = 'OTHER';
      course.eos = { date: deathLatent, reason: 'DEATH' };
    } else {
      course.eos = { date: wd, reason: 'WITHDRAWAL BY SUBJECT' };
    }
    return course;
  }

  const candidates: [number, TreatmentStop][] = [
    [aeStop, 'ADVERSE EVENT'],
    [wdStop, 'WITHDRAWAL BY SUBJECT'],
    [phStop, 'PHYSICIAN DECISION'],
  ];
  if (firstPdScan) candidates.push([firstPdScan.date, 'PROGRESSIVE DISEASE']);
  // A death from an AE (part of the deaths before progression) is preceded by the AE itself:
  // treatment is withdrawn for the AE a few days before the death.
  const fatalAeStop = deathLatent - fatalAeLead;
  const fatalAePath = deathBeforeP && fatalIfOnTreatment && fatalAeStop > firstDoseDate;
  if (deathLatent <= DCUTDT && fatalAePath) candidates.push([fatalAeStop, 'ADVERSE EVENT']);
  if (deathLatent <= DCUTDT) {
    // A death after latent progression that no scan has shown yet is preceded by clinical
    // progression: treatment stops for PD a little before the death, not for "death".
    const clinicalPd = Math.max(pDate, deathLatent - clinicalPdLead);
    if (!deathBeforeP && clinicalPd > firstDoseDate && clinicalPd < deathLatent) {
      candidates.push([clinicalPd, 'PROGRESSIVE DISEASE']);
    }
    candidates.push([deathLatent, 'DEATH']);
  }
  if (newTherapyBeforePd) candidates.push([nactStop, nactReason]);
  candidates.sort((a, b) => a[0] - b[0]);
  const [stopDate, stopReason] = candidates[0] as [number, TreatmentStop];
  const decision = stopDate <= DCUTDT ? { date: stopDate, reason: stopReason } : null;
  // New therapy before PD happens if treatment ended before it for any reason other than PD or death.
  if (
    newTherapyBeforePd &&
    (stopReason === 'PROGRESSIVE DISEASE' || stopReason === 'DEATH' || stopDate >= nactDate)
  ) {
    newTherapyBeforePd = false;
  }
  course.newTherapyBeforePd = newTherapyBeforePd;
  course.stopDecision = decision;

  const lastAllowed = decision ? decision.date - 1 : DCUTDT;
  course.firstDose = firstDoseDate;
  for (let k = 1; ; k += 1) {
    const d = k === 1 ? firstDoseDate : firstDoseDate + 14 * (k - 1) + c.int(-3, 3);
    if (d > lastAllowed) break;
    course.cycles.push(d);
  }
  const lastDose = course.cycles[course.cycles.length - 1] as number;

  if (decision) {
    const eotDate =
      decision.reason === 'DEATH' ? decision.date : Math.min(decision.date + eotDelay, deathLatent);
    if (eotDate <= DCUTDT) course.eot = { date: eotDate, reason: decision.reason };
    // A subject who stops treatment to start another therapy stays in follow-up (study-design §5.2:
    // the new therapy is recorded, and censors PFS).
    if (
      decision.reason === 'WITHDRAWAL BY SUBJECT' &&
      studyWithdrawalWithTreatment &&
      !newTherapyBeforePd
    ) {
      studyWithdrawal = eotDate;
    }
  }

  // --- Follow-up horizon ------------------------------------------------------------------
  // Loss to follow-up only happens after treatment ends (subjects on treatment are seen every 2 weeks).
  const lost = decision ? Math.max(lostLatent, (course.eot?.date ?? decision.date) + 31) : Infinity;
  const deathObserved =
    deathLatent <= DCUTDT && deathLatent < lost && deathLatent <= studyWithdrawal;
  const death = deathObserved ? deathLatent : null;
  course.death = death;
  if (death !== null) {
    course.deathCause = deathBeforeP
      ? fatalAePath && decision?.date === fatalAeStop && decision.reason === 'ADVERSE EVENT'
        ? 'ADVERSE EVENT'
        : 'OTHER'
      : pdCauseOther
        ? 'OTHER'
        : 'PROGRESSIVE DISEASE';
  }
  const observedUntil = Math.min(DCUTDT, death ?? Infinity, lost, studyWithdrawal);

  // Scans continue after the end of treatment until PD ("regardless of discontinuation").
  const pd =
    firstPdScan && firstPdScan.date < Math.min(lost, studyWithdrawal) ? firstPdScan.date : null;
  course.pdScan = pd;
  course.scans = schedule.filter(
    (x) =>
      x.date <= (pd ?? DCUTDT) &&
      x.date < (death ?? Infinity) &&
      x.date < lost &&
      x.date < studyWithdrawal,
  );

  // --- Disposition and survival follow-up -------------------------------------------------
  if (death !== null) course.eos = { date: death, reason: 'DEATH' };
  else if (studyWithdrawal <= DCUTDT)
    course.eos = { date: studyWithdrawal, reason: 'WITHDRAWAL BY SUBJECT' };

  const eot = course.eot;
  if (eot && eot.reason !== 'DEATH' && studyWithdrawal === Infinity) {
    const f = root.fork('followup').fork(s.index);
    const sfu = lastDose + 30 + sfuDelay;
    if (sfu > eot.date && sfu < observedUntil && sfu < lost) {
      course.contacts.push({ visit: 'SAFETY FOLLOW-UP', date: sfu, result: 'ALIVE' });
    }
    for (let n = 1; ; n += 1) {
      const date = eot.date + 84 * n + f.int(-7, 7);
      if (death !== null && date >= death) {
        course.contacts.push({ visit: `SURVIVAL FOLLOW-UP ${n}`, date: death, result: 'DEAD' });
        break;
      }
      if (date > DCUTDT) break;
      if (date >= lost) {
        // Two failed attempts, then the subject is declared lost to follow-up.
        course.contacts.push({ visit: `SURVIVAL FOLLOW-UP ${n}`, date, result: 'UNKNOWN' });
        const second = date + 28;
        if (second <= DCUTDT) {
          course.contacts.push({
            visit: `SURVIVAL FOLLOW-UP ${n + 1}`,
            date: second,
            result: 'UNKNOWN',
          });
          const declared = second + f.int(7, 30);
          if (declared <= DCUTDT) course.eos = { date: declared, reason: 'LOST TO FOLLOW-UP' };
        }
        break;
      }
      course.contacts.push({
        visit: `SURVIVAL FOLLOW-UP ${n}`,
        date,
        result: f.chance(CONTACT_UNKNOWN) ? 'UNKNOWN' : 'ALIVE',
      });
    }
  }

  // --- Subsequent anticancer therapy (line 1 is study treatment) ---------------------------
  const sub = root.fork('subsequent').fork(s.index);
  const used = new Set<string>();
  const lineEnd = (start: number, medianDays: number): number | null => {
    const end =
      start + Math.max(14, Math.round(sub.weibull(1.3, weibullScaleForMedian(medianDays, 1.3))));
    if (death !== null && end >= death) return death;
    return end <= observedUntil ? end : null;
  };
  let line2Start: number | null = null;
  if (newTherapyBeforePd && nactDate < observedUntil && nactDate > lastDose) line2Start = nactDate;
  else if (newTherapyBeforePd)
    course.newTherapyBeforePd = false; // the new therapy falls after the cut-off
  else if (pd !== null && !newTherapyBeforePd && sub.chance(0.72)) {
    const start = Math.max(pd, eot?.date ?? pd) + sub.int(7, 42);
    if (start < observedUntil) line2Start = start;
  }
  if (line2Start !== null) {
    const reg2 = regimen(sub, s, 2, used) as string;
    const end2 = lineEnd(line2Start, 150);
    course.lines.push({ line: 2, regimen: reg2, start: line2Start, end: end2 });
    if (end2 !== null && end2 !== death && sub.chance(0.6)) {
      const start3 = end2 + sub.int(7, 35);
      if (start3 < observedUntil) {
        const reg3 = regimen(sub, s, 3, used) as string;
        course.lines.push({ line: 3, regimen: reg3, start: start3, end: lineEnd(start3, 100) });
      }
    }
  }
  return course;
}
