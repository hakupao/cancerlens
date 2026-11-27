import Ajv from 'ajv';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { ADAM_SPEC, BUILDERS, DERIVES, type AdamData } from '../../src/pipeline/adam/index.ts';
import { runPipeline } from '../../src/pipeline/index.ts';
import { SDTM_SPEC } from '../../src/pipeline/sdtm/index.ts';

/**
 * The derivation specification is data: its shape is checked against spec/adam.schema.json, its
 * variables against spec/adam-meta.json (order, label, type, Core), every source reference must
 * name a real SDTM or ADaM variable, and it must agree with the code in both directions.
 */
const read = (p: string) =>
  JSON.parse(readFileSync(new URL(`../../spec/${p}`, import.meta.url), 'utf8'));
const schema = read('adam.schema.json');
const spec = read('adam.json');
interface MetaVar {
  dataset: string;
  variable: string;
  order: number;
  label: string;
  type: string;
  core: string;
  /** This study's Core where it departs from the ADaMIG reading in `core` (with the reason). */
  studyCore?: string;
  studyCoreNote?: string;
  mark: string;
  labelChecked: string[];
  typeChecked: string[];
}
const META = read('adam-meta.json') as {
  sources: Record<string, string>;
  datasetOrder: string[];
  variables: MetaVar[];
};
const metaOrder = (d: string) =>
  META.variables
    .filter((v) => v.dataset === d)
    .sort((a, b) => a.order - b.order)
    .map((v) => v.variable);
const validate = new Ajv({ allErrors: true }).compile(schema);
const clone = () => JSON.parse(JSON.stringify(spec));
type R = Record<string, unknown>;

describe('spec/adam.json matches spec/adam.schema.json', () => {
  it('validates', () => {
    expect(validate(spec), JSON.stringify(validate.errors)).toBe(true);
  });
  const BROKEN: Record<string, (s: { rules: R[] } & R) => void> = {
    'an unknown op': (s) => ((s.rules[0] as R)['op'] = 'sql'),
    'a rule without a description': (s) => delete (s.rules[0] as R)['description'],
    'a rule without a source list': (s) => delete (s.rules[0] as R)['source'],
    'a source that is neither SDTM nor ADaM': (s) =>
      ((s.rules[0] as R)['source'] = [{ form: 'F01', field: 'SEX' }]),
    'a label longer than 40 characters': (s) => ((s.rules[0] as R)['label'] = 'x'.repeat(41)),
    'a variable name longer than 8 characters': (s) =>
      ((s.rules[0] as R)['variable'] = 'TOOLONGNAME'),
    'an SDTM-style Core value': (s) => ((s.rules[0] as R)['core'] = 'Exp'),
    'a date rule of type Char': (s) => {
      (s.rules.find((r) => r['op'] === 'date') as R)['type'] = 'Char';
    },
    'a dataset without a record builder': (s) =>
      delete ((s['datasets'] as R[])[0]!['records'] as R)['builder'],
    'an unknown property on a rule': (s) => ((s.rules[0] as R)['sas'] = 'x'),
  };
  for (const [name, mutate] of Object.entries(BROKEN)) {
    it(`rejects ${name}`, () => {
      const s = clone();
      mutate(s);
      expect(validate(s)).toBe(false);
    });
  }
});

describe('spec/adam.json against spec/adam-meta.json (ADaM metadata, secondary verification)', () => {
  it('every rule has the meta label, type and Core (the study Core where one is given), and is marked ✓2 or S', () => {
    for (const r of ADAM_SPEC.rules) {
      const m = META.variables.find((v) => v.dataset === r.dataset && v.variable === r.variable);
      expect(m, `${r.dataset}.${r.variable}`).toBeDefined();
      expect([r.label, r.type, r.core], `${r.dataset}.${r.variable}`).toEqual([
        m?.label,
        m?.type,
        m?.studyCore ?? m?.core,
      ]);
      if (m?.studyCore !== undefined) {
        expect(m.studyCore, `${r.dataset}.${r.variable}`).not.toBe(m.core);
        expect(m.studyCoreNote, `${r.dataset}.${r.variable}: studyCoreNote`).toMatch(/\S/);
      }
      expect(['✓2', 'S']).toContain(m?.mark);
    }
    expect(META.variables.length).toBe(ADAM_SPEC.rules.length);
  });
  it('within each dataset the rules follow the meta order', () => {
    for (const d of ADAM_SPEC.datasets) {
      expect(ADAM_SPEC.rules.filter((r) => r.dataset === d.dataset).map((r) => r.variable)).toEqual(
        metaOrder(d.dataset),
      );
    }
  });
  it('every checked label / type names a listed source', () => {
    for (const v of META.variables) {
      for (const s of [...v.labelChecked, ...v.typeChecked])
        expect(Object.keys(META.sources)).toContain(s);
    }
  });
  it('variables carried from SDTM keep the SDTMIG label (spec/sdtmig-meta.json)', () => {
    const ig = read('sdtmig-meta.json') as {
      variables: { domain: string; variable: string; label: string }[];
    };
    const carried = ADAM_SPEC.rules.filter(
      (x) => x.op === 'copy' && x.source.some((s) => 'domain' in s && s.variable === x.variable),
    );
    expect(carried.length).toBeGreaterThan(10);
    for (const r of carried) {
      const src = r.source[0] as { domain: string };
      const s = ig.variables.find((v) => v.domain === src.domain && v.variable === r.variable);
      expect(r.label, r.variable).toBe(s?.label);
    }
  });
});

describe('spec and implementation agree', () => {
  let adam: AdamData;
  beforeAll(() => {
    adam = runPipeline(1).adam;
  });

  it('every derive:<name> and builder in the spec is registered, and every registered one is used', () => {
    const used = new Set<string>();
    for (const r of ADAM_SPEC.rules)
      for (const op of [r.op, ...Object.values(r.byKind ?? {}).map((o) => o.op)])
        if (op?.startsWith('derive:')) used.add(op.slice('derive:'.length));
    expect([...used].sort()).toEqual(Object.keys(DERIVES).sort());
    expect(ADAM_SPEC.datasets.map((d) => d.records.builder).sort()).toEqual(
      Object.keys(BUILDERS).sort(),
    );
  });

  it('every source reference names a real variable: SDTM in spec/sdtm.json, ADaM in spec/adam.json (an earlier dataset, ADSL, or the same record)', () => {
    const sdtm = new Set(SDTM_SPEC.rules.map((r) => `${r.domain}.${r.variable}`));
    const adamVars = new Set(ADAM_SPEC.rules.map((r) => `${r.dataset}.${r.variable}`));
    const order = ADAM_SPEC.datasets.map((d) => d.dataset);
    const bad: string[] = [];
    const checkRef = (
      where: string,
      ds: string,
      ref: { domain?: string; dataset?: string; variable: string },
    ) => {
      if (ref.domain !== undefined) {
        if (!sdtm.has(`${ref.domain}.${ref.variable}`))
          bad.push(`${where}: ${ref.domain}.${ref.variable}`);
      } else {
        const k = `${String(ref.dataset)}.${ref.variable}`;
        if (!adamVars.has(k) || order.indexOf(String(ref.dataset)) > order.indexOf(ds))
          bad.push(`${where}: ${k}`);
      }
    };
    for (const r of ADAM_SPEC.rules) {
      const refs = [...r.source, ...Object.values(r.byKind ?? {}).flatMap((o) => o.source ?? [])];
      for (const ref of refs) checkRef(`${r.dataset}.${r.variable}`, r.dataset, ref as never);
      // a rule that is not a constant, a parameter or the cut-off must say where it comes from
      if (refs.length === 0 && !['const', 'param', 'derive:cutoff'].includes(r.op))
        bad.push(`${r.dataset}.${r.variable}: no source`);
    }
    for (const d of ADAM_SPEC.datasets)
      for (const ref of d.records.source) checkRef(`${d.dataset} records`, d.dataset, ref as never);
    expect(bad).toEqual([]);
  });

  it('datasets come out in spec order; meta lists the same datasets', () => {
    expect(Object.keys(adam.datasets)).toEqual(ADAM_SPEC.datasets.map((d) => d.dataset));
    expect([...META.datasetOrder].sort()).toEqual(Object.keys(adam.datasets).sort());
  });

  it('every record has exactly its dataset variables in meta order, with values of the declared type', () => {
    for (const d of ADAM_SPEC.datasets) {
      const vars = metaOrder(d.dataset);
      const recs = adam.datasets[d.dataset] ?? [];
      expect(recs.length, d.dataset).toBeGreaterThan(0);
      const types = new Map(
        ADAM_SPEC.rules.filter((r) => r.dataset === d.dataset).map((r) => [r.variable, r.type]),
      );
      for (const r of recs) {
        expect(Object.keys(r), d.dataset).toEqual(vars);
        for (const [k, v] of Object.entries(r)) {
          if (v === null) continue;
          expect(typeof v, `${d.dataset}.${k}`).toBe(types.get(k) === 'Num' ? 'number' : 'string');
          if (types.get(k) === 'Num' && k.endsWith('DT')) expect(Number.isInteger(v), k).toBe(true);
        }
      }
    }
  });

  it('every variable has a value somewhere (seed 1)', () => {
    const empty = ADAM_SPEC.rules
      .filter((r) => !(adam.datasets[r.dataset] ?? []).some((x) => x[r.variable] !== null))
      .map((r) => `${r.dataset}.${r.variable}`);
    expect(empty).toEqual([]);
  });

  it('every lookup is used, and keys of each dataset are unique', () => {
    const used = new Set<string>();
    const walk = (p: unknown) => {
      if (p && typeof p === 'object') {
        const l = (p as R)['lookup'];
        if (typeof l === 'string') used.add(l);
        Object.values(p).forEach(walk);
      }
    };
    for (const r of ADAM_SPEC.rules) walk([r.params, r.byKind]);
    expect([...used].sort()).toEqual(Object.keys(ADAM_SPEC.lookups).sort());
    for (const d of ADAM_SPEC.datasets) {
      const keys = (adam.datasets[d.dataset] ?? []).map((r) =>
        d.keys.map((k) => String(r[k])).join('|'),
      );
      expect(new Set(keys).size, d.dataset).toBe(keys.length);
    }
  });

  it('the cut-off of the spec equals the SDTM / CDASH cut-off', () => {
    expect(adam.meta.DCUTDT).toBe(ADAM_SPEC.constants.DCUTDT);
  });
});
