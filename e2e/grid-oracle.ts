/**
 * An independent writer of what the data table shows and exports, straight from runPipeline:
 * it imports no code of the page (no grid model, no metadata module), so a CSV that is equal byte
 * for byte to this one is equal to the data, not to itself.
 *
 * The rules it writes out (src/ui/README.md, "Data table"): columns are the subject key first
 * (USUBJID; SITEID and SUBJID on CDASH forms), then the dataset order; a missing value is an empty
 * field; an ADaM date (a number in a variable named *DT) is ISO 8601; any other number is
 * String(n); values are sorted numbers first, then strings by code point, missing last, stable;
 * CSV is RFC 4180 with CRLF and a UTF-8 byte order mark.
 */
import { readFileSync } from 'node:fs';
import { PUBLISHED_SEED, runPipeline, type PipelineResult } from '../src/pipeline/index.ts';

export type Layer = 'cdash' | 'sdtm' | 'adam';
type V = string | number | null;
type Row = Record<string, V>;

let D: PipelineResult | null = null;
export const data = () => (D ??= runPipeline(PUBLISHED_SEED));

export function rowsOf(layer: Layer, table: string): Row[] {
  const d = data();
  const src = (layer === 'cdash'
    ? d.cdash.forms
    : layer === 'sdtm'
      ? d.sdtm.domains
      : d.adam.datasets) as unknown as Record<string, Row[]>;
  return src[table]!;
}

/** Every table of the three layers, in the page's order. */
export function allTables(): { layer: Layer; table: string }[] {
  const d = data();
  const sdtmOrder = (
    JSON.parse(readFileSync(new URL('../spec/sdtmig-meta.json', import.meta.url), 'utf8')) as {
      domainOrder: string[];
    }
  ).domainOrder;
  return [
    ...Object.keys(d.cdash.forms).map((table) => ({ layer: 'cdash' as const, table })),
    ...sdtmOrder.map((table) => ({ layer: 'sdtm' as const, table })),
    ...['ADSL', 'ADTTE', 'ADRS', 'ADTR', 'ADAE'].map((table) => ({
      layer: 'adam' as const,
      table,
    })),
  ];
}

export const keyOf = (layer: Layer) => (layer === 'cdash' ? ['SITEID', 'SUBJID'] : ['USUBJID']);

/** Columns in the default display order. */
export function columnsOf(layer: Layer, table: string): string[] {
  const cols = Object.keys(rowsOf(layer, table)[0]!);
  const key = keyOf(layer).filter((k) => cols.includes(k));
  return [...key, ...cols.filter((c) => !key.includes(c))];
}

/** USUBJID of a row (CDASH: through DM's SITEID + SUBJID). */
export function subjectOf(layer: Layer): (r: Row) => string | null {
  if (layer !== 'cdash') return (r) => (typeof r['USUBJID'] === 'string' ? r['USUBJID'] : null);
  const dm = rowsOf('sdtm', 'DM');
  const m = new Map(dm.map((d) => [`${d['SITEID']}/${d['SUBJID']}`, d['USUBJID'] as string]));
  return (r) => m.get(`${r['SITEID']}/${r['SUBJID']}`) ?? null;
}

/** Subjects of the default group: randomized (ITT). */
export const ittSubjects = () =>
  new Set(
    rowsOf('adam', 'ADSL')
      .filter((r) => r['ITTFL'] === 'Y')
      .map((r) => r['USUBJID'] as string),
  );

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
/** Days since 1970-01-01 as YYYY-MM-DD (through UTC milliseconds: a separate method). */
export const iso = (days: number) => {
  const d = new Date(days * 86_400_000);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

export function text(layer: Layer, col: string, v: V | undefined): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return layer === 'adam' && /DT$/.test(col) ? iso(v) : String(v);
  return v;
}

/** Numbers before strings; strings by Unicode code point. */
function compare(a: string | number, b: string | number): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'number') return -1;
  if (typeof b === 'number') return 1;
  const x = Array.from(a, (c) => c.codePointAt(0)!);
  const y = Array.from(b, (c) => c.codePointAt(0)!);
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
  return x.length - y.length;
}

/** A CRF date as the ISO text it stands for: 05-MAR-2023 -> 2023-03-05, UN-MAR-2023 -> 2023-03. */
export function crfKey(v: string): string {
  const months = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
  const [day, mon, year] = v.split('-');
  const m = months.indexOf(mon!);
  if (v.length !== 11 || m < 0 || !/^\d{4}$/.test(year!) || !(day === 'UN' || /^\d\d$/.test(day!)))
    throw new Error(`not a CRF date: ${v}`);
  return day === 'UN' ? `${year}-${pad(m + 1)}` : `${year}-${pad(m + 1)}-${day}`;
}

/** Rows sorted by a column; `crf` sorts CDASH dates in time order (by crfKey). */
export function sorted(rows: Row[], col: string, dir: 'asc' | 'desc', crf = false): Row[] {
  const withI = rows.map((r, i) => {
    const v = r[col] ?? null;
    return { r, i, v: crf && typeof v === 'string' ? crfKey(v) : v };
  });
  const present = withI.filter((x) => x.v !== null);
  const absent = withI.filter((x) => x.v === null);
  present.sort((a, b) => (dir === 'asc' ? 1 : -1) * compare(a.v!, b.v!) || a.i - b.i);
  return [...present, ...absent].map((x) => x.r);
}

const field = (s: string) => (/[",\r\n]/.test(s) ? `"${s.split('"').join('""')}"` : s);

export function csv(layer: Layer, rows: Row[], cols: string[]): Buffer {
  const lines = [cols.map(field).join(',')];
  for (const r of rows) lines.push(cols.map((c) => field(text(layer, c, r[c]))).join(','));
  return Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from(lines.join('\r\n') + '\r\n', 'utf8'),
  ]);
}

/** Rows grouped by a column: the registry's values first (spec/fields.json), then the other
 * values in value order, missing last; rows keep their order inside a group. */
export function grouped(layer: Layer, table: string, rows: Row[], col: string): Row[] {
  const reg = JSON.parse(readFileSync(new URL('../spec/fields.json', import.meta.url), 'utf8')) as {
    fields: { id: string; kind: string; values?: V[] }[];
  };
  const f = reg.fields.find((x) => x.id === `${table}.${col}`);
  const listed = layer === 'adam' ? (f?.values ?? (f?.kind === 'flag' ? ['Y', 'N'] : [])) : [];
  const keys: V[] = [];
  for (const r of rows) if (!keys.includes(r[col] ?? null)) keys.push(r[col] ?? null);
  const order = [
    ...listed.filter((v) => keys.includes(v)),
    ...keys.filter((k) => k !== null && !listed.includes(k)).sort((a, b) => compare(a!, b!)),
    ...(keys.includes(null) ? [null] : []),
  ];
  return order.flatMap((k) => rows.filter((r) => (r[col] ?? null) === k));
}
