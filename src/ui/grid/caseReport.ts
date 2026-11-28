/**
 * The case report of one subject: their CDASH forms by visit. Visits are ordered by the subject's
 * SDTM SV records (VISIT -> VISITNUM), never by name or date text. Forms collected without a
 * visit have their own section, by form number. A record whose visit has no SV record (a
 * survival contact that was attempted but not reached is not a visit, SDTM rule M-SV) is listed
 * after the visits, in dataset order; only a record that the SV skip rule of the specification
 * leaves out may go there, any other record without a visit number throws. Every record of the
 * subject appears exactly once.
 */
import type { GridData, GridTable } from './dataset.ts';
import { tableKey } from './dataset.ts';

export interface FormBlock {
  table: GridTable;
  /** Row indexes of the subject's records of this form (in this visit), in dataset order. */
  rows: number[];
}
export interface VisitBlock {
  visit: string;
  /** SV VISITNUM; null for a contact that is not a visit. */
  visitnum: number | null;
  /** VISDAT as on the form. */
  date: string | null;
  forms: FormBlock[];
}
export interface CaseReport {
  usubjid: string;
  visits: VisitBlock[];
  /** Records whose visit is not in SV. */
  contacts: VisitBlock[];
  /** Forms without a visit. */
  noVisit: FormBlock[];
}

/** The fields shown under a form heading: everything but the subject and visit keys, which the
 * section heading already gives. */
export const SHOWN_EXCEPT = new Set(['SITEID', 'SUBJID', 'VISIT', 'VISDAT']);

export function caseReport(grid: GridData, usubjid: string): CaseReport {
  const sv = grid.byKey.get(tableKey('sdtm', 'SV'));
  const visitnum = new Map<string, number>();
  for (const i of sv?.index.bySubject.get(usubjid) ?? []) {
    const r = sv!.index.rows[i]!;
    if (typeof r['VISIT'] === 'string' && typeof r['VISITNUM'] === 'number')
      visitnum.set(r['VISIT'], r['VISITNUM']);
  }
  const visits = new Map<string, VisitBlock>();
  const contacts = new Map<string, VisitBlock>();
  const noVisit: FormBlock[] = [];
  for (const t of grid.tables) {
    if (t.meta.layer !== 'cdash') continue;
    const rows = t.index.bySubject.get(usubjid) ?? [];
    if (!rows.length) continue;
    if (!t.meta.byVisit) {
      noVisit.push({ table: t, rows: [...rows] });
      continue;
    }
    for (const i of rows) {
      const r = t.index.rows[i]!;
      const name = String(r['VISIT']);
      const num = visitnum.get(name);
      // a record whose visit has no SV record must be one the M-SV rule leaves out; any other
      // is an error, never put aside quietly
      if (num === undefined && !skipped(grid, t.meta.table, r))
        throw new CaseReportError(
          `${usubjid}: ${t.meta.table} record ${i} has visit ${name}, which is not in SV`,
        );
      const into = num === undefined ? contacts : visits;
      let v = into.get(name);
      if (!v) {
        v = {
          visit: name,
          visitnum: num ?? null,
          date: typeof r['VISDAT'] === 'string' ? r['VISDAT'] : null,
          forms: [],
        };
        into.set(name, v);
      }
      const last = v.forms[v.forms.length - 1];
      if (last?.table === t) last.rows.push(i);
      else v.forms.push({ table: t, rows: [i] });
    }
  }
  const order = (b: VisitBlock[]) =>
    b.map((v) => ({
      ...v,
      forms: [...v.forms].sort((a, c) => formOrder(grid, a) - formOrder(grid, c)),
    }));
  return {
    usubjid,
    visits: order([...visits.values()].sort((a, b) => a.visitnum! - b.visitnum!)),
    contacts: order([...contacts.values()]),
    noVisit,
  };
}

export class CaseReportError extends Error {}

/** Whether a record matches a skip rule of SV (spec/sdtm.json): not a visit by M-SV. */
function skipped(grid: GridData, form: string, r: Record<string, unknown>): boolean {
  return grid.svSkip.some(
    (k) => k.form === form && Object.entries(k.where).every(([f, v]) => r[f] === v),
  );
}

const formOrder = (grid: GridData, f: FormBlock) => grid.tables.indexOf(f.table);
