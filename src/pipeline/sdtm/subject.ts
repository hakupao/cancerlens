import { crfToDays } from './dates.ts';
import type { CdashInput, FieldRef, Row, SdtmSpec, Skip, Where } from './types.ts';

/** Everything the mapping needs to know about one subject, built once from the CDASH forms. */
export interface Subject {
  key: string;
  SITEID: string;
  SUBJID: string;
  forms: Map<string, Row[]>;
  rows: (form: string) => Row[];
  consent: number | null;
  randomization: number | null;
  firstDose: number | null;
  lastDose: number | null;
  randomized: boolean;
  treated: boolean;
  /** RFSTDTC as days: the first dose; null if never dosed (screen failures included). */
  referenceStart: number | null;
  /** Per-subject results a derive function computes once and reuses (see `memo`). */
  cache: Map<string, unknown>;
}

/** The value of `make()` for this subject, computed on first use. */
export function memo<T>(s: Subject, key: string, make: () => T): T {
  if (!s.cache.has(key)) s.cache.set(key, make());
  return s.cache.get(key) as T;
}

export const matches = (row: Row, where: Where): boolean =>
  Object.entries(where).every(([k, v]) => row[k] === v);

export const skipped = (form: string, row: Row, skip: readonly Skip[]): boolean =>
  skip.some((s) => s.form === form && matches(row, s.where));

const subjectKey = (r: Row) => `${String(r['SITEID'])}|${String(r['SUBJID'])}`;

function datesOf(s: Subject, ref: FieldRef): number[] {
  const out: number[] = [];
  for (const r of s.rows(ref.form)) {
    const d = crfToDays(r[ref.field]);
    if (d !== null) out.push(d);
  }
  return out;
}

/** A stand-in subject for dataset-level records (RELREC), which belong to no subject. */
export function noSubject(): Subject {
  return {
    key: '',
    SITEID: '',
    SUBJID: '',
    forms: new Map(),
    rows: () => [],
    consent: null,
    randomization: null,
    firstDose: null,
    lastDose: null,
    randomized: false,
    treated: false,
    referenceStart: null,
    cache: new Map(),
  };
}

/** Subjects in screening order (F01 order); a subject with records but no F01 comes last. */
export function buildSubjects(cdash: CdashInput, spec: SdtmSpec): Subject[] {
  const by = new Map<string, Map<string, Row[]>>();
  const order: string[] = [];
  const add = (form: string, r: Row) => {
    const k = subjectKey(r);
    let m = by.get(k);
    if (!m) {
      by.set(k, (m = new Map()));
      order.push(k);
    }
    const list = m.get(form);
    if (list) list.push(r);
    else m.set(form, [r]);
  };
  for (const r of cdash.forms['F01'] ?? []) add('F01', r);
  const forms = Object.keys(cdash.forms).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const f of forms) if (f !== 'F01') for (const r of cdash.forms[f] ?? []) add(f, r);

  const { reference } = spec;
  return order.map((key) => {
    const fm = by.get(key) as Map<string, Row[]>;
    const [SITEID, SUBJID] = key.split('|') as [string, string];
    const s: Subject = {
      key,
      SITEID,
      SUBJID,
      forms: fm,
      rows: (form) => fm.get(form) ?? [],
      consent: null,
      randomization: null,
      firstDose: null,
      lastDose: null,
      randomized: false,
      treated: false,
      referenceStart: null,
      cache: new Map(),
    };
    s.consent = datesOf(s, reference.consent)[0] ?? null;
    s.randomized = s.rows(reference.randomization.form).length > 0;
    s.randomization = datesOf(s, reference.randomization)[0] ?? null;
    const starts = datesOf(s, reference.exposureStart);
    const ends = datesOf(s, reference.exposureEnd);
    s.treated = starts.length > 0;
    s.firstDose = starts.length > 0 ? Math.min(...starts) : null;
    s.lastDose = ends.length > 0 ? Math.max(...ends) : null;
    s.referenceStart = s.treated ? s.firstDose : null;
    return s;
  });
}
