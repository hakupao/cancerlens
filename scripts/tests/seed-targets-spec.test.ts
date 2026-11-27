import Ajv from 'ajv';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DAYS_PER_MONTH, FIELDS, SEED_TARGETS, type Check } from '../../src/engine/index.ts';

/**
 * spec/seed-targets.json is data: its shape is checked against spec/seed-targets.schema.json and
 * every check against the two tables of docs/study-design.md it implements (§6, the targets, and
 * §5.1, the baseline rows of T18). The tables are parsed here; a change to either the document or
 * the file makes this test fail.
 */
const read = (p: string) =>
  JSON.parse(readFileSync(new URL(`../../spec/${p}`, import.meta.url), 'utf8'));
const DOC = readFileSync(new URL('../../docs/study-design.md', import.meta.url), 'utf8');
const SPEC = SEED_TARGETS;

/** The cells of a Markdown table row: unescaped pipes split, bold markers removed. */
function cells(line: string): string[] {
  const parts = line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/);
  return parts.map((c) => c.replace(/\\\|/g, '|').replace(/\*\*/g, '').trim());
}

/** The body rows of the first table after `heading` whose header row is `header`. */
function table(heading: string, header: string): string[][] {
  const from = DOC.indexOf(heading);
  if (from < 0) throw new Error(`heading not found: ${heading}`);
  const lines = DOC.slice(from).split('\n');
  const h = lines.findIndex((l) => l.trim() === header);
  if (h < 0) throw new Error(`table header not found: ${header}`);
  const rows: string[][] = [];
  for (const l of lines.slice(h + 2)) {
    if (!l.trim().startsWith('|')) break;
    const c = cells(l);
    if (c.length !== cells(header).length) throw new Error(`unparseable row: ${l}`);
    rows.push(c);
  }
  return rows;
}

const T6 = table('## 6. Numeric targets for seed verification', '| # | Metric | Target interval |');
const T51 = table(
  '### 5.1 Population and baseline targets',
  '| Quantity | Target (range for verification) | Basis |',
);

/** The document cell a check refers to. */
function cellOf(c: Check): string {
  if (c.doc.section === '6') {
    const row = T6.find((r) => r[0] === c.doc.row);
    if (!row) throw new Error(`${c.id}: no §6 row ${c.doc.row}`);
    return row[2]!;
  }
  const row = T51.find((r) => r[0] === c.doc.row);
  if (!row) throw new Error(`${c.id}: no §5.1 row ${c.doc.row}`);
  return c.doc.column === 'basis' ? row[2]! : row[1]!;
}

interface Token {
  op: string;
  a: number;
  b: number | null;
}
/** Every number of a span with the comparison written before it, and a range a–b. */
function tokens(span: string): Token[] {
  const out: Token[] = [];
  for (const m of span.matchAll(/(≥|≤|>|<|±)?\s*(\d+(?:\.\d+)?)(?:\s*–\s*(\d+(?:\.\d+)?))?/g))
    out.push({ op: m[1] ?? '', a: Number(m[2]), b: m[3] === undefined ? null : Number(m[3]) });
  return out;
}

type Bounds = Pick<Check, 'lower' | 'upper'>;
/** The bounds a token stands for. */
function boundsOf(t: Token, role: string): Bounds {
  if (role === 'equal') {
    expect(t.op).toBe('');
    expect(t.b).toBeNull();
    return { lower: { value: t.a, inclusive: true }, upper: { value: t.a, inclusive: true } };
  }
  if (role === 'lower') {
    expect([t.op, t.b]).toEqual(['', null]);
    return { lower: { value: t.a, inclusive: true } };
  }
  if (t.b !== null) {
    expect(t.op).toBe('');
    return { lower: { value: t.a, inclusive: true }, upper: { value: t.b, inclusive: true } };
  }
  if (t.op === '≥') return { lower: { value: t.a, inclusive: true } };
  if (t.op === '>') return { lower: { value: t.a, inclusive: false } };
  if (t.op === '≤') return { upper: { value: t.a, inclusive: true } };
  if (t.op === '<') return { upper: { value: t.a, inclusive: false } };
  throw new Error(`no bound in ${JSON.stringify(t)}`);
}

/** Checks whose bounds are words of the document, not numbers: the word that implies them. */
const IMPLIED: Record<string, { word: string; lower?: number; upper?: number }> = {
  'T13.extreme': { word: 'No subgroup', upper: 0 },
  'T13.spread': { word: 'not all within', lower: 1 },
  'T18.screenFailKinds': { word: 'Mixture of', lower: 6, upper: 6 },
  'T18.brafExclusive': { word: 'only in RAS wild-type', lower: 0, upper: 0 },
  'T18.sides': { word: 'Right: cecum', lower: 0, upper: 0 },
  'T18.antiEgfrRule': { word: 'only in RAS wild-type', lower: 0, upper: 0 },
};

describe('spec/seed-targets.json matches spec/seed-targets.schema.json', () => {
  it('is valid', () => {
    const validate = new Ajv({ allErrors: true }).compile(read('seed-targets.schema.json'));
    const ok = validate(read('seed-targets.json'));
    expect(validate.errors ?? []).toEqual([]);
    expect(ok).toBe(true);
  });
  it('the schema rejects a check without a bound or rule, an unknown kind, a bad id', () => {
    const validate = new Ajv({ allErrors: true }).compile(read('seed-targets.schema.json'));
    const base = read('seed-targets.json');
    const t1 = base.checks[0];
    const with1 = (c: object) => ({ ...base, checks: [c] });
    const bare = { ...t1 };
    delete bare.lower;
    delete bare.upper;
    expect(validate(with1(bare))).toBe(false);
    expect(validate(with1({ ...t1, kind: 'other' }))).toBe(false);
    expect(validate(with1({ ...t1, id: 'T19' }))).toBe(false);
    expect(validate(with1({ ...bare, include: false }))).toBe(true);
  });
});

describe('the document tables', () => {
  it('§6 has the 18 target rows T1-T18 and §5.1 its 20 rows', () => {
    expect(T6.map((r) => r[0])).toEqual(Array.from({ length: 18 }, (_, i) => `T${i + 1}`));
    expect(T51).toHaveLength(20);
    expect(T6[17]![2]).toBe('All rows of §5.1 inside their intervals');
  });
});

describe('every check against the document', () => {
  it('ids are unique, every target T1-T18 has a check, spec constants equal the engine', () => {
    const ids = SPEC.checks.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...new Set(SPEC.checks.map((c) => c.target))]).toEqual(T6.map((r) => r[0]));
    for (const c of SPEC.checks) expect(c.id.split('.')[0]).toBe(c.target);
    expect(SPEC.daysPerMonth).toBe(DAYS_PER_MONTH);
    // Revision 5 is the last line of the revision record.
    const rev = [...DOC.matchAll(/^\| (\d+) \| 2026-\d\d-\d\d \|/gm)].map((m) => Number(m[1]));
    expect(rev.at(-1)).toBe(SPEC.studyDesignRevision);
  });
  for (const c of SPEC.checks)
    it(`${c.id}: span "${c.doc.span}" is in the document and gives the same bounds`, () => {
      const cell = cellOf(c);
      expect(cell).toContain(c.doc.span);
      // T1-T17 live in §6, T18 rows in §5.1.
      expect(c.doc.section).toBe(c.target === 'T18' ? '5.1' : '6');
      const ts = tokens(c.doc.span);
      const roles = c.doc.tokens;
      if (roles.at(-1) === 'ignore') expect(ts.length).toBeGreaterThanOrEqual(roles.length - 1);
      else expect(ts.length).toBe(roles.length);
      let got: Bounds = {};
      roles.forEach((role, i) => {
        if (role === 'ignore') return;
        const t = ts[i]!;
        if (role.startsWith('params.')) {
          const p = c.params?.[role.slice('params.'.length)] as { op: string; value: number };
          expect(p, role).toBeDefined();
          expect([p.op, p.value]).toEqual([t.op, t.a]);
          expect(t.b).toBeNull();
        } else got = { ...got, ...boundsOf(t, role) };
      });
      const implied = IMPLIED[c.id];
      if (implied) {
        expect(c.doc.span + cell).toContain(implied.word);
        if (implied.lower !== undefined) got.lower = { value: implied.lower, inclusive: true };
        if (implied.upper !== undefined) got.upper = { value: implied.upper, inclusive: true };
      }
      expect({ lower: c.lower, upper: c.upper }).toEqual({ lower: got.lower, upper: got.upper });
      // A not-reached median passes only where the document says so.
      expect(c.notReached === 'pass').toBe(c.doc.span.includes('not reached'));
      // "> other" rules are exactly the checks with greaterThan.
      const order = /> SOC|higher in right-sided|enriched in right-sided/.test(c.doc.span);
      expect(c.greaterThan !== undefined).toBe(order);
      // A check that is not judged is one that the document gives no target interval for.
      if (c.include === false)
        expect(c.doc.column === 'basis' || c.doc.span.includes('≈')).toBe(true);
    });
  it('every number of every target cell is inside the span of a check or a notChecked entry', () => {
    // Explanations inside the §6 cells that state no target.
    const NOTES = [
      '(OS is descriptive; ≈ 104 deaths give SE(log HR) ≈ 0.20)',
      'it is included in the simulated pass rate (88%)',
    ];
    const cellsToCover = [
      ...T6.slice(0, 17).map((r) => ({ section: '6', row: r[0]!, text: r[2]!, basis: false })),
      ...T51.map((r) => ({ section: '5.1', row: r[0]!, text: r[1]!, basis: false })),
    ];
    for (const cell of cellsToCover) {
      const spans = [
        ...SPEC.checks
          .filter((c) => c.doc.section === cell.section && c.doc.row === cell.row && !c.doc.column)
          .map((c) => c.doc.span),
        ...SPEC.notChecked.filter((n) => n.row === cell.row).map((n) => n.span),
        ...NOTES,
      ];
      const covered = new Array<boolean>(cell.text.length).fill(false);
      for (const sp of spans)
        for (let i = cell.text.indexOf(sp); i >= 0; i = cell.text.indexOf(sp, i + 1))
          for (let k = i; k < i + sp.length; k++) covered[k] = true;
      for (const m of cell.text.matchAll(/\d+(\.\d+)?/g))
        expect(covered[m.index], `${cell.row}: "${m[0]}" at ${m.index} of "${cell.text}"`).toBe(
          true,
        );
    }
  });
  it('the counting rule of countries and sites, the scan start and the conformance condition', () => {
    const region = T51.find((r) => r[0] === 'Region')![1]!;
    expect(region).toContain('10 countries, 48 sites (counted over screened subjects).');
    for (const id of ['T18.countries', 'T18.sites'])
      expect(SPEC.checks.find((c) => c.id === id)!.description).toContain('screened subject');
    expect(DOC).toContain(`The scan starts at seed ${SPEC.scan.start}.`);
    expect(DOC).toContain(
      'A seed is accepted only if **every** row holds and the conformance checks (§7) report no error and no warning on its datasets.',
    );
    expect([SPEC.conformance.errors, SPEC.conformance.warnings]).toEqual([0, 0]);
    expect(DOC).toContain('Values are compared as computed, without rounding');
    expect(SPEC.comparison).toBe('raw');
  });
  it('every §5.1 row has a check or a notChecked entry with a reason', () => {
    for (const r of T51) {
      const covered =
        SPEC.checks.some((c) => c.doc.section === '5.1' && c.doc.row === r[0]) ||
        SPEC.notChecked.some((n) => n.row === r[0]);
      expect(covered, r[0]).toBe(true);
    }
    for (const n of SPEC.notChecked) {
      const row = T51.find((r) => r[0] === n.row);
      expect(row, n.row).toBeDefined();
      expect(row![1]! + ' ' + row![2]!).toContain(n.span);
    }
  });
  it('the six screen-failure kinds and the side lists follow the document and the registry', () => {
    const kinds = SPEC.checks.find((c) => c.id === 'T18.screenFailKinds')!.params![
      'kinds'
    ] as Record<string, string[]>;
    expect(Object.keys(kinds)).toEqual([
      'MSI-H / dMMR',
      'no measurable disease',
      'ECOG ≥ 2',
      'organ function',
      'consent withdrawn',
      'other',
    ]);
    const field = (id: string) => [...FIELDS.fields].find((f) => f.id === id)!;
    const reasons = field('ADSL.SCRFREAS').values as string[];
    for (const v of Object.values(kinds).flat()) expect(reasons).toContain(v);
    const sides = SPEC.checks.find((c) => c.id === 'T18.sides')!.params as Record<string, string[]>;
    expect([...sides['right']!, ...sides['left']!]).toEqual(field('ADSL.PRIMSITE').values);
    // T16 counts the terms of the demo dictionary: the registry lists all 38.
    expect(field('ADAE.AEDECOD').values).toHaveLength(
      SPEC.checks.find((c) => c.id === 'T16.rare')!.params!['terms'] as number,
    );
  });
});
