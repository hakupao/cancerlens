/**
 * Every patient's visit dates from the CDM (`visit_occurrence`), in a compact form the browser
 * worker can hand to the page without the rest of the CDM: the patient timeline of the cohort's
 * search page draws them (Step 44c). The analysis datasets carry no visit; the source and CDM
 * layers stay in the worker (Step 44a), so only these three arrays travel with them.
 */
import { isoDays, type RwdCdm } from './cdm.ts';
import { conceptByCode } from './design.ts';

/** The visit kinds, by their demo concept: outpatient, treatment day, inpatient stay. */
export const VISIT_KINDS = ['OSK-VIS-OP', 'OSK-VIS-TX', 'OSK-VIS-IP'] as const;

/**
 * Person `i` (the i-th CDM person) has the visits `offsets[i]` to `offsets[i + 1] − 1`: `days[j]`
 * is the date (whole days since 1970-01-01) and `kinds[j]` the place of its kind in
 * `VISIT_KINDS`, by date then kind. `persons[i]` is that person's source identifier
 * (`person_source_value`, ADSL `SUBJID`): the page finds a patient's visits by it, never by
 * the order of the rows (`visitsOf`).
 */
export interface RwdVisits {
  persons: string[];
  offsets: Int32Array;
  days: Int32Array;
  kinds: Uint8Array;
}

export function visitIndex(cdm: RwdCdm): RwdVisits {
  const persons = cdm.tables.person;
  const at = new Map(persons.map((p, i) => [p['person_id'] as number, i]));
  const kindOf = new Map(
    VISIT_KINDS.map((code, k) => {
      const c = conceptByCode(code);
      if (!c) throw new Error(`rwd: no concept ${code}`);
      return [c.id, k] as const;
    }),
  );
  const per: { day: number; kind: number }[][] = persons.map(() => []);
  for (const v of cdm.tables.visit_occurrence) {
    const i = at.get(v['person_id'] as number);
    const kind = kindOf.get(v['visit_concept_id'] as number);
    if (i === undefined || kind === undefined)
      throw new Error('rwd: visit without a person or kind');
    per[i]!.push({ day: isoDays(String(v['visit_start_date'])), kind });
  }
  const offsets = new Int32Array(persons.length + 1);
  const days = new Int32Array(cdm.tables.visit_occurrence.length);
  const kinds = new Uint8Array(days.length);
  let j = 0;
  per.forEach((list, i) => {
    offsets[i] = j;
    list.sort((a, b) => a.day - b.day || a.kind - b.kind);
    for (const v of list) {
      days[j] = v.day;
      kinds[j] = v.kind;
      j++;
    }
  });
  offsets[persons.length] = j;
  return { persons: persons.map((p) => String(p['person_source_value'])), offsets, days, kinds };
}

/** The visits of the patient whose ADSL `SUBJID` is `subjid` (the range of `days` / `kinds`);
 * empty when the data has no such person. The index is made once per visits object. */
const INDEX = new WeakMap<RwdVisits, Map<string, number>>();
export function visitsOf(v: RwdVisits, subjid: string): { from: number; to: number } {
  let m = INDEX.get(v);
  if (!m) INDEX.set(v, (m = new Map(v.persons.map((p, i) => [p, i]))));
  const i = m.get(subjid);
  return i === undefined ? { from: 0, to: 0 } : { from: v.offsets[i]!, to: v.offsets[i + 1]! };
}
