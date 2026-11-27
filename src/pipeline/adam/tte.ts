/**
 * Time-to-event and response algorithms of data-spec §5.2 / §5.3 on whole days. Pure functions of
 * numbers: the derive functions (derive.ts) collect the inputs from SDTM / ADaM records.
 */

export interface Schedule {
  /** Planned assessment days of the first phase (day 1 = randomization). */
  firstDays: number[];
  /** After the last of firstDays, one planned assessment every this many days. */
  thenEvery: number;
  /** Visit window added to a planned day (gap rule). */
  window: number;
  /** An assessment farther than this from every planned day is unscheduled (floor slot). */
  unscheduled: number;
}

/** Planned study day of a slot; slot 0 is randomization (day 1). */
export function plannedDay(sc: Schedule, slot: number): number {
  if (slot <= 0) return 1;
  if (slot <= sc.firstDays.length) return sc.firstDays[slot - 1] as number;
  const last = sc.firstDays[sc.firstDays.length - 1] as number;
  return last + sc.thenEvery * (slot - sc.firstDays.length);
}

/**
 * Slot of an assessment on study day `day`: the nearest planned day (a tie takes the earlier
 * slot); more than `unscheduled` days from every planned day -> the last planned day before it.
 */
export function slotOf(sc: Schedule, day: number): number {
  let lo = 0;
  while (plannedDay(sc, lo + 1) <= day) lo += 1;
  const dLo = day - plannedDay(sc, lo);
  const dHi = plannedDay(sc, lo + 1) - day;
  const nearest = dLo <= dHi ? lo : lo + 1;
  return Math.min(dLo, dHi) > sc.unscheduled ? lo : nearest;
}

export interface Assessment {
  adt: number;
  avalc: string;
  seq: number;
}

export interface TteInput {
  /** Randomization date: day 1 of the protocol schedule. */
  randdt: number;
  /** Time origin (RANDDT for PFS / OS, first response for DoR). */
  startdt: number;
  /** What the origin is, for the censoring description when no assessment qualifies. */
  startDesc: { desc: string; dom: string; variable: string; seq: number | null };
  dcutdt: number;
  ovr: Assessment[];
  dthdt: number | null;
  dthSeq: number | null;
  nactdt: number | null;
}

export interface TteResult {
  STARTDT: number;
  ADT: number;
  CNSR: 0 | 1;
  EVNTDESC: string;
  CNSDTDSC: string | null;
  SRCDOM: string;
  SRCVAR: string;
  SRCSEQ: number | null;
  /** Which of the ordered rules (1-6) decided. */
  rule: number;
}

const ADEQUATE = new Set(['CR', 'PR', 'SD', 'PD']);

/** Date of the first PD on or before the cut-off, or null. */
export function firstPd(
  ovr: readonly { adt: number; avalc: string }[],
  dcutdt: number,
): number | null {
  return ovr.find((a) => a.avalc === 'PD' && a.adt <= dcutdt)?.adt ?? null;
}

/**
 * The last day on which a response assessment counts: the earliest of the first PD, the start of
 * new anticancer therapy (an assessment on that day still counts) and the cut-off. The one
 * definition behind ADRS ANL01FL, BOR / CBOR, the ADTR best change and PFS rule 1.
 */
export function assessmentEnd(pddt: number | null, nactdt: number | null, dcutdt: number): number {
  return Math.min(pddt ?? Infinity, nactdt ?? Infinity, dcutdt);
}

/** PFS rules 1-6 of data-spec §5.2 (DoR: the same rules after STARTDT; rule 6 cannot occur). */
export function progressionFree(x: TteInput, sc: Schedule): TteResult {
  const adequate = x.ovr.filter(
    (a) => ADEQUATE.has(a.avalc) && a.adt <= x.dcutdt && a.adt >= x.startdt,
  );
  const laad = (d: number) => {
    let best: Assessment | null = null;
    for (const a of adequate) if (a.adt <= d && (!best || a.adt >= best.adt)) best = a;
    return best;
  };
  const pd = adequate.find((a) => a.avalc === 'PD') ?? null;
  const death = x.dthdt !== null && x.dthdt <= x.dcutdt ? x.dthdt : null;
  const event = Math.min(pd?.adt ?? Infinity, death ?? Infinity);
  const censorAt = (a: Assessment | null, rule: number, desc: string): TteResult =>
    a
      ? {
          STARTDT: x.startdt,
          ADT: a.adt,
          CNSR: 1,
          EVNTDESC: desc,
          CNSDTDSC: 'LAST ADEQUATE ASSESSMENT',
          SRCDOM: 'RS',
          SRCVAR: 'RSDTC',
          SRCSEQ: a.seq,
          rule,
        }
      : {
          STARTDT: x.startdt,
          ADT: x.startdt,
          CNSR: 1,
          EVNTDESC: desc,
          CNSDTDSC: x.startDesc.desc,
          SRCDOM: x.startDesc.dom,
          SRCVAR: x.startDesc.variable,
          SRCSEQ: x.startDesc.seq,
          rule,
        };
  // 1: new anticancer therapy before PD or death
  if (x.nactdt !== null && x.nactdt < event) {
    return censorAt(
      laad(assessmentEnd(null, x.nactdt, x.dcutdt)),
      1,
      'NEW ANTICANCER THERAPY BEFORE PD',
    );
  }
  // 2: event after >= 2 missed scheduled assessments (slots on the protocol schedule). A death on
  // STARTDT has missed none: for DoR that day is the first-response scan, itself an adequate
  // assessment, which LAAD(E - 1) cannot see (for PFS, day 1 is always inside the limit).
  if (event !== Infinity && death !== x.startdt) {
    const before = laad(event - 1);
    const k = before ? slotOf(sc, before.adt - x.randdt + 1) : 0;
    if (event - x.randdt + 1 > plannedDay(sc, k + 2) + sc.window) {
      return censorAt(before, 2, 'EVENT AFTER >= 2 MISSED ASSESSMENTS');
    }
  }
  // 3: progression (on or before death)
  if (pd && (death === null || pd.adt <= death)) {
    return {
      STARTDT: x.startdt,
      ADT: pd.adt,
      CNSR: 0,
      EVNTDESC: 'DISEASE PROGRESSION',
      CNSDTDSC: null,
      SRCDOM: 'RS',
      SRCVAR: 'RSDTC',
      SRCSEQ: pd.seq,
      rule: 3,
    };
  }
  // 4: death without prior PD
  if (death !== null) {
    return {
      STARTDT: x.startdt,
      ADT: death,
      CNSR: 0,
      EVNTDESC: 'DEATH',
      CNSDTDSC: null,
      SRCDOM: 'DD',
      SRCVAR: 'DDDTC',
      SRCSEQ: x.dthSeq,
      rule: 4,
    };
  }
  // 5 / 6: no event
  const last = laad(x.dcutdt);
  if (last) return censorAt(last, 5, 'LAST ADEQUATE ASSESSMENT');
  return censorAt(null, 6, 'NO POST-BASELINE ASSESSMENT');
}

/** OS: death on or before the cut-off, else censored at the last known alive date. */
export function overallSurvival(
  x: { randdt: number; dcutdt: number; dthdt: number | null; dthSeq: number | null },
  lstalvdt: number,
): TteResult {
  if (x.dthdt !== null && x.dthdt <= x.dcutdt) {
    return {
      STARTDT: x.randdt,
      ADT: x.dthdt,
      CNSR: 0,
      EVNTDESC: 'DEATH',
      CNSDTDSC: null,
      SRCDOM: 'DD',
      SRCVAR: 'DDDTC',
      SRCSEQ: x.dthSeq,
      rule: 4,
    };
  }
  return {
    STARTDT: x.randdt,
    ADT: lstalvdt,
    CNSR: 1,
    EVNTDESC: 'LAST KNOWN ALIVE',
    CNSDTDSC: 'LAST KNOWN ALIVE',
    SRCDOM: 'ADSL',
    SRCVAR: 'LSTALVDT',
    SRCSEQ: null,
    rule: 5,
  };
}

export interface BorResult {
  AVALC: 'CR' | 'PR' | 'SD' | 'PD' | 'NE';
  ADT: number | null;
  SRCSEQ: number | null;
}

/**
 * Best overall response (data-spec §5.3) over the responses with ADT <= assessmentEnd (the
 * first PD, NACTDT, DCUTDT). Unconfirmed: CR > PR > SD (>= `sdMin` days from randomization, day 1 = RANDDT) > PD
 * > NE. Confirmed: a CR (PR) counts only when a later CR (CR or PR) at least `confirm` days
 * later follows; an unconfirmed CR / PR then counts as SD if the SD minimum is met.
 */
export function bestResponse(
  x: { randdt: number; dcutdt: number; nactdt: number | null; ovr: Assessment[] },
  opts: { confirmed: boolean; sdMin: number; confirm: number },
): BorResult {
  const pddt = firstPd(x.ovr, x.dcutdt);
  const pd = x.ovr.find((a) => a.avalc === 'PD' && a.adt === pddt) ?? null;
  const end = assessmentEnd(pddt, x.nactdt, x.dcutdt);
  const win = x.ovr.filter((a) => a.adt <= end);
  const day = (a: Assessment) => a.adt - x.randdt + 1;
  const hit = (avalc: BorResult['AVALC'], a: Assessment): BorResult => ({
    AVALC: avalc,
    ADT: a.adt,
    SRCSEQ: a.seq,
  });
  const confirmedBy = (a: Assessment, ok: string[]) =>
    win.some((b) => b.adt - a.adt >= opts.confirm && ok.includes(b.avalc));
  const cr = win.find((a) => a.avalc === 'CR' && (!opts.confirmed || confirmedBy(a, ['CR'])));
  if (cr) return hit('CR', cr);
  const pr = win.find(
    (a) =>
      (opts.confirmed ? a.avalc === 'CR' || a.avalc === 'PR' : a.avalc === 'PR') &&
      (!opts.confirmed || confirmedBy(a, ['CR', 'PR'])),
  );
  if (pr) return hit('PR', pr);
  const sdLike = opts.confirmed ? ['CR', 'PR', 'SD'] : ['SD'];
  const sd = win.find((a) => sdLike.includes(a.avalc) && day(a) >= opts.sdMin);
  if (sd) return hit('SD', sd);
  if (pd && pd.adt <= end) return hit('PD', pd);
  return { AVALC: 'NE', ADT: null, SRCSEQ: null };
}

/** 100 * num / den rounded to 0.1, halves away from zero, in integer arithmetic (never -0). */
export function percent(num: number, den: number): number | null {
  if (den === 0) return null;
  if (!Number.isInteger(num) || !Number.isInteger(den)) {
    throw new Error(`percent: ${num} / ${den} are not whole numbers`);
  }
  const n = Math.abs(num) * 1000;
  const d = Math.abs(den);
  const tenths = Math.floor((2 * n + d) / (2 * d));
  if (tenths === 0) return 0;
  return (num < 0 !== den < 0 ? -tenths : tenths) / 10;
}
