import Ajv from 'ajv';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  catalogOf,
  evaluate,
  FIELDS,
  prepare,
  validate,
  type Registry,
} from '../../src/engine/index.ts';
import { RWD_FIELDS, RWD_POPULATION } from '../../src/engine/rwd-fields.ts';
import { compileCondition } from '../../src/engine/query/validate.ts';
import type { Value } from '../../src/pipeline/adam/types.ts';
import { RWD_PUBLISHED_SEED, RWD_SPEC, runRwd, type RwdAnl } from '../../src/pipeline/rwd/index.ts';
import { RWD_CONCEPTS } from '../../src/pipeline/rwd/design.ts';

/**
 * The cohort's field registry (spec/rwd-fields.json) is data, as the trial's: its shape is checked
 * against spec/rwd-fields.schema.json, every registered variable against spec/rwd.json anl, every
 * values list against the list it names, the values against the output of seeds 1-3 and of the
 * published cohort seed, and every field and value against the three dictionaries.
 */
const read = (p: string) =>
  JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));
const REG = RWD_FIELDS as Registry;
const ANL_META = new Map(
  Object.entries(RWD_SPEC.anl.datasets).flatMap(([ds, vars]) =>
    (vars as { variable: string; type: 'Char' | 'Num'; label: string }[]).map((v) => [
      `${ds}.${v.variable}`,
      v,
    ]),
  ),
);
const DICTS = Object.fromEntries(
  ['en', 'ja', 'zh'].map((l) => [l, read(`src/i18n/${l}.json`) as Record<string, unknown>]),
);
const key = (s: string) => s.replace(/\./g, '_');

describe('spec/rwd-fields.json matches spec/rwd-fields.schema.json', () => {
  const validator = () => new Ajv({ allErrors: true }).compile(read('spec/rwd-fields.schema.json'));
  it('is valid', () => {
    const v = validator();
    const ok = v(read('spec/rwd-fields.json'));
    expect(v.errors ?? []).toEqual([]);
    expect(ok).toBe(true);
  });
  it('the schema rejects a trial source, a derived field, another population', () => {
    const v = validator();
    const base = read('spec/rwd-fields.json');
    const field = { id: 'ADSL.SEX', dataset: 'ADSL', variable: 'SEX', kind: 'category' };
    expect(v({ ...base, fields: [{ ...field, values: ['F'], source: { ct: 'C66731' } }] })).toBe(
      false,
    );
    expect(v({ ...base, derived: [{ id: 'DERIVED.X' }] })).toBe(false);
    expect(v({ ...base, populations: { ITT: { and: [] } } })).toBe(false);
    expect(v({ ...base, fields: [{ ...field, values: ['F'], source: { rwd: 'cancers' } }] })).toBe(
      true,
    );
  });
});

describe('registered fields and spec/rwd.json anl', () => {
  it('ids are unique and read <DATASET>.<VARIABLE>, of the subject dataset only', () => {
    const ids = REG.fields.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const f of REG.fields) {
      expect(f.id).toBe(`${f.dataset}.${f.variable}`);
      expect(f.dataset).toBe('ADSL');
    }
    expect(REG.datasets).toEqual(['ADSL']);
    expect(REG.derived).toEqual([]);
  });

  it('every registered variable is an anl variable; kind and type agree', () => {
    for (const f of REG.fields) {
      const m = ANL_META.get(f.id);
      expect(m, f.id).toBeDefined();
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
      if (f.values) expect(new Set(f.values.map((x) => typeof x)).size, f.id).toBe(1);
    }
  });

  it('every anl variable is registered or listed in notRegistered with a reason, never both', () => {
    const registered = new Set(REG.fields.map((f) => f.id));
    const excluded = REG.notRegistered.flatMap((n) => n.variables);
    expect(new Set(excluded).size).toBe(excluded.length);
    for (const n of REG.notRegistered) expect(n.reason.length).toBeGreaterThan(20);
    for (const id of excluded) {
      expect(ANL_META.has(id), id).toBe(true);
      expect(registered.has(id), id).toBe(false);
    }
    const all = new Set([...registered, ...excluded]);
    expect([...ANL_META.keys()].filter((k) => !all.has(k))).toEqual([]);
  });

  it('neither the metastasis sites, the treatment lines nor the outcomes are a condition', () => {
    const ids = new Set(REG.fields.map((f) => f.id));
    for (const v of ['NMETS', 'NLOT', 'TRTFL', 'LOT1REG', 'DTHFL', 'DTHDT', 'LSTRECDT'])
      expect(ids.has(`ADSL.${v}`), v).toBe(false);
  });

  it('values lists follow their source', () => {
    for (const f of REG.fields) {
      const s = f.source;
      if (!s) continue;
      if (s.study) expect(s.study.length, f.id).toBeGreaterThan(10);
      else if (s.rwd === 'cancers') expect(f.values).toEqual(Object.keys(RWD_SPEC.cancers));
      else if (s.rwd === 'histology')
        expect(f.values).toEqual(
          RWD_CONCEPTS.filter((c) => c.code.startsWith('OSK-HI-')).map((c) => c.code),
        );
      else throw new Error(`${f.id}: unknown source`);
    }
  });

  it('the population ALL is every patient, a subject-level condition', () => {
    expect(Object.keys(REG.populations)).toEqual([RWD_POPULATION]);
    expect(compileCondition(REG.populations[RWD_POPULATION], catalogOf(REG), null).errors).toEqual(
      [],
    );
  });
});

describe('the data of seeds 1-3 and of the published seed stays inside the registry', () => {
  const SEEDS = [1, 2, 3, RWD_PUBLISHED_SEED];
  let outputs: RwdAnl[] = [];
  beforeAll(() => {
    outputs = SEEDS.map((s) => runRwd(s).anl);
  });
  const seen = (id: string, of: RwdAnl[] = outputs) => {
    const variable = id.slice(id.indexOf('.') + 1);
    const out = new Set<Value>();
    for (const a of of) for (const r of a.datasets.ADSL) out.add(r[variable] ?? null);
    return out;
  };

  it('every value of a category / ordinal field is in its list; numbers and dates finite', () => {
    const bad: string[] = [];
    for (const f of REG.fields) {
      for (const v of seen(f.id)) {
        if (v === null) continue;
        if (f.values && !f.values.includes(v)) bad.push(`${f.id}=${JSON.stringify(v)}`);
        if (f.kind === 'number' || f.kind === 'date') expect(Number.isFinite(v), f.id).toBe(true);
        if (f.kind === 'date') expect(Number.isInteger(v), f.id).toBe(true);
        if (f.open) expect(typeof v, f.id).toBe('string');
      }
    }
    expect(bad).toEqual([]);
  });

  it('the published seed produces every listed value', () => {
    const published = [outputs[SEEDS.indexOf(RWD_PUBLISHED_SEED)]!];
    const never: Record<string, Value[]> = {};
    for (const f of REG.fields) {
      if (!f.values) continue;
      const s = seen(f.id, published);
      const missing = f.values.filter((v) => !s.has(v));
      if (missing.length) never[f.id] = missing;
    }
    expect(never).toEqual({});
  });

  it('a group of the cohort evaluates; a trial-shaped group (another population) is refused', () => {
    const prepared = prepare(outputs[SEEDS.indexOf(RWD_PUBLISHED_SEED)]!, REG);
    const all = evaluate(prepared, { v: 1, population: 'ALL', where: { and: [] } });
    expect(all.ok && all.count).toBe(2600);
    const lung = evaluate(prepared, {
      v: 1,
      population: 'ALL',
      where: { field: 'ADSL.CANCTYPE', op: 'in', value: ['NSCLC'] },
    });
    expect(lung.ok && lung.count).toBe(910);
    expect(
      validate({ v: 1, population: 'ITT', where: { and: [] } }, REG).map((e) => e.code),
    ).toEqual(['POPULATION']);
    expect(
      validate(
        { v: 1, population: 'ALL', where: { field: 'ADSL.ITTFL', op: 'is', value: 'Y' } },
        REG,
      ).map((e) => e.code),
    ).toEqual(['UNKNOWN_FIELD']);
  });
});

describe('every field and value has a name in the three dictionaries (rwd.fields, rwd.values)', () => {
  for (const [lang, dict] of Object.entries(DICTS)) {
    it(lang, () => {
      const rwd = dict['rwd'] as Record<string, Record<string, unknown>>;
      const missing: string[] = [];
      for (const f of REG.fields) {
        if (typeof rwd['fields']?.[key(f.id)] !== 'string') missing.push(f.id);
        for (const v of f.values ?? []) {
          const table = rwd['values']?.[key(f.id)] as Record<string, unknown> | undefined;
          if (typeof table?.[key(String(v))] !== 'string') missing.push(`${f.id}=${String(v)}`);
        }
      }
      expect(missing).toEqual([]);
    });
  }
});

describe('the population error reads the registry’s populations (Step 44c)', () => {
  it('the trial’s message is unchanged, word for word; the cohort’s names its own', () => {
    const trial = validate({ v: 1, population: 'ALL', where: { and: [] } }, FIELDS as Registry);
    expect(trial).toEqual([
      {
        code: 'POPULATION',
        path: 'population',
        message: 'population is one of SCREENED, ITT, SAF, RSEVAL',
      },
    ]);
    expect(validate({ v: 1, population: 'ITT', where: { and: [] } }, REG)[0]!.message).toBe(
      'population is one of ALL',
    );
  });
});
