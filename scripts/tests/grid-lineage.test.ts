import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FIELDS } from '../../src/engine/fields.ts';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import { SDTM_SPEC } from '../../src/pipeline/sdtm/index.ts';
import { DERIVE_REFERENCES, lineage, type LineageNode } from '../../src/ui/inspector/lineage.ts';
import { CDASH_META } from '../../src/pipeline/meta.ts';
import { buildGridData } from '../../src/ui/grid/dataset.ts';
import { resolveVar, type Known } from '../../src/ui/grid/params.ts';
import { COLUMN_SPECS, LINEAGE_SPECS } from '../../src/ui/grid/specs.ts';

/** Every variable a lineage names (and links to the data page) opens a table and a column. */
const grid = buildGridData(COLUMN_SPECS, runPipeline(PUBLISHED_SEED));
const known: Known = {
  tables: grid.tables.map((t) => ({
    layer: t.meta.layer,
    table: t.meta.table,
    columns: t.meta.columns.map((c) => c.name),
  })),
  subjects: new Set(),
  derived: FIELDS.derived,
};
const flat = (n: LineageNode): LineageNode[] => [n, ...n.children.flatMap(flat)];

describe('lineage ids open on the data page', () => {
  it('registry fields, derived fields and every SDTM variable: no node id the page cannot open', () => {
    const starts = [
      ...FIELDS.fields.map((f) => f.id),
      ...FIELDS.derived.map((d) => d.id),
      ...(SDTM_SPEC.rules as { domain: string; variable: string }[]).map(
        (r) => `${r.domain}.${r.variable}`,
      ),
    ];
    const ids = new Set<string>();
    for (const s of starts)
      for (const n of flat(lineage(s, LINEAGE_SPECS)))
        if (n.level === 'adam' || n.level === 'sdtm' || n.level === 'cdash') ids.add(n.id);
    const cdash = [...ids].filter((i) => /^F\d\d\./.test(i));
    expect(ids.size).toBeGreaterThan(300);
    expect(cdash.length).toBeGreaterThan(80);
    expect([...ids].filter((i) => resolveVar(i, known) === null)).toEqual([]);
  });

  it('a field read on several forms is one node per form that has it', () => {
    const n = flat(lineage('DS.DSTERM', LINEAGE_SPECS)).filter((x) => x.level === 'cdash');
    expect(n.map((x) => x.id).sort()).toEqual(['F16.DSTERM', 'F17.DSTERM']);
    expect(n.every((x) => x.label === 'Verbatim')).toBe(true);
  });
});

describe('lineage of an SDTM variable read from more than its source field', () => {
  const cdashIds = (n: LineageNode) =>
    flat(n)
      .filter((x) => x.level === 'cdash')
      .map((x) => x.id);

  it('DM.AGE: the birth year, month and day, and the informed consent date (its reference)', () => {
    expect(cdashIds(lineage('DM.AGE', LINEAGE_SPECS))).toEqual([
      'F01.BRTHYY',
      'F01.BRTHMO',
      'F01.BRTHDD',
      'F02.DSSTDAT',
    ]);
  });

  it('DM.BRTHDTC: the birth year, month and day', () => {
    expect(cdashIds(lineage('DM.BRTHDTC', LINEAGE_SPECS))).toEqual([
      'F01.BRTHYY',
      'F01.BRTHMO',
      'F01.BRTHDD',
    ]);
  });

  it('only the informed consent date is marked as the reference date of the rule', () => {
    const marked = flat(lineage('DM.AGE', LINEAGE_SPECS))
      .filter((x) => x.level === 'cdash')
      .map((x) => [x.id, x.reference ?? null]);
    expect(marked).toEqual([
      ['F01.BRTHYY', null],
      ['F01.BRTHMO', null],
      ['F01.BRTHDD', null],
      ['F02.DSSTDAT', 'consent'],
    ]);
  });

  it('ADSL.AGEGR1 reaches the same four CRF fields through DM.AGE', () => {
    expect(cdashIds(lineage('ADSL.AGEGR1', LINEAGE_SPECS))).toEqual([
      'F01.BRTHYY',
      'F01.BRTHMO',
      'F01.BRTHDD',
      'F02.DSSTDAT',
    ]);
  });

  it('a parameter or reference naming a field the CRF metadata lacks is an unrecorded note', () => {
    const specs = structuredClone(LINEAGE_SPECS);
    const rules = specs.sdtm.rules as { domain: string; variable: string; params?: object }[];
    const age = rules.find((r) => r.domain === 'DM' && r.variable === 'AGE')!;
    age.params = { monthField: 'BRTHMO', dayField: 'NOPE' };
    (specs.sdtm as { reference?: Record<string, unknown> }).reference = {
      consent: { form: 'F02', field: 'NOTHERE' },
    };
    const n = flat(lineage('DM.AGE', specs));
    expect(n.filter((x) => x.level === 'cdash').map((x) => x.id)).toEqual([
      'F01.BRTHYY',
      'F01.BRTHMO',
    ]);
    expect(n.filter((x) => x.level === 'note').map((x) => [x.id, x.detail])).toEqual([
      ['unrecorded', 'NOPE'],
      ['unrecorded', 'NOTHERE'],
    ]);
  });
});

describe('the reference dates the lineage traces (DERIVE_REFERENCES) follow the specs and the derivations', () => {
  const sdtm = SDTM_SPEC as unknown as {
    rules: { op: string }[];
    reference: Record<string, { form?: string; field?: string } | string>;
  };
  const refNames = Object.keys(sdtm.reference).filter((k) => typeof sdtm.reference[k] === 'object');

  it('each entry is a derivation the SDTM spec uses, each date a CRF field, labelled in three languages', () => {
    const ops = new Set(sdtm.rules.map((r) => r.op));
    for (const [op, names] of Object.entries(DERIVE_REFERENCES)) {
      expect(ops.has(op), op).toBe(true);
      for (const name of names) {
        const at = sdtm.reference[name] as { form?: string; field?: string } | undefined;
        const field = CDASH_META.forms
          .find((f) => f.form === at?.form)
          ?.fields.find((f) => f.name === at?.field);
        expect(field, `${op}: reference.${name}`).toBeDefined();
        for (const lang of ['en', 'zh', 'ja']) {
          const msgs = JSON.parse(readFileSync(`src/i18n/${lang}.json`, 'utf8'));
          expect(msgs.inspector.lineage.reference?.[name], `${lang}: reference.${name}`).toEqual(
            expect.any(String),
          );
        }
      }
    }
  });

  /**
   * Every key of the SDTM `Subject` a derivation can read as `c.subject.<key>`, with the spec
   * `reference` date it comes from (src/pipeline/sdtm/subject.ts), or null when it is not a
   * reference date. A key not listed here fails the test below, so a new one has to be classed.
   */
  const SUBJECT_KEYS: Record<string, string | null> = {
    consent: 'consent',
    randomization: 'randomization',
    firstDose: 'exposureStart',
    lastDose: 'exposureEnd',
    referenceStart: 'exposureStart', // the first dose if treated
    key: null,
    SITEID: null,
    SUBJID: null,
    forms: null,
    rows: null,
    randomized: null,
    treated: null,
    cache: null,
  };
  /** The reference dates each DERIVES entry of `src` reads as `c.subject.<key>`, and unknown keys. */
  const referenceReads = (src: string, keys: Record<string, string | null>) => {
    const body = src.slice(src.indexOf('export const DERIVES'));
    const starts = [...body.matchAll(/^ {2}(\w+): \{/gm)];
    const reads: Record<string, string[]> = {};
    const unknown: string[] = [];
    starts.forEach((m, i) => {
      const chunk = body.slice(m.index, starts[i + 1]?.index);
      const names = new Set<string>();
      for (const [, key] of chunk.matchAll(/c\.subject\.(\w+)/g)) {
        if (!(key! in keys)) unknown.push(`derive:${m[1]}: c.subject.${key}`);
        else if (keys[key!]) names.add(keys[key!]!);
      }
      if (names.size) reads[`derive:${m[1]}`] = [...names].sort();
    });
    return { reads, unknown };
  };
  const DERIVE_SRC = readFileSync('src/pipeline/sdtm/derive.ts', 'utf8');

  it('every derivation that reads a reference date as c.subject.<key> is traced, or listed here as not traced', () => {
    // each key the table maps to a reference date maps to one the spec has
    for (const name of Object.values(SUBJECT_KEYS))
      if (name !== null) expect(refNames).toContain(name);
    const { reads, unknown } = referenceReads(DERIVE_SRC, SUBJECT_KEYS);
    expect(unknown).toEqual([]);
    // not traced on purpose (Step 54 traced only the age): RFSTDTC is the first dose (its lineage
    // says it has no source); lastBeforeExposure counts from the first dose, or randomization if
    // the subject was never dosed
    const NOT_TRACED = {
      'derive:referenceStart': ['exposureStart'],
      'derive:lastBeforeExposure': ['exposureStart', 'randomization'],
    };
    expect(reads).toEqual({ ...DERIVE_REFERENCES, ...NOT_TRACED });
  });

  it('a c.subject key the table does not class is reported', () => {
    const src =
      'export const DERIVES = {\n  probe: {\n    fn: (c) => c.subject.nextVisit,\n  },\n};';
    expect(referenceReads(src, SUBJECT_KEYS).unknown).toEqual([
      'derive:probe: c.subject.nextVisit',
    ]);
  });
});
