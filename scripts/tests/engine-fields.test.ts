import Ajv from 'ajv';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  FIELDS,
  POPULATIONS,
  catalogOf,
  prepare,
  type FieldDef,
  type Registry,
} from '../../src/engine/index.ts';
import { compileCondition } from '../../src/engine/query/validate.ts';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import type { AdamData, Value } from '../../src/pipeline/adam/types.ts';

/**
 * The field registry (spec/fields.json) is data: its shape is checked against
 * spec/fields.schema.json, every registered variable against spec/adam-meta.json, every values
 * list against the machine-readable list it names, and the values against the output of
 * seeds 1-3 (fixed test seeds) and of the published seed.
 */
const read = (p: string) =>
  JSON.parse(readFileSync(new URL(`../../spec/${p}`, import.meta.url), 'utf8'));
const REG = FIELDS as Registry;
const META = read('adam-meta.json') as {
  variables: { dataset: string; variable: string; type: 'Char' | 'Num'; label: string }[];
};
const ADAM = read('adam.json') as {
  lookups: Record<string, { map: Record<string, unknown> }>;
  datasets: { dataset: string; parameters?: { PARAMCD: string }[] }[];
};
const SDTM = read('sdtm.json') as {
  ct: Record<string, { values: string[] }>;
  lookups: Record<string, { map: Record<string, unknown> }>;
};
const meta = new Map(META.variables.map((v) => [`${v.dataset}.${v.variable}`, v]));
const listFields = [...REG.fields, ...REG.derived].filter((f) => f.values);

describe('spec/fields.json matches spec/fields.schema.json', () => {
  it('is valid', () => {
    const validate = new Ajv({ allErrors: true }).compile(read('fields.schema.json'));
    const ok = validate(read('fields.json'));
    expect(validate.errors ?? []).toEqual([]);
    expect(ok).toBe(true);
  });

  it('the schema rejects a values list on a number, a flag without no, a missing source', () => {
    const validate = new Ajv({ allErrors: true }).compile(read('fields.schema.json'));
    const with1 = (f: object) => ({ ...read('fields.json'), fields: [f] });
    const base = { id: 'ADSL.AGE', dataset: 'ADSL', variable: 'AGE' };
    expect(validate(with1({ ...base, kind: 'number', unit: 'years', values: [1] }))).toBe(false);
    expect(validate(with1({ ...base, kind: 'flag' }))).toBe(false);
    expect(validate(with1({ ...base, kind: 'category', values: ['a'] }))).toBe(false);
    expect(validate(with1({ ...base, kind: 'category', open: true, values: ['a'] }))).toBe(false);
    expect(validate(with1({ ...base, kind: 'number', unit: 'years' }))).toBe(true);
  });
});

describe('registered fields and spec/adam-meta.json', () => {
  it('ids are unique and read <DATASET>.<VARIABLE>; datasets are the registry datasets', () => {
    const ids = [...REG.fields, ...REG.derived].map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const f of REG.fields) {
      expect(f.id).toBe(`${f.dataset}.${f.variable}`);
      expect(REG.datasets).toContain(f.dataset);
    }
    expect(REG.datasets).toContain(REG.subjects.dataset);
  });

  it('every registered variable is in adam-meta (where its label comes from), kind and type agree', () => {
    for (const f of REG.fields) {
      const m = meta.get(f.id);
      expect(m, f.id).toBeDefined();
      expect(m!.label.length, f.id).toBeGreaterThan(0);
      const want =
        f.kind === 'number' || f.kind === 'date'
          ? 'Num'
          : f.kind === 'flag' || f.open
            ? 'Char'
            : typeof f.values![0] === 'number'
              ? 'Num'
              : 'Char';
      expect(m!.type, f.id).toBe(want);
      if (f.kind === 'date') expect(f.variable, f.id).toMatch(/DT$/);
    }
  });

  it('values of one list share one type', () => {
    for (const f of listFields) expect(new Set(f.values!.map((v) => typeof v)).size, f.id).toBe(1);
  });

  it('every adam-meta variable is registered or listed in notRegistered with a reason, never both', () => {
    const registered = new Set(REG.fields.map((f) => f.id));
    const excluded = REG.notRegistered.flatMap((n) => n.variables);
    expect(new Set(excluded).size).toBe(excluded.length);
    for (const id of excluded) {
      expect(meta.has(id), id).toBe(true);
      expect(registered.has(id), id).toBe(false);
    }
    const all = new Set([...registered, ...excluded]);
    expect([...meta.keys()].filter((k) => !all.has(k))).toEqual([]);
  });

  it('data-spec V17 is the lower bound: its dimensions are all registered', () => {
    const v2 =
      'AGE AGEGR1 SEX RACE ETHNIC REGION1 ECOGBL RASSTAT BRAFSTAT PRIMSITE PRIMSIDE STAGEDX SYNMETFL LIVMETFL METORGGR PRADJFL CHEMOBB BIOLOGIC BSLD';
    const v5 =
      'AGEGR1 SEX REGION1 ECOGBL RASSTAT BRAFSTAT PRIMSIDE LIVMETFL METORGGR CHEMOBB BIOLCAT PRADJFL';
    const ids = new Set([...REG.fields, ...REG.derived].map((f) => f.id));
    for (const v of `${v2} ${v5} TRT01P ITTFL SAFFL DTHFL`.split(' '))
      expect(ids.has(`ADSL.${v}`), v).toBe(true);
    // joined: BOR (ADRS) and the worst AE grade (ADAE)
    expect(REG.derived.find((d) => d.id === 'DERIVED.BOR')?.from.dataset).toBe('ADRS');
    expect(REG.derived.find((d) => d.id === 'DERIVED.AEWORST')?.from).toMatchObject({
      dataset: 'ADAE',
      variable: 'ATOXGRN',
      reduce: 'max',
    });
    // identifiers for the data-table filters
    expect(ids.has('ADSL.USUBJID') && ids.has('ADSL.SITEID')).toBe(true);
  });
});

/** The list a source names, before omit / extra. */
function sourceList(f: FieldDef | Registry['derived'][number]): Value[] {
  const s = f.source!;
  const distinct = (xs: unknown[]) => [...new Set(xs)] as Value[];
  if (s.ct) {
    const list = SDTM.ct[s.ct]?.values;
    if (!list) throw new Error(`${f.id}: no codelist ${s.ct}`);
    return s.asNumber ? list.map(Number) : list;
  }
  if (s.lookup) {
    const [where, name] = s.lookup.split(':') as [string, string];
    const map = (where === 'adam' ? ADAM.lookups : SDTM.lookups)[name]?.map;
    if (!map) throw new Error(`${f.id}: no lookup ${s.lookup}`);
    if (s.part === 'keys') return Object.keys(map);
    if (s.part === 'values') return distinct(Object.values(map));
    return distinct(Object.values(map).map((e) => (e as Record<string, unknown>)[s.part!]));
  }
  if (s.parameters) {
    const d = ADAM.datasets.find((x) => x.dataset === s.parameters);
    return (d?.parameters ?? []).map((p) => p.PARAMCD);
  }
  return [];
}

describe('values lists follow their source', () => {
  for (const f of listFields)
    it(`${f.id}: ${JSON.stringify(f.source)}`, () => {
      const s = f.source!;
      if (s.study) {
        expect(s.study.length).toBeGreaterThan(10);
        return;
      }
      const omit = new Set(s.omit ?? []);
      const extra = new Set(s.extra ?? []);
      const expected = sourceList(f).filter((v) => !omit.has(v));
      expect(f.values!.filter((v) => !extra.has(v))).toEqual(expected);
      for (const v of s.omit ?? []) expect(sourceList(f)).toContain(v);
      if (s.omit || s.extra) expect(s.note).toBeTruthy();
    });
});

describe('derived fields and populations compile in the condition grammar', () => {
  const cat = catalogOf(REG);
  it('every derived where uses only fields of its dataset; its variable is a variable of it', () => {
    for (const d of REG.derived) {
      expect(compileCondition(d.from.where, cat, d.from.dataset).errors, d.id).toEqual([]);
      expect(meta.has(`${d.from.dataset}.${d.from.variable}`), d.id).toBe(true);
      expect(cat.recordDatasets.has(d.from.dataset), d.id).toBe(true);
    }
  });
  it('the four populations, each a subject-level condition', () => {
    expect(Object.keys(REG.populations).sort()).toEqual([...POPULATIONS].sort());
    for (const p of POPULATIONS)
      expect(compileCondition(REG.populations[p], cat, null).errors, p).toEqual([]);
  });
});

/**
 * Values in the registry that none of seeds 1-3 and the published seed produces (for a flag: Y,
 * or its "no"); the published seed alone gives the same list. Each is
 * allowed by the codelist or the study but does not occur in this generated study: ECOG 2-4 fail
 * eligibility and screen failures have no ECOGBL; the generator fails screening on 7 of the 12
 * criteria only; study discontinuation is for death, loss to follow-up, withdrawal or screen
 * failure, and treatment discontinuation never for loss to follow-up; DoR is censored at the
 * first response only in data that break the conformance rules (data-spec §5.2: that scan is
 * itself an adequate assessment, and a death on its day is an event); RSEVALFL = N needs an
 * ITT subject without a baseline target lesion, which eligibility excludes; every generated AE
 * starts within the treatment-emergent window, so TRTEMFL is never empty (the fixture of
 * engine-query.test.ts has one that is). A change to the data or the registry that adds or
 * removes one must update this list.
 */
const NEVER_SEEN: Record<string, Value[]> = {
  'ADSL.ECOGBL': [2, 3, 4],
  'ADSL.SCRFREAS': [
    'Age 18 years or older',
    'Histologically confirmed metastatic adenocarcinoma of the colon or rectum, not amenable to curative resection',
    'No prior systemic therapy for metastatic disease; adjuvant therapy completed more than 6 months before recurrence',
    'Known RAS, BRAF V600E and MMR / MSI status from tumour testing',
    'Prior treatment with an agent of the same class',
  ],
  'ADSL.DCSREAS': ['ADVERSE EVENT', 'PHYSICIAN DECISION', 'PROGRESSIVE DISEASE'],
  'ADSL.DCTREAS': ['LOST TO FOLLOW-UP'],
  'ADTTE.CNSDTDSC': ['FIRST RESPONSE'],
  'ADSL.RSEVALFL': ['N'],
  'ADAE.TRTEMFL': [null],
};

describe('the data of seeds 1-3 and of the published seed stays inside the registry', () => {
  const SEEDS = [1, 2, 3, PUBLISHED_SEED];
  let outputs: AdamData[] = [];
  beforeAll(() => {
    outputs = SEEDS.map((s) => runPipeline(s).adam);
  });
  const seen = (f: FieldDef, of: AdamData[] = outputs) => {
    const out = new Set<Value>();
    for (const a of of) for (const r of a.datasets[f.dataset] ?? []) out.add(r[f.variable] ?? null);
    return out;
  };

  it('every value of a category / ordinal / flag field is in its list (flags: Y or the "no")', () => {
    const bad: string[] = [];
    for (const f of REG.fields) {
      if (f.open || f.kind === 'number' || f.kind === 'date') continue;
      const allowed = new Set<Value>(f.kind === 'flag' ? ['Y', f.no ?? null] : f.values);
      for (const v of seen(f))
        if (v !== null && !allowed.has(v)) bad.push(`${f.id}=${JSON.stringify(v)}`);
    }
    expect(bad).toEqual([]);
  });

  it('number and date fields hold finite numbers (dates whole days); open fields strings', () => {
    for (const f of REG.fields)
      for (const v of seen(f)) {
        if (v === null) continue;
        if (f.kind === 'number' || f.kind === 'date') expect(Number.isFinite(v), f.id).toBe(true);
        if (f.kind === 'date') expect(Number.isInteger(v), f.id).toBe(true);
        if (f.open) expect(typeof v, f.id).toBe('string');
      }
  });

  const neverSeen = (of: AdamData[]) => {
    const never: Record<string, Value[]> = {};
    for (const f of REG.fields) {
      const list = f.kind === 'flag' ? ['Y', f.no ?? null] : f.values;
      if (!list) continue;
      const s = seen(f, of);
      const missing = list.filter((v) => !s.has(v));
      if (missing.length) never[f.id] = missing;
    }
    return never;
  };
  const expected = Object.fromEntries(Object.entries(NEVER_SEEN).filter(([, v]) => v.length));
  it('the values never produced by any of these seeds are exactly the documented ones', () => {
    expect(neverSeen(outputs)).toEqual(expected);
  });
  it('the published seed alone produces every other listed value too', () => {
    expect(neverSeen([outputs[SEEDS.indexOf(PUBLISHED_SEED)]!])).toEqual(expected);
  });

  it('the derived fields take only listed values (flags: Y or the "no"), and every one occurs', () => {
    for (const d of REG.derived) {
      const allowed = new Set<Value>(d.kind === 'flag' ? ['Y', d.no ?? null] : (d.values ?? []));
      const got = new Set<Value>();
      for (const a of outputs)
        for (const v of prepare(a).subjectColumns.get(d.id) ?? []) got.add(v);
      got.delete(null);
      for (const v of got) expect(allowed.has(v), `${d.id}=${JSON.stringify(v)}`).toBe(true);
      expect(
        [...allowed].filter((v) => v !== null && !got.has(v)),
        d.id,
      ).toEqual([]);
    }
  });

  it('ordinal lists are in the order of their numeric companion in the data', () => {
    const PAIRS: [string, string][] = [
      ['ADSL.AGEGR1', 'AGEGR1N'],
      ['ADSL.METORGGR', 'METORGN'],
      ['ADRS.AVISIT', 'AVISITN'],
      ['ADTR.AVISIT', 'AVISITN'],
      ['ADRS.AVALC', 'AVAL'],
    ];
    for (const [id, companion] of PAIRS) {
      const f = REG.fields.find((x) => x.id === id)!;
      const range = new Map<Value, [number, number]>();
      for (const a of outputs)
        for (const r of a.datasets[f.dataset] ?? []) {
          const v = r[f.variable] ?? null;
          const n = r[companion];
          if (v === null || typeof n !== 'number') continue;
          const [lo, hi] = range.get(v) ?? [n, n];
          range.set(v, [Math.min(lo, n), Math.max(hi, n)]);
        }
      const ordered = f.values!.filter((v) => range.has(v)).map((v) => range.get(v)!);
      expect(ordered.length, id).toBeGreaterThan(1);
      for (let i = 1; i < ordered.length; i++)
        expect(ordered[i - 1]![1], id).toBeLessThan(ordered[i]![0]);
    }
    for (const f of [...REG.fields, ...REG.derived])
      if (f.kind === 'ordinal' && typeof f.values![0] === 'number')
        expect(
          [...f.values!].sort((a, b) => (a as number) - (b as number)),
          f.id,
        ).toEqual(f.values);
  });

  it('the reasons in notRegistered hold: AETERM = AEDECOD, ARM = TRT01P, ACTARM = TRT01A', () => {
    for (const a of outputs) {
      for (const r of a.datasets['ADAE'] ?? []) expect(r['AETERM']).toBe(r['AEDECOD']);
      for (const r of a.datasets['ADSL'] ?? []) {
        expect(r['ARM']).toBe(r['TRT01P']);
        expect(r['ACTARM']).toBe(r['TRT01A']);
      }
    }
  });
});
