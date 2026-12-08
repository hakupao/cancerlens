/**
 * The grid model: the only place of the interface that does table arithmetic. Pure functions on
 * plain rows (no DOM), unit-tested in src/ui/grid/model.test.ts and checked against the engine.
 *
 * - Rows shown: the records of the subjects in scope (the current group, or all), in dataset
 *   order. Records that belong to no subject (SDTM RELREC) are shown in either scope, and not
 *   while one subject is selected. A selected subject overrides the scope.
 * - Sort: numbers first by value, then strings by code point (the engine's `compareValues`),
 *   missing last in both directions, stable (equal values keep the dataset order); CDASH dates
 *   by the ISO date they stand for, visit names (VISIT, AVISIT) by their SDTM visit number, so
 *   CYCLE 2 comes before CYCLE 10 (`sortKey`, `visitOrder`).
 * - Groups (one column at a time): registry values in registry order, then any other value in
 *   value order (CDASH dates in time order and visits in visit order, as they sort), the missing
 *   group last. Each group
 *   has its records, its distinct subjects and, for each quantity column, the arithmetic mean
 *   of its non-missing values (summed in dataset order) with their number n; no mean when n = 0.
 * - Bar scales: the minimum and maximum of a quantity column over the whole table, whatever the
 *   scope, subject or sort.
 * - Extents: the smallest and largest number of a column over the whole table, which alone set
 *   the histogram bins of the column headers (./distribution.ts); for a joined column, over the
 *   whole of ADSL (`binExtent`).
 * - Missing rows of a column among the rows shown (the headers' missing share of a column the
 *   engine does not count: every column outside the field registry).
 * - Cell text: one function for the cell, the copy and the CSV file.
 * - Joined columns: the ADSL value of each record's subject, under the column's name (`ADSL.SEX`),
 *   added once here (`joinColumns`) for the joined columns that are shown, so every function
 *   above reads them as any other column. A subject without an ADSL row has missing values.
 */
import { compareValues } from '../../engine/query/index.ts';
import { daysToIso } from '../../pipeline/sdtm/dates.ts';
import type { ColumnMeta, Row, Value } from './columns.ts';

/** A table with each row's subject, indexed once per data load. */
export interface TableIndex {
  rows: Row[];
  /** USUBJID of each row; null for a record of no subject. */
  subject: (string | null)[];
  /** Row indexes of each subject, in dataset order. */
  bySubject: Map<string, number[]>;
  /** Rows of no subject. */
  unowned: number[];
}

export function indexTable(rows: Row[], subjectOf: (r: Row) => string | null): TableIndex {
  const subject = rows.map(subjectOf);
  const bySubject = new Map<string, number[]>();
  const unowned: number[] = [];
  subject.forEach((s, i) => {
    if (s === null) unowned.push(i);
    else {
      const list = bySubject.get(s);
      if (list) list.push(i);
      else bySubject.set(s, [i]);
    }
  });
  return { rows, subject, bySubject, unowned };
}

/** The subject key of a CDASH form: (SITEID, SUBJID) to USUBJID, from the SDTM DM records.
 * SUBJID repeats between sites, so it is never a key on its own. */
export function cdashSubjects(dm: Row[]): (r: Row) => string | null {
  const map = new Map<string, string>();
  for (const d of dm)
    if (typeof d['USUBJID'] === 'string')
      map.set(`${String(d['SITEID'])}\u0000${String(d['SUBJID'])}`, d['USUBJID']);
  return (r) => map.get(`${String(r['SITEID'])}\u0000${String(r['SUBJID'])}`) ?? null;
}

/** USUBJID of an SDTM or ADaM record. */
export const usubjidOf = (r: Row): string | null =>
  typeof r['USUBJID'] === 'string' ? r['USUBJID'] : null;

/**
 * The table with the shown joined columns added to each row: the ADSL row of the record's subject
 * (`adsl` indexed by USUBJID), the value of the column's ADSL variable under the column's name;
 * missing when the record has no subject or the subject no ADSL row. With no joined column the
 * table itself is returned, untouched.
 */
export function joinColumns(
  ix: TableIndex,
  adsl: TableIndex,
  cols: readonly ColumnMeta[],
): TableIndex {
  if (!cols.length) return ix;
  const rows = ix.rows.map((r, i) => {
    const s = ix.subject[i];
    const at = s === null || s === undefined ? undefined : adsl.bySubject.get(s)?.[0];
    const from = at === undefined ? undefined : adsl.rows[at];
    const out: Row = { ...r };
    for (const c of cols) out[c.name] = from ? (from[c.joined!] ?? null) : null;
    return out;
  });
  return { ...ix, rows };
}

/** Which rows: every record, or those of the subjects of a group. */
export type Scope = { all: true } | { all: false; subjects: ReadonlySet<string> };

/**
 * The rows a choice selects, from the engine's evaluation of the current group: "all records"
 * needs no group; "current group" needs a group the engine evaluated. A group that could not be
 * evaluated is an error, never a silent fall back to every record.
 */
export function scopeFrom(
  choice: 'group' | 'all',
  evaluated: { ok: true; subjects: readonly string[] } | { ok: false },
): { scope: Scope; error: false } | { scope: Scope; error: true } {
  if (choice === 'all') return { scope: { all: true }, error: false };
  if (!evaluated.ok) return { scope: { all: false, subjects: new Set() }, error: true };
  return { scope: { all: false, subjects: new Set(evaluated.subjects) }, error: false };
}

/** Row indexes shown, in dataset order. */
export function selectRows(ix: TableIndex, scope: Scope, subject: string | null): number[] {
  if (subject !== null) return [...(ix.bySubject.get(subject) ?? [])];
  if (scope.all) return ix.rows.map((_, i) => i);
  const out: number[] = [];
  for (let i = 0; i < ix.rows.length; i++) {
    const s = ix.subject[i]!;
    if (s === null || scope.subjects.has(s)) out.push(i);
  }
  return out;
}

export interface Counts {
  /** Rows shown. */
  rows: number;
  /** Distinct subjects among them. */
  subjects: number;
  /** Rows of the whole table. */
  total: number;
}

/** Counts of a selection (rows from selectRows). */
export function countRows(ix: TableIndex, rows: readonly number[]): Counts {
  const seen = new Set<string>();
  for (const i of rows) {
    const s = ix.subject[i];
    if (s) seen.add(s);
  }
  return { rows: rows.length, subjects: seen.size, total: ix.rows.length };
}

/**
 * Whose rows a table's total is, for the end of the count line (Step 21 U7):
 * - `none`: no record of the table belongs to a patient (dataset-level records only);
 * - `screened`: it has records of patients never randomized (`notRandomized`), so its total
 *   counts more patients than the randomized ones (ADSL's 591 against the badge's 467);
 * - `outside`: it has records of patients outside the current group (`group`, its subjects);
 * - `all`: none of these (every record's patient is in the current group, or the group could not
 *   be evaluated: `group` null), so the total is just every record.
 */
export type Whose = 'none' | 'screened' | 'outside' | 'all';
export function whoseRows(
  ix: TableIndex,
  notRandomized: ReadonlySet<string>,
  group: ReadonlySet<string> | null,
): Whose {
  if (ix.bySubject.size === 0) return 'none';
  let outside = false;
  for (const s of ix.bySubject.keys()) {
    if (notRandomized.has(s)) return 'screened';
    if (group && !group.has(s)) outside = true;
  }
  return outside ? 'outside' : 'all';
}

/** Rows shown for a tab label, without building the list. */
export function countFor(ix: TableIndex, scope: Scope, subject: string | null): number {
  if (subject !== null) return ix.bySubject.get(subject)?.length ?? 0;
  if (scope.all) return ix.rows.length;
  let n = ix.unowned.length;
  for (const s of scope.subjects) n += ix.bySubject.get(s)?.length ?? 0;
  return n;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export class SortKeyError extends Error {}

/** The visit number of each visit name, from the SDTM SV records (the same name has the same
 * number for every subject). */
export type VisitOrder = ReadonlyMap<string, number>;
export function visitOrder(sv: readonly Row[]): VisitOrder {
  const order = new Map<string, number>();
  for (const r of sv) {
    const name = r['VISIT'];
    const num = r['VISITNUM'];
    if (typeof name === 'string' && typeof num === 'number' && !order.has(name))
      order.set(name, num);
  }
  return order;
}
const VISIT_COLUMNS = new Set(['VISIT', 'AVISIT']);

/**
 * The key a value sorts by. A CDASH date (`DD-MON-YYYY`, or `UN-MON-YYYY` when the day is not
 * known) sorts as its ISO text (`YYYY-MM-DD`, `YYYY-MM`), so dates sort in time order and an
 * unknown day comes before the known days of its month, as in the SDTM `--DTC` columns. Any other
 * spelling of a CDASH date is an error. A visit name (a VISIT or AVISIT column) sorts as its
 * visit number in `visits`; a name not there, as stored. Every other value sorts as stored. Only
 * the order uses this key: the cell text, the copy, the CSV and the groups keep the value as
 * written.
 */
export function sortKey(col: ColumnMeta, v: Value, visits?: VisitOrder): Value {
  if (visits && typeof v === 'string' && VISIT_COLUMNS.has(col.name)) return visits.get(v) ?? v;
  if (v === null || col.dateStorage !== 'crf') return v;
  const m = typeof v === 'string' ? /^(\d\d|UN)-([A-Z]{3})-(\d{4})$/.exec(v) : null;
  const month = m ? MONTHS.indexOf(m[2]!) + 1 : 0;
  if (!m || month === 0 || (m[1] !== 'UN' && (Number(m[1]) < 1 || Number(m[1]) > 31)))
    throw new SortKeyError(`${col.id}: ${JSON.stringify(v)} is not a CRF date (DD-MON-YYYY)`);
  const ym = `${m[3]}-${String(month).padStart(2, '0')}`;
  return m[1] === 'UN' ? ym : `${ym}-${m[1]}`;
}

export type SortDir = 'asc' | 'desc';
export interface Sort {
  column: string;
  dir: SortDir;
}

/**
 * The direction of a column header's first click (D58 ⑦): largest first for a measurement (a
 * number that is not a code, a key, a sequence, a study day, a visit number or a date), smallest
 * first for everything else. Codes: a number whose name ends in N beside a column of the same
 * name without it (PARAMN, AVISITN, AGEGR1N); a number beside its text version (AVAL beside
 * AVALC in ADRS, RSSTRESN beside RSSTRESC) unless it is a measured quantity; a dictionary code
 * (*CD); a visit number (VISITNUM). `names`: every column the table can
 * show; `keys`: its key variables.
 */
export function firstSortDir(
  col: ColumnMeta,
  names: readonly string[],
  keys: readonly string[],
): SortDir {
  const n = col.name;
  // a number beside its text (not a measured quantity): AVAL beside AVALC, RSSTRESN beside
  // RSSTRESC; TRSTRESN, a diameter, is a quantity
  const besideText =
    col.render !== 'quantity' &&
    (names.includes(`${n}C`) || (n.endsWith('N') && names.includes(`${n.slice(0, -1)}C`)));
  const code =
    col.type !== 'Num' ||
    ['subject', 'date', 'category', 'flag'].includes(col.render) ||
    /(SEQ|DY|CD|NUM)$/.test(n) ||
    (n.endsWith('N') && names.includes(n.slice(0, -1))) ||
    besideText ||
    keys.includes(n);
  return code ? 'asc' : 'desc';
}

/** Rows ordered by one column: stable, missing last in both directions. */
export function sortRows(
  ix: TableIndex,
  rows: readonly number[],
  col: ColumnMeta,
  dir: SortDir,
  visits?: VisitOrder,
): number[] {
  const present: { i: number; k: Value }[] = [];
  const absent: number[] = [];
  for (const i of rows) {
    const k = sortKey(col, ix.rows[i]![col.name] ?? null, visits);
    if (k === null) absent.push(i);
    else present.push({ i, k });
  }
  const sign = dir === 'asc' ? 1 : -1;
  present.sort((a, b) => sign * compareValues(a.k, b.k) || a.i - b.i);
  return [...present.map((p) => p.i), ...absent];
}

export interface Mean {
  mean: number | null;
  n: number;
}
export interface Group {
  /** The value (null: missing). */
  key: Value;
  /** Rows of the group, in display order. */
  rows: number[];
  records: number;
  subjects: number;
  /** Mean of each quantity column, by column name. */
  means: Record<string, Mean>;
}

/** The order of group keys of a column: listed values first, then value order. */
function keyOrder(col: ColumnMeta, keys: Value[], visits?: VisitOrder): Value[] {
  const listed = col.values ?? [];
  const present = new Set(keys.map((k) => JSON.stringify(k)));
  const first = listed.filter((v) => present.has(JSON.stringify(v)));
  const inList = new Set(first.map((v) => JSON.stringify(v)));
  const rest = keys
    .filter((k) => k !== null && !inList.has(JSON.stringify(k)))
    .sort((a, b) => compareValues(sortKey(col, a, visits), sortKey(col, b, visits)));
  return [...first, ...rest, ...(present.has('null') ? [null] : [])];
}

/**
 * Groups of the shown rows by one column. `rows` is the selection in dataset order (means are
 * summed in that order); `ordered` is the same rows in display order (the rows of each group
 * keep it). Only groups with rows are returned.
 */
export function groupRows(
  ix: TableIndex,
  rows: readonly number[],
  ordered: readonly number[],
  col: ColumnMeta,
  quantities: readonly ColumnMeta[],
  visits?: VisitOrder,
): Group[] {
  const by = new Map<string, { key: Value; members: number[] }>();
  for (const i of rows) {
    const key = ix.rows[i]![col.name] ?? null;
    const k = JSON.stringify(key);
    const g = by.get(k);
    if (g) g.members.push(i);
    else by.set(k, { key, members: [i] });
  }
  const pos = new Map<number, number>();
  ordered.forEach((i, p) => pos.set(i, p));
  return keyOrder(
    col,
    [...by.values()].map((g) => g.key),
    visits,
  ).map((key) => {
    const g = by.get(JSON.stringify(key))!;
    const means: Record<string, Mean> = {};
    for (const q of quantities) {
      let sum = 0;
      let n = 0;
      for (const i of g.members) {
        const v = ix.rows[i]![q.name];
        if (typeof v === 'number') {
          sum += v;
          n++;
        }
      }
      means[q.name] = { mean: n > 0 ? sum / n : null, n };
    }
    const subjects = new Set<string>();
    for (const i of g.members) {
      const s = ix.subject[i];
      if (s) subjects.add(s);
    }
    return {
      key,
      rows: [...g.members].sort((a, b) => pos.get(a)! - pos.get(b)!),
      records: g.members.length,
      subjects: subjects.size,
      means,
    };
  });
}

/** One line of the grid: a group header or a record. */
export type Item = { group: number } | { row: number };

/** The lines shown: rows, or groups with the rows of the expanded ones. */
export function lines(
  ordered: readonly number[],
  groups: readonly Group[] | null,
  expanded: ReadonlySet<string>,
): Item[] {
  if (!groups) return ordered.map((row) => ({ row }));
  const out: Item[] = [];
  groups.forEach((g, gi) => {
    out.push({ group: gi });
    if (expanded.has(groupId(g.key))) for (const row of g.rows) out.push({ row });
  });
  return out;
}

/** A stable id of a group key (for the expanded set). */
export const groupId = (key: Value): string => JSON.stringify(key);

/** The detail rows in display order (collapsed groups included): what CSV and copy see. */
export function detailRows(ordered: readonly number[], groups: readonly Group[] | null): number[] {
  return groups ? groups.flatMap((g) => g.rows) : [...ordered];
}

export interface Scale {
  min: number;
  max: number;
}
/** Bar scales of the quantity columns over the whole table: from 0, so a column with negative
 * values extends to the left. Columns without a value have no scale. */
export function scales(ix: TableIndex, quantities: readonly ColumnMeta[]): Record<string, Scale> {
  const out: Record<string, Scale> = {};
  for (const q of quantities) {
    let min = 0;
    let max = 0;
    let any = false;
    for (const r of ix.rows) {
      const v = r[q.name];
      if (typeof v !== 'number') continue;
      any = true;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (any && max > min) out[q.name] = { min, max };
  }
  return out;
}

export interface Extent extends Scale {
  /** Every value is a whole number. */
  integers: boolean;
}
/** The smallest and largest number of a column over the whole table (numbers, and ADaM dates
 * as whole days), and whether every value is a whole number; null when no row has a number. */
export function extent(ix: TableIndex, col: ColumnMeta): Extent | null {
  let min = Infinity;
  let max = -Infinity;
  let integers = true;
  for (const r of ix.rows) {
    const v = r[col.name];
    if (typeof v !== 'number') continue;
    if (v < min) min = v;
    if (v > max) max = v;
    if (!Number.isInteger(v)) integers = false;
  }
  return min <= max ? { min, max, integers } : null;
}

/** The extent that sets a column's bins: a joined column's is its ADSL variable's over the whole
 * of ADSL, so its bins and periods are those of the ADSL table (a subject-level dimension spreads
 * its buckets over every subject of the group, records or not: docs/request-protocol.md §2.3);
 * any other column's is its own over its table. */
export const binExtent = (ix: TableIndex, adsl: TableIndex, col: ColumnMeta): Extent | null =>
  col.joined ? extent(adsl, { ...col, name: col.joined }) : extent(ix, col);

/** Rows among `rows` whose value is missing (null or absent). A flag that writes "no" as null
 * has no missing value: null is its "no" (docs/request-protocol.md §1.3). */
export function missingRows(ix: TableIndex, rows: readonly number[], col: ColumnMeta): number {
  if (col.nullIsNo) return 0;
  let n = 0;
  for (const i of rows) {
    const v = ix.rows[i]![col.name];
    if (v === null || v === undefined) n++;
  }
  return n;
}

/** What the grid shows when the current group could not be evaluated: no line and no export
 * (never the rows of no subject, never a file of them). */
export function failedView<T>(failed: boolean, lines: T[]): { lines: T[]; exportable: boolean } {
  return failed ? { lines: [], exportable: false } : { lines, exportable: true };
}

/** How the share of missing rows is written: no rows at all (empty), none, under 1% (never
 * "0%"), or a whole percentage (never 100% unless every row is missing, never 0%). */
export function missingShare(
  missing: number,
  rows: number,
): { kind: 'empty' } | { kind: 'none' } | { kind: 'less' } | { kind: 'pct'; pct: number } {
  if (rows === 0) return { kind: 'empty' };
  if (missing === 0) return { kind: 'none' };
  if ((100 * missing) / rows < 1) return { kind: 'less' };
  if (missing === rows) return { kind: 'pct', pct: 100 };
  return { kind: 'pct', pct: Math.min(99, Math.round((100 * missing) / rows)) };
}

/** Where a value's bar starts and how wide it is, as shares (0..1) of the cell. */
export function bar(v: number, s: Scale): { left: number; width: number } {
  const span = s.max - s.min;
  const zero = s.min === 0 ? 0 : -s.min / span;
  const at = (v - s.min) / span;
  return { left: Math.min(zero, at), width: Math.abs(at - zero) };
}

/** The text of a value: empty when missing, ISO 8601 for an ADaM date (days since 1970-01-01),
 * `String(n)` for any other number, the stored text otherwise. Cell, copy and CSV use it. */
export function cellText(col: ColumnMeta, v: Value | undefined): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return col.dateStorage === 'days' ? daysToIso(v) : String(v);
  return v;
}

const CSV_NEEDS_QUOTES = /[",\r\n]/;
const csvField = (s: string) => (CSV_NEEDS_QUOTES.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** RFC 4180 CSV of the given rows and columns: header of variable names, CRLF line ends,
 * UTF-8 byte order mark. */
export function toCsv(
  ix: TableIndex,
  rows: readonly number[],
  cols: readonly ColumnMeta[],
): string {
  const lines = [cols.map((c) => csvField(c.name)).join(',')];
  for (const i of rows) {
    const r = ix.rows[i]!;
    lines.push(cols.map((c) => csvField(cellText(c, r[c.name]))).join(','));
  }
  return `\ufeff${lines.join('\r\n')}\r\n`;
}

/** Tab-separated text of a block of cells (tabs and line breaks inside a value become spaces). */
export function copyText(
  ix: TableIndex,
  rows: readonly number[],
  cols: readonly ColumnMeta[],
): string {
  return rows
    .map((i) =>
      cols.map((c) => cellText(c, ix.rows[i]![c.name]).replace(/[\t\r\n]/g, ' ')).join('\t'),
    )
    .join('\n');
}

/** File name of a table's CSV: `orvanta-301-adsl.csv`. */
export const csvName = (study: string, table: string) =>
  `${study.toLowerCase()}-${table.toLowerCase()}.csv`;
