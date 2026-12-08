import { describe, expect, it } from 'vitest';
import type { ColumnMeta, Row } from './columns.ts';
import {
  bar,
  cdashSubjects,
  cellText,
  copyText,
  countFor,
  countRows,
  csvName,
  detailRows,
  groupId,
  groupRows,
  indexTable,
  joinColumns,
  extent,
  failedView,
  firstSortDir,
  lines,
  missingRows,
  missingShare,
  scales,
  selectRows,
  scopeFrom,
  sortKey,
  SortKeyError,
  sortRows,
  visitOrder,
  toCsv,
  usubjidOf,
} from './model.ts';

/** A column of a hand-made table. */
const col = (name: string, over: Partial<ColumnMeta> = {}): ColumnMeta => ({
  id: `T.${name}`,
  layer: 'adam',
  table: 'T',
  name,
  label: `Label of ${name}`,
  type: 'Char',
  core: null,
  render: 'text',
  dateStorage: null,
  codelists: [],
  registered: null,
  kind: null,
  values: null,
  nullIsNo: false,
  coloured: false,
  armCodes: null,
  rule: null,
  op: null,
  joined: null,
  ...over,
});

describe('subject key of CDASH forms', () => {
  // SUBJID 0001 exists at two sites: the key is (SITEID, SUBJID), never SUBJID alone
  const dm: Row[] = [
    { USUBJID: 'S-101-0001', SITEID: '101', SUBJID: '0001' },
    { USUBJID: 'S-102-0001', SITEID: '102', SUBJID: '0001' },
    { USUBJID: 'S-102-0002', SITEID: '102', SUBJID: '0002' },
  ];
  const form: Row[] = [
    { SITEID: '102', SUBJID: '0001', X: 'a' },
    { SITEID: '101', SUBJID: '0001', X: 'b' },
    { SITEID: '102', SUBJID: '0001', X: 'c' },
    { SITEID: '103', SUBJID: '0001', X: 'd' },
  ];
  const ix = indexTable(form, cdashSubjects(dm));
  it('maps each record to its own site', () => {
    expect(ix.subject).toEqual(['S-102-0001', 'S-101-0001', 'S-102-0001', null]);
    expect(selectRows(ix, { all: true }, 'S-102-0001')).toEqual([0, 2]);
    expect(selectRows(ix, { all: true }, 'S-101-0001')).toEqual([1]);
  });
  it('a selected subject never shows another site with the same SUBJID', () => {
    const rows = selectRows(ix, { all: false, subjects: new Set(['S-101-0001']) }, null);
    // the unknown site's record belongs to no subject: shown in a scope, as RELREC
    expect(rows).toEqual([1, 3]);
  });
});

describe('scope, subject and records of no subject (RELREC)', () => {
  const rows: Row[] = [
    { USUBJID: 'A', V: 1 },
    { USUBJID: null, V: 2 },
    { USUBJID: 'B', V: 3 },
    { USUBJID: 'A', V: 4 },
    { USUBJID: 'C', V: 5 },
  ];
  const ix = indexTable(rows, usubjidOf);
  const group = { all: false as const, subjects: new Set(['A', 'C']) };
  it('the current group keeps its subjects and the records of no subject', () => {
    expect(selectRows(ix, group, null)).toEqual([0, 1, 3, 4]);
    expect(countFor(ix, group, null)).toBe(4);
  });
  it('all records', () => {
    expect(selectRows(ix, { all: true }, null)).toEqual([0, 1, 2, 3, 4]);
    expect(countFor(ix, { all: true }, null)).toBe(5);
  });
  it('a selected subject overrides the scope and hides records of no subject', () => {
    expect(selectRows(ix, group, 'B')).toEqual([2]);
    expect(selectRows(ix, { all: true }, 'A')).toEqual([0, 3]);
    expect(countFor(ix, group, 'A')).toBe(2);
    expect(selectRows(ix, group, 'Z')).toEqual([]);
  });
  it('counts rows, distinct subjects and the table total (not swapped)', () => {
    expect(countRows(ix, selectRows(ix, group, null))).toEqual({
      rows: 4,
      subjects: 2,
      total: 5,
    });
  });
});

describe('sort', () => {
  const rows: Row[] = [
    { K: 'b', N: 2 },
    { K: null, N: null },
    { K: 'B', N: 10 },
    { K: 'a', N: 2 },
    { K: 'é', N: -1 },
    { K: 'b', N: null },
    { K: 'a', N: 2 },
  ];
  const ix = indexTable(rows, () => null);
  const all = rows.map((_, i) => i);
  it('numbers by value, missing last, stable', () => {
    expect(sortRows(ix, all, col('N', { type: 'Num' }), 'asc')).toEqual([4, 0, 3, 6, 2, 1, 5]);
    expect(sortRows(ix, all, col('N', { type: 'Num' }), 'desc')).toEqual([2, 0, 3, 6, 4, 1, 5]);
  });
  it('strings by code point (not by locale), missing last in both directions, stable', () => {
    expect(sortRows(ix, all, col('K'), 'asc')).toEqual([2, 3, 6, 0, 5, 4, 1]);
    expect(sortRows(ix, all, col('K'), 'desc')).toEqual([4, 0, 5, 3, 6, 2, 1]);
  });
});

describe('visit names sort by their visit number (T-11)', () => {
  const sv: Row[] = [
    { VISIT: 'SCREENING', VISITNUM: 10 },
    { VISIT: 'CYCLE 2 DAY 1', VISITNUM: 102 },
    { VISIT: 'CYCLE 10 DAY 1', VISITNUM: 110 },
    { VISIT: 'CYCLE 2 DAY 1', VISITNUM: 102 },
    { VISIT: 'WEEK 8 TUMOR ASSESSMENT', VISITNUM: 1008 },
    { VISIT: 'WEEK 16 TUMOR ASSESSMENT', VISITNUM: 1016 },
  ];
  const visits = visitOrder(sv);
  const rows: Row[] = [
    { VISIT: 'CYCLE 10 DAY 1', AVISIT: 'WEEK 16 TUMOR ASSESSMENT', K: 'CYCLE 10 DAY 1' },
    { VISIT: 'CYCLE 2 DAY 1', AVISIT: null, K: 'CYCLE 2 DAY 1' },
    { VISIT: null, AVISIT: 'WEEK 8 TUMOR ASSESSMENT', K: null },
    { VISIT: 'SCREENING', AVISIT: 'WEEK 16 TUMOR ASSESSMENT', K: 'SCREENING' },
    { VISIT: 'UNPLANNED', AVISIT: 'WEEK 8 TUMOR ASSESSMENT', K: 'UNPLANNED' },
  ];
  const ix = indexTable(rows, () => null);
  const all = rows.map((_, i) => i);
  it('the map: one number per name, from SV', () => {
    expect([...visits]).toEqual([
      ['SCREENING', 10],
      ['CYCLE 2 DAY 1', 102],
      ['CYCLE 10 DAY 1', 110],
      ['WEEK 8 TUMOR ASSESSMENT', 1008],
      ['WEEK 16 TUMOR ASSESSMENT', 1016],
    ]);
  });
  it('CYCLE 2 before CYCLE 10, WEEK 8 before WEEK 16; a name not in SV after; missing last', () => {
    expect(sortRows(ix, all, col('VISIT'), 'asc', visits)).toEqual([3, 1, 0, 4, 2]);
    expect(sortRows(ix, all, col('VISIT'), 'desc', visits)).toEqual([4, 0, 1, 3, 2]);
    expect(sortRows(ix, all, col('AVISIT'), 'asc', visits)).toEqual([2, 4, 0, 3, 1]);
    // other columns, and without the map: by code point, as before
    expect(sortRows(ix, all, col('K'), 'asc', visits)).toEqual([0, 1, 3, 4, 2]);
    expect(sortRows(ix, all, col('VISIT'), 'asc')).toEqual([0, 1, 3, 4, 2]);
  });
  it('groups in visit order; the cell values stay as written', () => {
    const g = groupRows(ix, all, all, col('VISIT'), [], visits);
    expect(g.map((x) => x.key)).toEqual([
      'SCREENING',
      'CYCLE 2 DAY 1',
      'CYCLE 10 DAY 1',
      'UNPLANNED',
      null,
    ]);
  });
});

describe('CDASH dates sort in time order', () => {
  const c = col('D', { type: 'Date', dateStorage: 'crf', render: 'date' });
  const rows: Row[] = [
    { D: '01-FEB-2023' },
    { D: '15-JAN-2023' },
    { D: null },
    { D: 'UN-JAN-2023' },
    { D: '31-DEC-2022' },
    { D: '02-JAN-2024' },
    { D: '15-JAN-2023' },
  ];
  const ix = indexTable(rows, () => null);
  const all = rows.map((_, i) => i);
  it('the key is the ISO text; an unknown day sorts before the known days of its month', () => {
    expect(sortKey(c, '05-MAR-2023')).toBe('2023-03-05');
    expect(sortKey(c, 'UN-MAR-2023')).toBe('2023-03');
    expect(sortKey(c, null)).toBeNull();
    expect(sortKey(col('T'), '05-MAR-2023')).toBe('05-MAR-2023');
  });
  it('ascending and descending, across months and years, missing last, stable', () => {
    expect(sortRows(ix, all, c, 'asc')).toEqual([4, 3, 1, 6, 0, 5, 2]);
    expect(sortRows(ix, all, c, 'desc')).toEqual([5, 0, 1, 6, 3, 4, 2]);
  });
  it('any other spelling is an error, not a string', () => {
    for (const bad of [
      'UN-UNK-2023',
      '5-MAR-2023',
      '05-Mar-2023',
      '2023-03-05',
      '00-MAR-2023',
      'XX-MAR-2023',
    ])
      expect(() => sortKey(c, bad), bad).toThrow(SortKeyError);
    const odd = indexTable([{ D: '05-MAR-2023' }, { D: 'UN-UNK-2023' }], () => null);
    expect(() => sortRows(odd, [0, 1], c, 'asc')).toThrow(SortKeyError);
  });
  it('groups of a CDASH date column come in time order; their keys stay as written', () => {
    const gs = groupRows(ix, all, all, c, []);
    expect(gs.map((g) => g.key)).toEqual([
      '31-DEC-2022',
      'UN-JAN-2023',
      '15-JAN-2023',
      '01-FEB-2023',
      '02-JAN-2024',
      null,
    ]);
  });
  it('cell text, copy and CSV keep the value as written', () => {
    expect(cellText(c, 'UN-JAN-2023')).toBe('UN-JAN-2023');
    expect(toCsv(ix, [3], [c])).toBe('\ufeffD\r\nUN-JAN-2023\r\n');
  });
});

describe('groups and means', () => {
  const rows: Row[] = [
    { USUBJID: 'A', G: 'Y', X: 1, Z: null, M: -4 },
    { USUBJID: 'A', G: 'N', X: 2, Z: null, M: 2 },
    { USUBJID: 'B', G: null, X: null, Z: null, M: -1 },
    { USUBJID: 'C', G: 'Y', X: null, Z: null, M: 6 },
    { USUBJID: 'D', G: 'Q', X: 0.1, Z: null, M: 0 },
    { USUBJID: 'D', G: 'Y', X: 0.2, Z: 5, M: 1 },
  ];
  const ix = indexTable(rows, usubjidOf);
  const all = rows.map((_, i) => i);
  const G = col('G', { values: ['Y', 'N'], render: 'flag' });
  const q = [
    col('X', { type: 'Num', render: 'quantity' }),
    col('Z', { type: 'Num', render: 'quantity' }),
    col('M', { type: 'Num', render: 'quantity' }),
  ];
  const gs = groupRows(ix, all, all, G, q);
  it('listed values first, then the others, missing last', () => {
    expect(gs.map((g) => g.key)).toEqual(['Y', 'N', 'Q', null]);
  });
  it('records and subjects of each group', () => {
    expect(gs.map((g) => [g.records, g.subjects])).toEqual([
      [3, 3],
      [1, 1],
      [1, 1],
      [1, 1],
    ]);
  });
  it('the mean of the non-missing values with their n; no mean when all are missing', () => {
    const y = gs[0]!.means;
    expect(y['X']).toEqual({ mean: (1 + 0.2) / 2, n: 2 }); // not (1 + 0 + 0.2) / 3
    expect(y['Z']).toEqual({ mean: 5, n: 1 }); // a single value
    expect(y['M']).toEqual({ mean: (-4 + 6 + 1) / 3, n: 3 }); // negative values
    expect(gs[3]!.means['X']).toEqual({ mean: null, n: 0 });
  });
  it('rows of a group keep the display order; collapsed groups still export their rows', () => {
    const ordered = sortRows(ix, all, q[2]!, 'desc');
    const g2 = groupRows(ix, all, ordered, G, q);
    expect(g2[0]!.rows).toEqual([3, 5, 0]);
    expect(lines(ordered, g2, new Set())).toEqual([
      { group: 0 },
      { group: 1 },
      { group: 2 },
      { group: 3 },
    ]);
    expect(lines(ordered, g2, new Set([groupId('N')]))).toEqual([
      { group: 0 },
      { group: 1 },
      { row: 1 },
      { group: 2 },
      { group: 3 },
    ]);
    expect(detailRows(ordered, g2)).toEqual([3, 5, 0, 1, 4, 2]);
    expect(detailRows(ordered, null)).toEqual(ordered);
  });
});

describe('bar scales', () => {
  const rows: Row[] = [
    { A: 3, B: -2, C: null },
    { A: 7, B: 4, C: null },
    { A: null, B: 1, C: null },
    { A: 9, B: -3, C: null },
  ];
  const ix = indexTable(rows, () => null);
  const s = scales(ix, [col('A'), col('B'), col('C')]);
  it('from 0 over every row of the table; negative values extend left; no scale without values', () => {
    expect(s).toEqual({ A: { min: 0, max: 9 }, B: { min: -3, max: 4 } });
    expect(bar(9, s['A']!)).toEqual({ left: 0, width: 1 });
    const neg = bar(-3, s['B']!);
    expect(neg.left).toBe(0);
    expect(neg.width).toBeCloseTo(3 / 7, 12);
    const b = bar(4, s['B']!);
    expect(b.left).toBeCloseTo(3 / 7, 12);
    expect(b.width).toBeCloseTo(4 / 7, 12);
  });
});

describe('cell text, CSV and copy', () => {
  const date = col('ADT', { type: 'Num', render: 'date', dateStorage: 'days' });
  const n = col('N', { type: 'Num', render: 'quantity' });
  const t = col('T');
  it('cell text', () => {
    expect(cellText(date, 19396)).toBe('2023-02-08');
    expect(cellText(date, 0)).toBe('1970-01-01');
    expect(cellText(n, 1234.5)).toBe('1234.5');
    expect(cellText(n, -0.25)).toBe('-0.25');
    expect(cellText(t, null)).toBe('');
    expect(cellText(t, undefined)).toBe('');
    expect(cellText(t, 'COLON, SIGMOID')).toBe('COLON, SIGMOID');
  });
  const rows: Row[] = [
    { ADT: 19396, N: 1, T: 'a,b' },
    { ADT: null, N: null, T: 'say "hi"' },
    { ADT: 1, N: 2.5, T: 'line\nbreak' },
    { ADT: 2, N: 0, T: 'DOUBLET ± ANTI-VEGF' },
  ];
  const ix = indexTable(rows, () => null);
  it('CSV: BOM, header of names, RFC 4180 quoting, CRLF, empty for missing', () => {
    const csv = toCsv(ix, [0, 1, 2, 3], [date, n, t]);
    expect(csv).toBe(
      '\ufeffADT,N,T\r\n2023-02-08,1,"a,b"\r\n,,"say ""hi"""\r\n1970-01-02,2.5,"line\nbreak"\r\n1970-01-03,0,DOUBLET ± ANTI-VEGF\r\n',
    );
    expect(new TextEncoder().encode(csv).slice(0, 3)).toEqual(new Uint8Array([0xef, 0xbb, 0xbf]));
  });
  it('CSV follows the given row order and column order', () => {
    expect(toCsv(ix, [3, 0], [t, n])).toBe('\ufeffT,N\r\nDOUBLET ± ANTI-VEGF,0\r\n"a,b",1\r\n');
  });
  it('copy: tabs between cells, lines between rows, tabs and line breaks in values as spaces', () => {
    const c = indexTable(
      [
        { A: 'x\ty', B: 1 },
        { A: 'p\nq', B: null },
      ],
      () => null,
    );
    expect(copyText(c, [0, 1], [col('A'), col('B')])).toBe('x y\t1\np q\t');
    expect(copyText(ix, [0], [date, t])).toBe('2023-02-08\ta,b');
  });
  it('file name', () => {
    expect(csvName('ORVANTA-301', 'ADSL')).toBe('orvanta-301-adsl.csv');
  });
});

describe('the rows a choice selects (scopeFrom)', () => {
  it('all records need no group', () => {
    expect(scopeFrom('all', { ok: false })).toEqual({ scope: { all: true }, error: false });
  });
  it('the current group: its subjects; an empty group selects nothing', () => {
    expect(scopeFrom('group', { ok: true, subjects: ['A', 'B'] })).toEqual({
      scope: { all: false, subjects: new Set(['A', 'B']) },
      error: false,
    });
    expect(scopeFrom('group', { ok: true, subjects: [] }).scope).toEqual({
      all: false,
      subjects: new Set(),
    });
  });
  it('a group the engine could not evaluate is an error that selects nothing, never all', () => {
    const r = scopeFrom('group', { ok: false });
    expect(r.error).toBe(true);
    expect(r.scope).toEqual({ all: false, subjects: new Set() });
  });
});

describe('missing rows and extents', () => {
  const ix = indexTable(
    [
      { USUBJID: 'a', X: 3, F: 'Y', T: null },
      { USUBJID: 'b', X: null, F: null, T: 'x' },
      { USUBJID: 'c', X: -2, F: null, T: null },
    ],
    usubjidOf,
  );
  it('missing rows among the rows shown; a Y / null flag has none', () => {
    expect(missingRows(ix, [0, 1, 2], col('X'))).toBe(1);
    expect(missingRows(ix, [0, 2], col('X'))).toBe(0);
    expect(missingRows(ix, [0, 1, 2], col('T'))).toBe(2);
    expect(missingRows(ix, [0, 1, 2], col('F', { nullIsNo: true }))).toBe(0);
    expect(missingRows(ix, [0, 1, 2], col('F'))).toBe(2);
  });
  it('the extent is over the whole table', () => {
    expect(extent(ix, col('X'))).toEqual({ min: -2, max: 3, integers: true });
    const dec = indexTable(
      [
        { USUBJID: 'a', X: 0.5 },
        { USUBJID: 'b', X: 2 },
      ],
      usubjidOf,
    );
    expect(extent(dec, col('X'))).toEqual({ min: 0.5, max: 2, integers: false });
    expect(extent(ix, col('T'))).toBeNull();
  });
  it('the share: none, under 1% (never 0%), a whole percentage (never 100% unless all)', () => {
    expect(missingShare(0, 10)).toEqual({ kind: 'none' });
    expect(missingShare(0, 0)).toEqual({ kind: 'empty' });
    expect(missingShare(1, 101)).toEqual({ kind: 'less' });
    expect(missingShare(1, 100)).toEqual({ kind: 'pct', pct: 1 });
    expect(missingShare(52, 2523)).toEqual({ kind: 'pct', pct: 2 });
    expect(missingShare(999, 1000)).toEqual({ kind: 'pct', pct: 99 });
    expect(missingShare(1000, 1000)).toEqual({ kind: 'pct', pct: 100 });
  });
});

describe('a group the engine could not evaluate', () => {
  it('shows no line and allows no export; otherwise the lines as they are', () => {
    const lines = [{ row: 0 }, { row: 1 }];
    expect(failedView(true, lines)).toEqual({ lines: [], exportable: false });
    expect(failedView(false, lines)).toEqual({ lines, exportable: true });
  });
});

describe('columns joined from ADSL', () => {
  const adsl = indexTable(
    [
      { USUBJID: 'S1', SEX: 'F', AGE: 61, PRIMSITE: 'COLON, SIGMOID', RANDDT: 19000 },
      { USUBJID: 'S2', SEX: 'M', AGE: null, PRIMSITE: 'RECTUM', RANDDT: null },
    ],
    usubjidOf,
  );
  const ae = indexTable(
    [
      { USUBJID: 'S2', AETERM: 'Nausea' },
      { USUBJID: 'S1', AETERM: 'Rash' },
      { USUBJID: 'S9', AETERM: 'Fatigue' },
      { USUBJID: 'S1', AETERM: 'Cough' },
    ],
    usubjidOf,
  );
  const joined = (v: string, over: Partial<ColumnMeta> = {}) =>
    col(`ADSL.${v}`, {
      id: `ADSL.${v}`,
      table: 'ADAE',
      joined: v,
      registered: `ADSL.${v}`,
      ...over,
    });
  const SEX = joined('SEX', { kind: 'category', render: 'category' });
  const AGE = joined('AGE', { kind: 'number', render: 'quantity', type: 'Num' });
  const SITE = joined('PRIMSITE', { kind: 'category', render: 'category' });
  const RAND = joined('RANDDT', { kind: 'date', render: 'date', type: 'Num', dateStorage: 'days' });

  it('no joined column: the table itself, untouched', () => {
    expect(joinColumns(ae, adsl, [])).toBe(ae);
  });
  it("each record gets its subject's ADSL value; a subject without ADSL row is missing", () => {
    const ix = joinColumns(ae, adsl, [SEX, AGE]);
    expect(ix.rows.map((r) => [r['ADSL.SEX'], r['ADSL.AGE']])).toEqual([
      ['M', null],
      ['F', 61],
      [null, null],
      ['F', 61],
    ]);
    // the table's own rows are not changed, and its index is kept
    expect(ae.rows[0]).toEqual({ USUBJID: 'S2', AETERM: 'Nausea' });
    expect(ix.subject).toBe(ae.subject);
    expect(ix.bySubject).toBe(ae.bySubject);
    // every function reads them as any column
    const rows = selectRows(ix, { all: true }, null);
    expect(sortRows(ix, rows, AGE, 'desc')).toEqual([1, 3, 0, 2]);
    expect(missingRows(ix, rows, SEX)).toBe(1);
    expect(extent(ix, AGE)).toEqual({ min: 61, max: 61, integers: true });
    const g = groupRows(ix, rows, rows, SEX, [AGE]);
    expect(g.map((x) => [x.key, x.records, x.subjects, x.means['ADSL.AGE']])).toEqual([
      ['F', 2, 1, { mean: 61, n: 2 }],
      ['M', 1, 1, { mean: null, n: 0 }],
      [null, 1, 1, { mean: null, n: 0 }],
    ]);
  });
  it("the value is ADSL's, even when the record has a column of the same name", () => {
    const own = indexTable(
      [
        { USUBJID: 'S1', SEX: 'M', AGE: 99 },
        { USUBJID: 'S2', SEX: 'F', AGE: 98 },
      ],
      usubjidOf,
    );
    const ix = joinColumns(own, adsl, [SEX, AGE]);
    expect(ix.rows.map((r) => [r['SEX'], r['ADSL.SEX'], r['AGE'], r['ADSL.AGE']])).toEqual([
      ['M', 'F', 99, 61],
      ['F', 'M', 98, null],
    ]);
  });
  it('CSV and copy: the header is the field id, the cells the same text as in ADSL', () => {
    const ix = joinColumns(ae, adsl, [SITE, RAND]);
    const own = col('AETERM');
    const csv = toCsv(ix, [0, 1, 2], [own, SITE, RAND]);
    expect(csv).toBe(
      '\ufeffAETERM,ADSL.PRIMSITE,ADSL.RANDDT\r\n' +
        'Nausea,RECTUM,\r\n' +
        'Rash,"COLON, SIGMOID",2022-01-08\r\n' +
        'Fatigue,,\r\n',
    );
    expect(copyText(ix, [1], [SITE, RAND])).toBe('COLON, SIGMOID\t2022-01-08');
    // without joined columns the CSV is the table's own, byte for byte
    expect(toCsv(joinColumns(ae, adsl, []), [0, 1], [own])).toBe(toCsv(ae, [0, 1], [own]));
  });
});

describe('the first click on a header (D58 ⑦)', () => {
  const c = (name: string, type: 'Num' | 'Char' | 'Date', render: string) =>
    ({ name, type, render }) as ColumnMeta;
  const names = ['USUBJID', 'AGE', 'AGEGR1', 'AGEGR1N', 'PARAM', 'PARAMN', 'AVISIT', 'AVISITN'];
  const keys = ['USUBJID', 'PARAMCD', 'ADT', 'AVISITN', 'AESEQ'];
  const dir = (name: string, type: 'Num' | 'Char' | 'Date', render: string) =>
    firstSortDir(c(name, type, render), [...names, name], keys);
  it('a measurement: largest first', () => {
    expect(dir('AGE', 'Num', 'quantity')).toBe('desc');
    expect(dir('AVAL', 'Num', 'quantity')).toBe('desc');
    expect(dir('ECOGBL', 'Num', 'ordinal')).toBe('desc');
    // a number on a form (no registry kind)
    expect(dir('TRLDIAM', 'Num', 'code')).toBe('desc');
  });
  it('codes, keys, sequences, study days, dates, text: smallest first', () => {
    expect(dir('PARAMN', 'Num', 'code')).toBe('asc');
    expect(dir('AVISITN', 'Num', 'code')).toBe('asc');
    expect(dir('AGEGR1N', 'Num', 'ordinal')).toBe('asc');
    expect(dir('AESEQ', 'Num', 'code')).toBe('asc');
    expect(dir('TRSEQ', 'Num', 'code')).toBe('asc');
    expect(dir('ADY', 'Num', 'code')).toBe('asc');
    expect(dir('ADT', 'Num', 'date')).toBe('asc');
    expect(dir('TRTSDT', 'Num', 'date')).toBe('asc');
    expect(dir('RANDFLN', 'Num', 'flag')).toBe('asc');
    expect(dir('SITEID', 'Num', 'subject')).toBe('asc');
    expect(dir('AGE', 'Char', 'text')).toBe('asc');
    expect(dir('AESTDTC', 'Char', 'date')).toBe('asc');
    expect(dir('BRTHDAT', 'Date', 'date')).toBe('asc');
    // the real tables (D58 ⑦ review): visit numbers, dictionary codes, a number beside its text
    expect(firstSortDir(c('VISITNUM', 'Num', 'code'), ['VISIT', 'VISITNUM'], [])).toBe('asc');
    expect(firstSortDir(c('AEPTCD', 'Num', 'code'), ['AEDECOD', 'AEPTCD'], [])).toBe('asc');
    expect(firstSortDir(c('AVAL', 'Num', 'code'), ['AVALC', 'AVAL'], [])).toBe('asc');
    expect(firstSortDir(c('RSSTRESN', 'Num', 'code'), ['RSSTRESC', 'RSSTRESN'], [])).toBe('asc');
    // a measured quantity beside its text stays largest first
    expect(firstSortDir(c('TRSTRESN', 'Num', 'quantity'), ['TRSTRESC', 'TRSTRESN'], [])).toBe(
      'desc',
    );
    // a number ending in N without a column of that name is not a code
    expect(firstSortDir(c('CYCLEN', 'Num', 'code'), names, keys)).toBe('desc');
  });
});
