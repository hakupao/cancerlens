import { crc32 as zlibCrc32 } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { sha256 } from '../../pipeline/hash.ts';
import { workbookSheets, type Sheet } from './workbook';
import { columnName, crc32, looksLikeFormula, MAX_CELL, xlsx, xmlText } from './xlsx';

/**
 * The workbook read back with a reader written here: the zip directory, every entry's checksum
 * checked with Node's own CRC-32 (not the writer's), and the cells of every sheet compared with
 * the sheets given.
 */
interface Entry {
  name: string;
  data: Uint8Array;
  time: number;
  date: number;
  method: number;
}
function unzip(bytes: Uint8Array): Entry[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  expect(v.getUint32(end, true)).toBe(0x06054b50);
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const out: Entry[] = [];
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(at, true)).toBe(0x02014b50);
    const crc = v.getUint32(at + 16, true);
    const size = v.getUint32(at + 24, true);
    const nameLen = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
    expect(v.getUint32(local, true)).toBe(0x04034b50);
    const localName = v.getUint16(local + 26, true);
    const start = local + 30 + localName + v.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    expect(zlibCrc32(data) >>> 0, name).toBe(crc);
    expect(v.getUint32(local + 14, true), name).toBe(crc);
    out.push({
      name,
      data,
      time: v.getUint16(local + 10, true),
      date: v.getUint16(local + 12, true),
      method: v.getUint16(local + 8, true),
    });
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return out;
}

const unescape = (s: string) =>
  s
    .replace(/_x([0-9A-F]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/** The cells of a sheet as rows of text ('' for a cell not written), and each cell's style. */
function cells(xml: string): { rows: string[][]; styles: Map<string, string | null> } {
  const rows: string[][] = [];
  const styles = new Map<string, string | null>();
  for (const m of xml.matchAll(
    /<c r="([A-Z]+)(\d+)" t="inlineStr"( s="(\d)")?><is><t xml:space="preserve">([^<]*)<\/t><\/is><\/c>/g,
  )) {
    const col = m[1]!.split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    const row = Number(m[2]) - 1;
    (rows[row] ??= [])[col] = unescape(m[5]!);
    styles.set(`${m[1]}${m[2]}`, m[4] ?? null);
  }
  return { rows: Array.from(rows, (r) => Array.from(r ?? [], (c) => c ?? '')), styles };
}
const pad = (r: string[], n: number) => [...r, ...Array<string>(n - r.length).fill('')];

describe('xlsx writer', () => {
  const sheets = workbookSheets();
  const bytes = xlsx(sheets);
  const entries = unzip(bytes);
  const text = (name: string) =>
    new TextDecoder().decode(entries.find((e) => e.name === name)!.data);

  it('the same bytes every time (pinned)', () => {
    expect(sha256(xlsx(workbookSheets()))).toBe(sha256(bytes));
    expect(sha256(bytes)).toBe(WORKBOOK_SHA256);
    expect(bytes.length).toBe(WORKBOOK_BYTES);
  });

  it('a stored zip in a fixed order, every entry dated 1980-01-01 00:00, checksums right', () => {
    expect(entries.map((e) => e.name)).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      ...sheets.map((_, i) => `xl/worksheets/sheet${i + 1}.xml`),
    ]);
    for (const e of entries) {
      expect(e.method).toBe(0);
      expect(e.time).toBe(0);
      expect(e.date).toBe(0x21);
    }
    // no document properties: they would carry a creation time
    expect(entries.some((e) => e.name.startsWith('docProps/'))).toBe(false);
  });

  it('the writer CRC-32 equals Node zlib on arbitrary data', () => {
    const data = new TextEncoder().encode('The quick brown fox jumps over the lazy dog');
    expect(crc32(data)).toBe(0x414fa339);
    expect(crc32(bytes)).toBe(zlibCrc32(bytes) >>> 0);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });

  it('every cell of every sheet reads back as the sheet given; header bold and frozen', () => {
    const wb = text('xl/workbook.xml');
    for (const [i, s] of sheets.entries()) {
      expect(wb).toContain(
        `<sheet name="${xmlText(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
      );
      const xml = text(`xl/worksheets/sheet${i + 1}.xml`);
      const { rows, styles } = cells(xml);
      const want = [s.header, ...s.rows];
      expect(rows.length, s.name).toBe(want.length);
      for (const [r, w] of want.entries())
        expect(pad(rows[r]!, w.length), `${s.name} row ${r + 1}`).toEqual(w);
      for (const [c] of s.header.entries()) expect(styles.get(`${columnName(c)}1`)).toBe('1');
      expect(xml).toContain(
        '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>',
      );
      for (const [c, w] of s.widths.entries())
        expect(xml).toContain(`<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`);
      // no formula anywhere
      expect(xml).not.toMatch(/<f[ >]/);
    }
  });

  it('a cell that starts like a formula keeps its text and carries the quote prefix', () => {
    const real = sheets.flatMap((s) => s.rows.flat()).filter(looksLikeFormula);
    // the specification has such cells (descriptions that start with "= ADSL....")
    expect(real.length).toBe(8);
    const xml = text(
      `xl/worksheets/sheet${sheets.findIndex((s) => s.name === 'ADaM variables') + 1}.xml`,
    );
    const { rows, styles } = cells(xml);
    let quoted = 0;
    for (const [r, row] of rows.entries())
      for (const [c, v] of row.entries()) {
        const s = styles.get(`${columnName(c)}${r + 1}`);
        if (r > 0 && v !== '') expect(s === '2', v).toBe(looksLikeFormula(v));
        if (s === '2') quoted++;
      }
    expect(quoted).toBe(8);
    expect(text('xl/styles.xml')).toContain('quotePrefix="1"');
  });

  it('formula-like, markup, control characters and the escape itself survive a round trip', () => {
    const odd: Sheet = {
      name: 'Odd',
      widths: [10, 10],
      header: ['A', 'B'],
      rows: [
        ['=1+1', '+SUM(A1:A2)'],
        ['-2', '@cmd'],
        ['a & b < c > d "e"', 'tab\there\nline'],
        ['bell\u0007 and \u0000', '_x0041_ stays text'],
        ['日本語 中文', 'x'],
      ],
    };
    const e = unzip(xlsx([odd]));
    const xml = new TextDecoder().decode(
      e.find((x) => x.name === 'xl/worksheets/sheet1.xml')!.data,
    );
    const { rows, styles } = cells(xml);
    expect(rows.slice(1)).toEqual(odd.rows);
    // well-formed: every & starts an entity, no < or > inside text
    expect(xml).not.toMatch(/&(?!(amp|lt|gt|quot);)/);
    expect(xml.replace(/<[^<>]*>/g, '')).not.toMatch(/[<>]/);
    expect(['A2', 'B2', 'A3', 'B3'].map((k) => styles.get(k))).toEqual(['2', '2', '2', '2']);
    expect(styles.get('A4')).toBeNull();
    expect(xml).not.toMatch(/[\u0000-\u0008]/);
    expect(xml).toContain('_x005F_x0041_');
  });

  it('refuses what a spreadsheet cannot hold', () => {
    const one = (name: string, cell = 'x'): Sheet => ({
      name,
      widths: [1],
      header: ['h'],
      rows: [[cell]],
    });
    expect(() => xlsx([one('x'.repeat(32))])).toThrow(/sheet name/);
    expect(() => xlsx([one('a/b')])).toThrow(/sheet name/);
    expect(() => xlsx([one('A'), one('a')])).toThrow(/twice/);
    expect(() => xlsx([one('A', 'x'.repeat(MAX_CELL + 1))])).toThrow(/longer/);
    expect(() => xlsx([one('A', 'x'.repeat(MAX_CELL))])).not.toThrow();
    // the real workbook is well inside the limits
    const longest = Math.max(...sheets.flatMap((s) => s.rows.flat()).map((c) => c.length));
    expect(longest).toBeLessThan(MAX_CELL);
  });

  it('column names', () => {
    expect([0, 1, 25, 26, 27, 51, 52, 701, 702].map(columnName)).toEqual([
      'A',
      'B',
      'Z',
      'AA',
      'AB',
      'AZ',
      'BA',
      'ZZ',
      'AAA',
    ]);
  });
});

/** The workbook of the committed specifications. A change to the specifications or the writer
 * changes it: update both values together, after checking the file opens. */
const WORKBOOK_SHA256 = '6f0e575bbe109a35930387a87300132246dacc8fa853247119c451b79af6c2b8';
const WORKBOOK_BYTES = 520_782;
