import Ajv from 'ajv';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generate } from '../../src/pipeline/generate/index.ts';
import { PUBLISHED_SEED } from '../../src/pipeline/published.ts';

/**
 * spec/cdash-meta.json against the generator (forms and fields, in order), against the form
 * names of the CDASH metadata, against the form tables of docs/data-spec.md §3, and against the
 * CDASH fields that spec/sdtm.json reads.
 */
const read = (p: string) =>
  JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));
interface Field {
  name: string;
  label: string;
  type: 'Char' | 'Num' | 'Date';
}
interface Form {
  form: string;
  name: string;
  byVisit: boolean;
  fields: Field[];
}
const META = read('spec/cdash-meta.json') as { forms: Form[] };
const SCHEMA = read('spec/cdash-meta.schema.json');
const SDTM = read('spec/sdtm.json');
const DOC = readFileSync(new URL('../../docs/data-spec.md', import.meta.url), 'utf8');
const cdash = generate(PUBLISHED_SEED);
const FORMS = cdash.forms as unknown as Record<string, Record<string, unknown>[]>;

describe('spec/cdash-meta.json', () => {
  const validate = new Ajv({ allErrors: true }).compile(SCHEMA);
  it('matches its schema, and the schema rejects what it exists to reject', () => {
    expect(validate(META), JSON.stringify(validate.errors)).toBe(true);
    const broken: ((m: { forms: Form[] }) => void)[] = [
      (m) => ((m.forms[0]!.fields[0] as unknown as Record<string, unknown>)['type'] = 'Text'),
      (m) => ((m.forms[0]!.fields[0] as unknown as Record<string, unknown>)['label'] = ''),
      (m) => ((m.forms[0] as unknown as Record<string, unknown>)['extra'] = 1),
      (m) => ((m.forms[0] as unknown as Record<string, unknown>)['form'] = 'X1'),
    ];
    for (const b of broken) {
      const m = structuredClone(META);
      b(m);
      expect(validate(m)).toBe(false);
    }
  });

  it('has exactly the forms and fields of the published seed, in the generator order', () => {
    expect(META.forms.map((f) => f.form)).toEqual(Object.keys(FORMS));
    for (const f of META.forms) {
      const rows = FORMS[f.form]!;
      expect(rows.length, f.form).toBeGreaterThan(0);
      const cols = f.fields.map((x) => x.name);
      for (const r of rows) expect(Object.keys(r), f.form).toEqual(cols);
      expect(f.byVisit, f.form).toBe(cols.includes('VISIT'));
      // the type agrees with the values: Num fields hold numbers, the others text
      for (const x of f.fields)
        for (const r of rows) {
          const v = r[x.name];
          if (v === null) continue;
          expect(typeof v, `${f.form}.${x.name}`).toBe(x.type === 'Num' ? 'number' : 'string');
          if (x.type === 'Date')
            expect(v, `${f.form}.${x.name}`).toMatch(/^(\d\d|UN)-[A-Z]{3}-\d{4}$/);
        }
    }
  });

  it('names every form as the CDASH metadata does', () => {
    expect(Object.fromEntries(META.forms.map((f) => [f.form, f.name]))).toEqual(cdash.meta.forms);
  });

  it('agrees with the form tables of docs/data-spec.md §3', () => {
    const tables = docTables();
    // Fields every form carries that the §3 tables do not repeat: SITEID and SUBJID (listed in
    // F01), VISIT and VISDAT, both by the column conventions of §3.
    const conventions: Record<string, Field> = {};
    for (const f of META.forms[0]!.fields)
      if (f.name === 'SITEID' || f.name === 'SUBJID') conventions[f.name] = f;
    expect(DOC).toContain(
      'Every visit-based form also carries `VISIT` and `VISDAT` ✓ (visit name and visit date)',
    );
    expect(DOC).toContain('Every form also carries `SITEID` and `SUBJID` (F01).');
    for (const f of META.forms) {
      const doc = tables.get(f.form);
      expect(doc, `${f.form}: no table in §3`).toBeDefined();
      const ours = f.fields.filter((x) => {
        if (x.name === 'VISIT' || x.name === 'VISDAT') {
          expect(x.label).toBe(x.name === 'VISIT' ? 'Visit name' : 'Visit date');
          return false;
        }
        if (f.form !== 'F01' && conventions[x.name]) {
          expect(x).toEqual(conventions[x.name]);
          return false;
        }
        return true;
      });
      const docNames = doc!.flatMap((r) => r.names);
      expect(new Set(docNames), f.form).toEqual(new Set(ours.map((x) => x.name)));
      for (const x of ours) {
        const row = doc!.find((r) => r.names.includes(x.name))!;
        // one field per row: its label and type are those of the document
        expect(row.names, `${f.form}.${x.name}`).toEqual([x.name]);
        expect(x.label, `${f.form}.${x.name}`).toBe(row.label);
        expect(x.type, `${f.form}.${x.name}`).toBe(row.types[0]);
      }
    }
  });

  it('holds every CDASH field that spec/sdtm.json reads', () => {
    const have = new Set(META.forms.flatMap((f) => f.fields.map((x) => `${f.form}.${x.name}`)));
    const used = sdtmFields();
    expect(used.size).toBeGreaterThan(50);
    for (const u of used) expect(have.has(u), u).toBe(true);
  });
});

interface DocRow {
  names: string[];
  label: string;
  types: string[];
}
/** The field tables of §3, by form ("### F16 ... / F17 ..." gives both forms the same table). */
function docTables(): Map<string, DocRow[]> {
  const start = DOC.indexOf('## 3. CDASH forms');
  const end = DOC.indexOf('## 4. SDTM domains');
  const section = DOC.slice(start, end);
  const out = new Map<string, DocRow[]>();
  for (const part of section.split(/^### /m).slice(1)) {
    const heading = part.split('\n')[0]!;
    const forms = [...heading.matchAll(/\bF\d\d\b/g)].map((m) => m[0]);
    const rows: DocRow[] = [];
    for (const line of part.split('\n')) {
      if (!line.startsWith('|') || /^\|\s*(Field|---)/.test(line)) continue;
      const cells = line.split('|').map((c) => c.trim());
      const names = cells[1]!
        .split('/')
        .map((n) => n.replace(/\(S[^)]*\)/, '').trim())
        .filter(Boolean);
      rows.push({ names, label: cells[2]!, types: cells[3]!.split('/').map((t) => t.trim()) });
    }
    for (const f of forms) out.set(f, rows);
  }
  return out;
}

/** (form, field) pairs that spec/sdtm.json reads: rule sources (with byForm overrides), record
 * filters, SUPPDM qualifiers, and the visit fields of SV. */
function sdtmFields(): Set<string> {
  const out = new Set<string>();
  const domainForms = new Map<string, string[]>();
  for (const d of SDTM.domains as {
    domain: string;
    records: {
      form?: string;
      forms?: { form: string; where?: Record<string, unknown> }[];
      kind?: string;
      qualifiers?: { field: string }[];
      skip?: { form: string; where: Record<string, unknown> }[];
      missed?: { form: string };
    };
  }[]) {
    const r = d.records;
    const forms = r.form ? [r.form] : (r.forms ?? []).map((f) => f.form);
    // a pivot (SUPPDM), the visits (SV) and a static table (RELREC) read their own columns, not
    // form fields; their form fields are the qualifiers, the visit fields and the filters
    if (r.form && !r.qualifiers && !r.missed) domainForms.set(d.domain, forms);
    else if (r.forms) domainForms.set(d.domain, forms);
    for (const f of r.forms ?? [])
      for (const k of Object.keys(f.where ?? {})) out.add(`${f.form}.${k}`);
    for (const q of r.qualifiers ?? []) out.add(`${r.form}.${q.field}`);
    for (const s of r.skip ?? []) for (const k of Object.keys(s.where)) out.add(`${s.form}.${k}`);
  }
  for (const f of META.forms)
    if (f.byVisit) {
      out.add(`${f.form}.VISIT`);
      out.add(`${f.form}.VISDAT`);
    }
  type Src = { form?: string | string[]; field?: string };
  for (const rule of SDTM.rules as {
    domain: string;
    source?: Src | Src[];
    byForm?: Record<string, { source?: Src | Src[] }>;
  }[]) {
    const list = (src: Src | Src[] | undefined) =>
      src === undefined ? [] : Array.isArray(src) ? src : [src];
    // a source that names its form(s) reads those forms; one without a form reads the field on
    // every form of the domain, unless that form overrides the source (byForm)
    for (const s of list(rule.source))
      if (s.field !== undefined && s.form !== undefined)
        for (const f of Array.isArray(s.form) ? s.form : [s.form]) out.add(`${f}.${s.field}`);
    for (const [form, o] of Object.entries(rule.byForm ?? {}))
      for (const s of list(o.source)) if (s.field !== undefined) out.add(`${form}.${s.field}`);
    for (const form of domainForms.get(rule.domain) ?? []) {
      const own = rule.byForm?.[form];
      if (own && ('source' in own || 'op' in own)) continue;
      for (const s of list(rule.source))
        if (s.field !== undefined && s.form === undefined) out.add(`${form}.${s.field}`);
    }
  }
  return out;
}
