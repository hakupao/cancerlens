/**
 * The swimmer plot's model: one lane per randomized subject, read from ADaM only (one ADSL row
 * and the subject's ADRS OVR records; the subject panel adds the SDTM SV visits). Pure: no DOM,
 * no dictionary, nothing from the data table, so the analysis page can draw the same lanes.
 *
 * Days: day 1 is RANDDT, day N is date − RANDDT + 1 (as ADTTE AVAL). ADY and SVSTDY count from
 * the first dose and are not used. Dates are whole days since 1970-01-01; ISO text is written
 * from the day number in UTC (no time zone is involved).
 *
 * The lane ends at death (DTHDT) or, without one, on the last day the subject was known to be
 * alive (LSTALVDT). Bars:
 * - study treatment, TRTSDT to TRTEDT; open (still on treatment at the data cut-off) when
 *   EOTSTT = ONGOING; none for a subject never treated;
 * - line 2 and line 3 therapy, SUBLnSDT to SUBLnEDT with the class SUBLnC; without an end date
 *   the bar is open and runs to the lane's end, or ends on its own first day when it starts
 *   after the lane's end (LSTALVDT does not use these dates: docs/data-spec.md §5.0).
 * Marks: the first progression (the earliest OVR with AVALC = PD: a fact of the records, not
 * the PFS event) and the lane's end (death or last known alive).
 */
import { daysToIso, isoToDays } from '../../pipeline/sdtm/dates.ts';

export type Row = Readonly<Record<string, unknown>>;

/** `lot`: a treatment line of the cohort (Step 44c: `cohortLane`). */
export type BarKind = 'trt' | 'line2' | 'line3' | 'lot';
/** `last`: the cohort's last record of any kind (no recorded death). */
export type MarkKind = 'pd' | 'death' | 'alive' | 'last';

export interface Bar {
  kind: BarKind;
  /** Dates (days since 1970-01-01). */
  start: number;
  end: number;
  startDay: number;
  endDay: number;
  startIso: string;
  endIso: string;
  /** Still going on: the end is the cut-off's knowledge, not a recorded end. */
  open: boolean;
  /** The arm (TRT01P) for the study treatment, the class (SUBLnC) for a line. */
  value: string | null;
  /** A cohort line's number (`lot`). */
  line?: number;
}

export interface Mark {
  kind: MarkKind;
  date: number;
  day: number;
  iso: string;
  /** The visit of the first progression (AVISIT), the cause of death (DTHCAUS). */
  value: string | null;
}

export interface Lane {
  usubjid: string;
  /** TRT01P. */
  arm: string | null;
  /** The date of day 1: RANDDT (the cohort: its index date, INDEXDT). */
  randdt: number;
  /** Day of the lane's end mark (death or last known alive). */
  endDay: number;
  /** The last day anything of the lane reaches (its end, or a bar past it). */
  lastDay: number;
  /** TRTEDT − TRTSDT + 1; 0 for a subject never treated. */
  treatmentDays: number;
  bars: Bar[];
  marks: Mark[];
}

export class LaneError extends Error {}

/** A row value as a finite number, or as a string (`str`); null otherwise. */
export const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
export const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** Day N of a date, with day 1 = the reference date. */
export const dayOf = (date: number, randdt: number): number => date - randdt + 1;
export const isoOf = (date: number): string => daysToIso(date);

/** The first progression: the earliest OVR record with AVALC = PD (the first in dataset order
 * on a tie). */
export function firstProgression(ovr: readonly Row[]): Row | null {
  let first: Row | null = null;
  for (const r of ovr) {
    if (r['PARAMCD'] !== 'OVR' || r['AVALC'] !== 'PD') continue;
    const d = num(r['ADT']);
    if (d === null) continue;
    if (!first || d < num(first['ADT'])!) first = r;
  }
  return first;
}

/** A subject's lane; null when the subject was not randomized (no RANDDT). */
export function swimLane(adsl: Row, ovr: readonly Row[]): Lane | null {
  const usubjid = str(adsl['USUBJID']) ?? '';
  const randdt = num(adsl['RANDDT']);
  if (randdt === null) return null;
  const dth = num(adsl['DTHDT']);
  const alive = num(adsl['LSTALVDT']);
  const endDate = dth ?? alive;
  if (endDate === null) throw new LaneError(`${usubjid}: randomized, without DTHDT or LSTALVDT`);
  const bar = (
    kind: BarKind,
    start: number,
    end: number,
    open: boolean,
    value: string | null,
  ): Bar => ({
    kind,
    start,
    end,
    startDay: dayOf(start, randdt),
    endDay: dayOf(end, randdt),
    startIso: isoOf(start),
    endIso: isoOf(end),
    open,
    value,
  });
  const bars: Bar[] = [];
  const trtS = num(adsl['TRTSDT']);
  const trtE = num(adsl['TRTEDT']);
  if (trtS !== null) {
    if (trtE === null) throw new LaneError(`${usubjid}: TRTSDT without TRTEDT`);
    bars.push(bar('trt', trtS, trtE, adsl['EOTSTT'] === 'ONGOING', str(adsl['TRT01P'])));
  }
  for (const n of [2, 3] as const) {
    const s = num(adsl[`SUBL${n}SDT`]);
    if (s === null) continue;
    const e = num(adsl[`SUBL${n}EDT`]);
    bars.push(
      bar(
        n === 2 ? 'line2' : 'line3',
        s,
        e ?? Math.max(s, endDate),
        e === null,
        str(adsl[`SUBL${n}C`]),
      ),
    );
  }
  const marks: Mark[] = [];
  const pd = firstProgression(ovr);
  if (pd) {
    const d = num(pd['ADT'])!;
    marks.push({
      kind: 'pd',
      date: d,
      day: dayOf(d, randdt),
      iso: isoOf(d),
      value: str(pd['AVISIT']),
    });
  }
  marks.push({
    kind: dth !== null ? 'death' : 'alive',
    date: endDate,
    day: dayOf(endDate, randdt),
    iso: isoOf(endDate),
    value: dth !== null ? str(adsl['DTHCAUS']) : null,
  });
  const endDay = dayOf(endDate, randdt);
  return {
    usubjid,
    arm: str(adsl['TRT01P']),
    randdt,
    endDay,
    lastDay: Math.max(endDay, ...bars.map((b) => b.endDay)),
    treatmentDays: trtS !== null && trtE !== null ? trtE - trtS + 1 : 0,
    bars,
    marks,
  };
}

/** The lanes of every randomized subject of ADSL, in ADSL order, with each subject's ADRS
 * records. */
export function swimLanes(
  adsl: readonly Row[],
  adrsOf: (usubjid: string) => readonly Row[],
): Lane[] {
  const out: Lane[] = [];
  for (const r of adsl) {
    const lane = swimLane(r, adrsOf(str(r['USUBJID']) ?? ''));
    if (lane) out.push(lane);
  }
  return out;
}

/** The list's time domain: day 1 to the last day of the longest lane (all lanes given, so it
 * does not change with the group). */
export function laneDomain(lanes: readonly Lane[]): [number, number] {
  let last = 1;
  for (const l of lanes) last = Math.max(last, l.lastDay);
  return [1, last];
}

export type LaneSort = 'id' | 'treatment' | 'followup';

const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Lanes by subject id (code point order), by the longest study treatment or by the longest
 * follow-up (to the lane's end mark) first; ties by subject id. */
export function sortLanes(lanes: readonly Lane[], by: LaneSort): Lane[] {
  const key = (l: Lane) =>
    by === 'treatment' ? l.treatmentDays : by === 'followup' ? l.endDay : 0;
  return [...lanes].sort((a, b) => key(b) - key(a) || byCodePoint(a.usubjid, b.usubjid));
}

/** One response assessment of the panel: an OVR record. */
export interface ResponseMark {
  kind: 'response';
  date: number;
  day: number;
  iso: string;
  /** AVALC: CR, PR, SD, PD or NE. */
  value: string;
  visit: string | null;
}

/** Every OVR record with a date, in date order (dataset order on a tie). */
export function responseMarks(ovr: readonly Row[], randdt: number): ResponseMark[] {
  const out: ResponseMark[] = [];
  for (const r of ovr) {
    const d = num(r['ADT']);
    if (r['PARAMCD'] !== 'OVR' || d === null) continue;
    out.push({
      kind: 'response',
      date: d,
      day: dayOf(d, randdt),
      iso: isoOf(d),
      value: str(r['AVALC']) ?? '',
      visit: str(r['AVISIT']),
    });
  }
  return out
    .map((m, i) => ({ m, i }))
    .sort((a, b) => a.m.date - b.m.date || a.i - b.i)
    .map((x) => x.m);
}

/** One visit tick of the panel: an SV record that took place and has a date. */
export interface VisitTick {
  kind: 'visit';
  date: number;
  day: number;
  /** SVSTDTC. */
  iso: string;
  visit: string;
  visitnum: number;
}

/** The SV records with SVOCCUR = Y and a complete SVSTDTC, by date then VISITNUM. The day is
 * the date − RANDDT + 1 (never SVSTDY, which counts from the first dose). */
export function visitTicks(sv: readonly Row[], randdt: number): VisitTick[] {
  const out: VisitTick[] = [];
  for (const r of sv) {
    if (r['SVOCCUR'] !== 'Y') continue;
    const d = isoToDays(r['SVSTDTC']);
    const visitnum = num(r['VISITNUM']);
    const visit = str(r['VISIT']);
    if (d === null || visitnum === null || visit === null) continue;
    out.push({ kind: 'visit', date: d, day: dayOf(d, randdt), iso: isoOf(d), visit, visitnum });
  }
  return out.sort((a, b) => a.date - b.date || a.visitnum - b.visitnum);
}

/** The panel's axis reaches at least this day (3 months), so a short follow-up looks short. */
export const PANEL_MIN_DAY = 92;

/** The panel's domain: from the earlier of day 1 and the first dated visit to the last day
 * anything of the subject reaches (the lane, a visit, a response), and at least PANEL_MIN_DAY. */
export function panelDomain(
  lane: Lane,
  visits: readonly VisitTick[],
  responses: readonly ResponseMark[],
): [number, number] {
  return [
    Math.min(1, ...visits.map((v) => v.day)),
    Math.max(
      PANEL_MIN_DAY,
      lane.lastDay,
      ...visits.map((v) => v.day),
      ...responses.map((r) => r.day),
    ),
  ];
}

/**
 * Rows for labels that may not overlap: each label (centre x, width) goes into the first row
 * whose last label ends at least `gap` before it starts; a new row is opened when none has room.
 * Labels are taken in the order given (left to right).
 */
export function staggerRows(
  labels: readonly { x: number; width: number }[],
  gap: number,
): number[] {
  const ends: number[] = [];
  return labels.map(({ x, width }) => {
    const left = x - width / 2;
    let row = ends.findIndex((e) => e + gap <= left);
    if (row < 0) {
      row = ends.length;
      ends.push(0);
    }
    ends[row] = x + width / 2;
    return row;
  });
}

// ---------- the cohort's patient timeline (Step 44c) ----------

/**
 * A patient of the OSKELAN-RW cohort as a lane of the same model: day 1 is the index date (the
 * advanced diagnosis, INDEXDT), the bars are the derived treatment lines of ADLOT (LOTSDT to
 * LOTEDT, the last administration; never open: a line has no "ongoing" in the records), the end
 * mark a recorded death (DTHDT) or else the last record of any kind (LSTRECDT, `last`).
 */
export function cohortLane(adsl: Row, lots: readonly Row[]): Lane {
  const usubjid = str(adsl['USUBJID']) ?? '';
  const origin = num(adsl['INDEXDT']);
  if (origin === null) throw new LaneError(`${usubjid}: no INDEXDT`);
  const dth = num(adsl['DTHDT']);
  const last = num(adsl['LSTRECDT']);
  const endDate = dth ?? last;
  if (endDate === null) throw new LaneError(`${usubjid}: without DTHDT or LSTRECDT`);
  const bars: Bar[] = [...lots]
    .sort((a, b) => (num(a['LOT']) ?? 0) - (num(b['LOT']) ?? 0))
    .map((l) => {
      const start = num(l['LOTSDT']);
      const end = num(l['LOTEDT']);
      if (start === null || end === null) throw new LaneError(`${usubjid}: a line without dates`);
      return {
        kind: 'lot',
        start,
        end,
        startDay: dayOf(start, origin),
        endDay: dayOf(end, origin),
        startIso: isoOf(start),
        endIso: isoOf(end),
        open: false,
        value: str(l['REGCLASS']),
        line: num(l['LOT']) ?? undefined,
      };
    });
  const endDay = dayOf(endDate, origin);
  return {
    usubjid,
    arm: null,
    randdt: origin,
    endDay,
    lastDay: Math.max(endDay, ...bars.map((b) => b.endDay)),
    treatmentDays: bars.reduce((a, b) => a + b.end - b.start + 1, 0),
    bars,
    marks: [
      {
        kind: dth !== null ? 'death' : 'last',
        date: endDate,
        day: endDay,
        iso: isoOf(endDate),
        value: null,
      },
    ],
  };
}

/** A visit of a cohort patient (CDM visit_occurrence): its date and kind (0 outpatient, 1
 * treatment day, 2 inpatient: `pipeline/rwd/visits.ts` VISIT_KINDS). */
export interface CohortVisit {
  date: number;
  day: number;
  iso: string;
  kind: number;
}

/** A stretch without any visit longer than `COHORT_GAP_DAYS`: from one visit to the next. */
export interface CohortGap {
  from: CohortVisit;
  to: CohortVisit;
  /** Days between the two visits. */
  days: number;
}

/** A stretch of more than this many days between two visits is a long gap: longer than any
 * planned interval (off treatment every 60 to 120 days; docs/rwd-data-spec.md §5). */
export const COHORT_GAP_DAYS = 180;

/** A cohort lane's axis starts this many days before the index date: the entry visit (at most 75
 * days before it) is drawn; an earlier visit (on a first diagnosis months or years before) is not
 * drawn, only counted (`cohortDomain`). */
export const COHORT_LEAD_DAYS = 90;

export function cohortVisits(
  days: ArrayLike<number>,
  kinds: ArrayLike<number>,
  from: number,
  to: number,
  origin: number,
): CohortVisit[] {
  const out: CohortVisit[] = [];
  for (let j = from; j < to; j++) {
    const d = days[j]!;
    out.push({ date: d, day: dayOf(d, origin), iso: isoOf(d), kind: kinds[j]! });
  }
  return out;
}

/** The long gaps between consecutive visits (of different dates), in date order. */
export function cohortGaps(visits: readonly CohortVisit[]): CohortGap[] {
  const out: CohortGap[] = [];
  for (let j = 1; j < visits.length; j++) {
    const days = visits[j]!.date - visits[j - 1]!.date;
    if (days > COHORT_GAP_DAYS) out.push({ from: visits[j - 1]!, to: visits[j]!, days });
  }
  return out;
}

/** A cohort lane's domain: from `COHORT_LEAD_DAYS` before day 1 (or the first visit, when later)
 * to the last day anything of the patient reaches, and at least PANEL_MIN_DAY; with the visits
 * before the domain's start (not drawn). */
export function cohortDomain(
  lane: Lane,
  visits: readonly CohortVisit[],
): { domain: [number, number]; before: CohortVisit[] } {
  const start = 1 - COHORT_LEAD_DAYS;
  const before = visits.filter((v) => v.day < start);
  const shown = visits.filter((v) => v.day >= start);
  return {
    domain: [
      Math.max(start, Math.min(1, ...shown.map((v) => v.day))),
      Math.max(PANEL_MIN_DAY, lane.lastDay, ...shown.map((v) => v.day)),
    ],
    before,
  };
}
