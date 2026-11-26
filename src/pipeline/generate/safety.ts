import { AE_TERMS, DCUTDT, FATAL_TERMS, type AeRate, type AeTerm } from './constants.ts';
import type { Course } from './course.ts';
import type { Randomized } from './population.ts';
import type { Rng } from './rng.ts';

export interface AdverseEvent {
  term: AeTerm;
  start: number;
  end: number | null; // null: ongoing
  grade: number;
  serious: boolean;
  related: boolean;
  action:
    'DOSE NOT CHANGED' | 'DOSE REDUCED' | 'DRUG INTERRUPTED' | 'DRUG WITHDRAWN' | 'NOT APPLICABLE';
  outcome:
    | 'RECOVERED/RESOLVED'
    | 'RECOVERED/RESOLVED WITH SEQUELAE'
    | 'RECOVERING/RESOLVING'
    | 'NOT RECOVERED/NOT RESOLVED'
    | 'FATAL';
}

function rateFor(rate: AeRate, s: Randomized): number {
  if (typeof rate === 'number') return rate;
  if ('folfox' in rate) return s.chemo === 'FOLFOX' ? rate.folfox : rate.folfiri;
  return s.biologic === 'BEVACIZUMAB' ? rate.bev : rate.egfr;
}

const CHEMO_TERMS = new Set([
  'ORV-AE-001',
  'ORV-AE-002',
  'ORV-AE-003',
  'ORV-AE-005',
  'ORV-AE-007',
  'ORV-AE-008',
  'ORV-AE-009',
  'ORV-AE-010',
  'ORV-AE-011',
  'ORV-AE-014',
  'ORV-AE-018',
  'ORV-AE-020',
]);
const BIOLOGIC_TERMS = new Set([
  'ORV-AE-026',
  'ORV-AE-027',
  'ORV-AE-029',
  'ORV-AE-033',
  'ORV-AE-034',
  'ORV-AE-035',
  'ORV-AE-036',
  'ORV-AE-037',
  'ORV-AE-038',
]);
const LONG_TERMS = new Set(['ORV-AE-014', 'ORV-AE-018', 'ORV-AE-033', 'ORV-AE-036']);
const byCode = (code: string): AeTerm => AE_TERMS.find((t) => t.code === code) as AeTerm;

function drawGrade(rng: Rng, term: AeTerm): number {
  if (rng.chance(term.g3)) {
    const p4 = term.code === 'ORV-AE-007' ? 0.35 : 0.15;
    return rng.chance(p4) ? 4 : 3;
  }
  return rng.chance(0.55) ? 1 : 2;
}

/**
 * Adverse events (study-design §5.4, data-spec §6.2). Each term occurs with its control-arm
 * incidence (by backbone and biologic) times the KVR-3318 relative risk, with onset between first
 * dose and the end of the TEAE window (last dose + 30 days), never before first dose. A subject
 * whose treatment stopped for an AE gets one AE with action DRUG WITHDRAWN on or before that
 * decision; a death caused by an AE gets one fatal AE ending on the death date.
 */
export function drawAdverseEvents(root: Rng, s: Randomized, course: Course): AdverseEvent[] {
  const first = course.firstDose;
  if (first === null || course.cycles.length === 0) return [];
  const rng = root.fork('ae').fork(s.index);
  const lastDose = course.cycles[course.cycles.length - 1] as number;
  // Nothing is recorded after the subject left the study (withdrawal, loss to follow-up) or died.
  const leftStudy = course.eos && course.eos.reason !== 'DEATH' ? course.eos.date : Infinity;
  const openUntil = Math.min(DCUTDT, course.death ?? Infinity, leftStudy);
  const horizon = Math.min(lastDose + 30, openUntil);
  const window = horizon - first;
  const kvr = s.arm === 'KVR';
  const events: AdverseEvent[] = [];
  const add = (term: AeTerm, start: number, grade: number, forced: Partial<AdverseEvent>) => {
    const r = rng.fork(`${term.code}@${start}`);
    const meanDays = LONG_TERMS.has(term.code) ? 60 : grade >= 3 ? 18 : 12;
    const endRaw = start + Math.round(r.exponential(1 / meanDays)) + (grade >= 3 ? 3 : 1);
    const ended = endRaw <= openUntil;
    const related = r.chance(
      CHEMO_TERMS.has(term.code) ? 0.85 : BIOLOGIC_TERMS.has(term.code) ? 0.9 : 0.35,
    );
    const serious = r.chance(grade >= 3 ? 0.3 : grade === 2 ? 0.03 : 0);
    const afterTreatment = start > lastDose;
    const action: AdverseEvent['action'] = afterTreatment
      ? 'NOT APPLICABLE'
      : grade >= 3
        ? r.weighted([
            ['DRUG INTERRUPTED', 0.4],
            ['DOSE REDUCED', 0.3],
            ['DOSE NOT CHANGED', 0.3],
          ] as const)
        : r.weighted([
            ['DOSE NOT CHANGED', 0.85],
            ['DOSE REDUCED', 0.05],
            ['DRUG INTERRUPTED', 0.1],
          ] as const);
    events.push({
      term,
      start,
      end: ended ? endRaw : null,
      grade,
      serious,
      related,
      action,
      outcome: ended
        ? r.chance(term.code === 'ORV-AE-014' ? 0.15 : 0.03)
          ? 'RECOVERED/RESOLVED WITH SEQUELAE'
          : 'RECOVERED/RESOLVED'
        : r.chance(0.6)
          ? 'NOT RECOVERED/NOT RESOLVED'
          : 'RECOVERING/RESOLVING',
      ...forced,
    });
  };

  for (const term of AE_TERMS) {
    const r = rng.fork(term.code);
    const p = Math.min(0.95, rateFor(term.rate, s) * (kvr ? term.rr : 1));
    if (!r.chance(p)) continue;
    // Onset skewed early: most chemotherapy toxicity starts in the first cycles.
    const u = r.next();
    const start = first + Math.floor(window * u * u);
    add(term, start, drawGrade(r, term), {});
  }

  const stop = course.stopDecision;
  const fatal = course.death !== null && course.deathCause === 'ADVERSE EVENT';
  if (stop && stop.reason === 'ADVERSE EVENT' && !fatal) {
    const r = rng.fork('discontinuation');
    // The withdrawing AE is drawn in proportion to how often each term is severe for this
    // subject, so it does not inflate rare terms (which T16 needs below 5%).
    const options = AE_TERMS.map(
      (t) => [t, rateFor(t.rate, s) * (kvr ? t.rr : 1) * Math.max(t.g3, 0.05)] as const,
    );
    const term = r.weighted(options);
    // The AE starts after the last dose and on or before the decision to stop.
    const start = Math.max(lastDose + 1, stop.date - r.int(0, 10));
    add(term, start, r.chance(0.7) ? 3 : 2, { action: 'DRUG WITHDRAWN' });
  }

  if (fatal && stop) {
    // The AE that stopped treatment is the one that was fatal (course.ts, fatal-AE path).
    const r = rng.fork('fatal');
    const term = byCode(r.pick(FATAL_TERMS));
    add(term, stop.date, 5, {
      end: course.death,
      serious: true,
      action: 'DRUG WITHDRAWN',
      outcome: 'FATAL',
    });
  }
  return events.sort(
    (a, b) =>
      a.start - b.start || (a.term.code < b.term.code ? -1 : a.term.code > b.term.code ? 1 : 0),
  );
}
