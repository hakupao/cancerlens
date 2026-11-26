import Ajv from 'ajv';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { generate, type CdashData } from '../../src/pipeline/generate/index.ts';
import { DERIVES, SDTM_SPEC, toSdtm, type SdtmData } from '../../src/pipeline/sdtm/index.ts';

/**
 * The specification is data: its shape is checked against spec/sdtm.schema.json, and it must
 * agree with the code in both directions (derive names, variables, domains, CDASH fields).
 */
const read = (p: string) =>
  JSON.parse(readFileSync(new URL(`../../spec/${p}`, import.meta.url), 'utf8'));
const schema = read('sdtm.schema.json');
const spec = read('sdtm.json');
interface IgVar {
  domain: string;
  variable: string;
  order: number | null;
  after?: string;
  label: string;
  type: string;
  core: string;
}
const META = read('sdtmig-meta.json') as { domainOrder: string[]; variables: IgVar[] };

/** The SDTMIG order of a domain's variables, from spec/sdtmig-meta.json (not from the spec). */
function igOrder(domain: string): string[] {
  const vars = META.variables.filter((v) => v.domain === domain);
  const out = vars
    .filter((v) => v.order !== null)
    .sort((a, b) => (a.order as number) - (b.order as number))
    .map((v) => v.variable);
  for (const v of vars.filter((x) => x.order === null)) {
    const at = out.indexOf(v.after as string);
    if (at < 0) throw new Error(`sdtmig-meta: ${domain}.${v.variable} has no anchor`);
    out.splice(at + 1, 0, v.variable);
  }
  return out;
}
const validate = new Ajv({ allErrors: true }).compile(schema);
const clone = () => JSON.parse(JSON.stringify(spec));

describe('spec/sdtm.json matches spec/sdtm.schema.json', () => {
  it('validates', () => {
    expect(validate(spec), JSON.stringify(validate.errors)).toBe(true);
  });

  // Guard tests: the schema must reject what it exists to reject.
  const BROKEN: Record<
    string,
    (s: { rules: Record<string, unknown>[] } & Record<string, unknown>) => void
  > = {
    'an unknown op': (s) => ((s.rules[0] as Record<string, unknown>)['op'] = 'lookup'),
    'a rule without a description': (s) =>
      delete (s.rules[0] as Record<string, unknown>)['description'],
    'an empty description': (s) => ((s.rules[0] as Record<string, unknown>)['description'] = ''),
    'a derive name with a space': (s) =>
      ((s.rules[0] as Record<string, unknown>)['op'] = 'derive:no good'),
    'an unknown property on a rule': (s) => ((s.rules[0] as Record<string, unknown>)['sql'] = 'x'),
    'a label longer than 40 characters': (s) =>
      ((s.rules[0] as Record<string, unknown>)['label'] = 'x'.repeat(41)),
    'a variable name longer than 8 characters': (s) =>
      ((s.rules[0] as Record<string, unknown>)['variable'] = 'TOOLONGNAME'),
    'a record filter without a reason': (s) => {
      const d = (s['domains'] as { records: { forms?: { why?: string }[] } }[]).find((x) =>
        x.records.forms?.some((f) => f.why),
      );
      delete (d?.records.forms?.find((f) => f.why) as { why?: string }).why;
    },
    'a dtc rule of type Num': (s) => {
      const r = (s.rules as Record<string, unknown>[]).find((x) => x['op'] === 'dtc') as Record<
        string,
        unknown
      >;
      r['type'] = 'Num';
    },
    'a dy rule of type Char': (s) => {
      const r = (s.rules as Record<string, unknown>[]).find((x) => x['op'] === 'dy') as Record<
        string,
        unknown
      >;
      r['type'] = 'Char';
    },
    'a CT entry without values': (s) =>
      ((s['ct'] as Record<string, { values: string[] }>)['C66742'] = { values: [] } as never),
  };
  for (const [name, mutate] of Object.entries(BROKEN)) {
    it(`rejects ${name}`, () => {
      const s = clone();
      mutate(s);
      expect(validate(s)).toBe(false);
    });
  }
});

describe('spec and implementation agree', () => {
  let cdash: CdashData;
  let sdtm: SdtmData;
  beforeAll(() => {
    cdash = generate(1);
    sdtm = toSdtm(cdash);
  });

  it('every derive:<name> in the spec is registered, and every registered derive is used', () => {
    const used = new Set<string>();
    for (const r of SDTM_SPEC.rules) {
      for (const op of [r.op, ...Object.values(r.byForm ?? {}).map((o) => o.op)]) {
        if (op?.startsWith('derive:')) used.add(op.slice('derive:'.length));
      }
    }
    expect([...used].sort()).toEqual(Object.keys(DERIVES).sort());
  });

  it('domains come out in spec order, and only those', () => {
    expect(Object.keys(sdtm.domains)).toEqual(SDTM_SPEC.domains.map((d) => d.domain));
    expect(sdtm.meta.domains).toEqual(SDTM_SPEC.domains.map((d) => d.domain));
    expect(new Set(SDTM_SPEC.rules.map((r) => r.domain))).toEqual(new Set(sdtm.meta.domains));
  });

  it("every record has exactly its domain's variables, in SDTMIG order (spec/sdtmig-meta.json)", () => {
    for (const d of SDTM_SPEC.domains) {
      const vars = igOrder(d.domain);
      const recs = sdtm.domains[d.domain] ?? [];
      expect(recs.length, d.domain).toBeGreaterThan(0);
      for (const r of recs) expect(Object.keys(r), d.domain).toEqual(vars);
    }
  });

  it('every variable that is not a constant null column has a value somewhere (seed 1)', () => {
    // IE holds screen failures only (randomized subjects met every criterion), and a screen
    // failure has no RFSTDTC: IEDY is null by rule.
    const EMPTY_BY_RULE = ['IE.IEDY'];
    const empty: string[] = [];
    for (const r of SDTM_SPEC.rules) {
      const isNullColumn = r.op === 'const' && r.params?.['value'] === null && !r.byForm;
      const filled = (sdtm.domains[r.domain] ?? []).some((x) => x[r.variable] !== null);
      if (isNullColumn) expect(filled, `${r.domain}.${r.variable}`).toBe(false);
      else if (!filled) empty.push(`${r.domain}.${r.variable}`);
    }
    expect(empty).toEqual(EMPTY_BY_RULE);
  });

  it('every CDASH field is read by a rule, a filter or the engine, or listed as unmapped (and not both)', () => {
    const used = new Set<string>(['SITEID', 'SUBJID', 'VISIT', 'VISDAT'].map((f) => `*.${f}`));
    const fieldOf = (s: unknown) =>
      s && typeof s === 'object' && 'field' in s
        ? (s as { field: string; form?: string | string[] })
        : null;
    for (const r of SDTM_SPEC.rules) {
      const d = SDTM_SPEC.domains.find((x) => x.domain === r.domain);
      const recForms =
        d?.records.kind === 'rows'
          ? d.records.forms.map((f) => f.form)
          : d?.records.kind === 'subject'
            ? [d.records.form]
            : [];
      for (const src of [r.source, ...Object.values(r.byForm ?? {}).map((o) => o.source)]) {
        const f = fieldOf(src);
        if (!f) continue;
        const forms = f.form === undefined ? recForms : Array.isArray(f.form) ? f.form : [f.form];
        for (const form of forms) used.add(`${form}.${f.field}`);
      }
      const month = r.params?.['monthField'];
      if (typeof month === 'string') used.add(`F01.${month}`);
    }
    for (const d of SDTM_SPEC.domains) {
      if (d.records.kind === 'pivot')
        for (const q of d.records.qualifiers) used.add(`${d.records.form}.${q.field}`);
      if (d.records.kind === 'rows')
        for (const f of d.records.forms)
          for (const k of Object.keys(f.where ?? {})) used.add(`${f.form}.${k}`);
    }
    const ref = SDTM_SPEC.reference;
    for (const x of [ref.consent, ref.randomization, ref.exposureStart, ref.exposureEnd])
      used.add(`${x.form}.${x.field}`);
    const unmapped = new Set(SDTM_SPEC.unmapped.map((u) => `${u.form}.${u.field}`));

    const missing: string[] = [];
    for (const [form, rows] of Object.entries(
      cdash.forms as unknown as Record<string, Record<string, unknown>[]>,
    )) {
      const fields = new Set(rows.flatMap((r) => Object.keys(r)));
      for (const f of fields) {
        const k = `${form}.${f}`;
        const isUsed = used.has(k) || used.has(`*.${f}`);
        if (!isUsed && !unmapped.has(k)) missing.push(k);
      }
    }
    expect(missing).toEqual([]);
    // An unmapped field must not be the source of a rule (filters and params may still read it).
    for (const u of SDTM_SPEC.unmapped) {
      const asSource = SDTM_SPEC.rules.some((r) => {
        const f = fieldOf(r.source);
        return f?.field === u.field && (f.form === undefined || [f.form].flat().includes(u.form));
      });
      expect(asSource, `${u.form}.${u.field}`).toBe(false);
    }
  });

  it('every lookup and codelist a rule names exists, and every lookup is used', () => {
    const lookups = new Set<string>();
    for (const r of SDTM_SPEC.rules) {
      for (const p of [r.params, ...Object.values(r.byForm ?? {}).map((o) => o.params)]) {
        const l = p?.['lookup'];
        if (typeof l === 'string') lookups.add(l);
      }
      for (const c of r.ct ?? [])
        expect(SDTM_SPEC.ct[c], `${r.domain}.${r.variable} ${c}`).toBeDefined();
    }
    expect([...lookups].sort()).toEqual(Object.keys(SDTM_SPEC.lookups).sort());
  });

  it('every rule has a one-sentence description for the pipeline page', () => {
    for (const r of SDTM_SPEC.rules) expect(r.description.trim().length).toBeGreaterThanOrEqual(10);
  });
});

describe('spec/sdtm.json agrees with SDTMIG v3.4 (spec/sdtmig-meta.json)', () => {
  const key = (d: string, v: string) => `${d}.${v}`;
  const meta = new Map(META.variables.map((v) => [key(v.domain, v.variable), v]));

  it('domains are in the order of the SDTMIG dataset table', () => {
    expect(SDTM_SPEC.domains.map((d) => d.domain)).toEqual(META.domainOrder);
  });

  it('(domain, variable) is unique, and the spec has exactly the SDTMIG-listed variables', () => {
    const keys = SDTM_SPEC.rules.map((r) => key(r.domain, r.variable));
    expect(new Set(keys).size).toBe(keys.length);
    expect([...keys].sort()).toEqual([...meta.keys()].sort());
  });

  it('label, type and Core of every variable are the SDTMIG ones', () => {
    const bad = SDTM_SPEC.rules
      .map((r) => ({ r, m: meta.get(key(r.domain, r.variable)) as IgVar }))
      .filter(({ r, m }) => r.label !== m.label || r.type !== m.type || r.core !== m.core)
      .map(
        ({ r, m }) =>
          `${r.domain}.${r.variable}: ${r.label}/${r.type}/${r.core} vs ${m.label}/${m.type}/${m.core}`,
      );
    expect(bad).toEqual([]);
  });

  it('within each domain the rules follow SDTMIG order', () => {
    for (const d of SDTM_SPEC.domains) {
      const vars = SDTM_SPEC.rules.filter((r) => r.domain === d.domain).map((r) => r.variable);
      expect(vars, d.domain).toEqual(igOrder(d.domain));
    }
  });

  it('op and type agree (dtc is Char; dy, seq, visitnum and num are Num)', () => {
    const want: Record<string, string> = {
      dtc: 'Char',
      dy: 'Num',
      seq: 'Num',
      visitnum: 'Num',
      num: 'Num',
    };
    for (const r of SDTM_SPEC.rules) {
      const t = want[r.op];
      if (t) expect(r.type, `${r.domain}.${r.variable}`).toBe(t);
    }
  });
});
