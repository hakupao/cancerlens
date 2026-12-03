import { describe, expect, it } from 'vitest';
import {
  backticked,
  compareAdam,
  compareAssertions,
  compareSdtm,
  compareViews,
  requestDatasets,
  section,
  tableRows,
} from './doc-spec.ts';

describe('section and tableRows', () => {
  const doc = '# T\n## 1. A\ntext\n### 1.1 B\n| x | y |\n|---|---|\n| 1 | 2 |\n\n## 2. C\nmore';
  it('cuts a section at the next heading of the same or a higher level', () => {
    expect(section(doc, '## 1.')).toContain('### 1.1 B');
    expect(section(doc, '## 1.')).not.toContain('more');
  });
  it('throws on a missing heading instead of comparing nothing', () => {
    expect(() => section(doc, '## 9.')).toThrow(/no heading/);
  });
  it('reads the body rows with their header', () => {
    expect(tableRows(section(doc, '### 1.1'))).toEqual([{ header: ['x', 'y'], cells: ['1', '2'] }]);
  });
  it('expands a backticked range', () => {
    expect(backticked('`STRAT1R`–`STRAT3R` and `AGE`')).toEqual([
      'STRAT1R',
      'STRAT2R',
      'STRAT3R',
      'AGE',
    ]);
  });
});

const SDTM_DOC = `## 4. SDTM
| Domain | Structure | Variables populated (Core) | CT | Null Exp |
|---|---|---|---|---|
| **DM** | 1 / subject | SUBJID (Req), AGE (Exp), MHLOC (added qualifier) | — | ACTARMUD |
## 5. ADaM`;
const sdtmRules = [
  { domain: 'DM', variable: 'STUDYID', core: 'Req', op: 'const', params: { value: 'X' } },
  { domain: 'DM', variable: 'SUBJID', core: 'Req', op: 'copy' },
  { domain: 'DM', variable: 'AGE', core: 'Exp', op: 'copy' },
  { domain: 'DM', variable: 'MHLOC', core: 'Perm', op: 'copy' },
  { domain: 'DM', variable: 'ACTARMUD', core: 'Exp', op: 'const', params: { value: null } },
];

describe('compareSdtm (§4)', () => {
  it('accepts a table that matches the spec', () => {
    const r = compareSdtm(SDTM_DOC, sdtmRules);
    expect(r.problems).toEqual([]);
    expect(r.inspected).toEqual({ domains: 1, variables: 4 });
  });
  it('reports a variable the spec has and the doc does not list', () => {
    const r = compareSdtm(SDTM_DOC, [
      ...sdtmRules,
      { domain: 'DM', variable: 'SEX', core: 'Req', op: 'copy' },
    ]);
    expect(r.problems).toEqual(['§4 DM: spec/sdtm.json populates SEX / doc does not list it']);
  });
  it('reports a different Core', () => {
    const r = compareSdtm(
      SDTM_DOC,
      sdtmRules.map((x) => (x.variable === 'AGE' ? { ...x, core: 'Perm' } : x)),
    );
    expect(r.problems).toEqual(['§4 DM AGE: doc says Core Exp / spec/sdtm.json says Perm']);
  });
  it('reports a null column the doc does not list, and a domain without a row', () => {
    const r = compareSdtm(SDTM_DOC.replace('ACTARMUD', '—'), [
      ...sdtmRules,
      { domain: 'AE', variable: 'AETERM', core: 'Req', op: 'copy' },
    ]);
    expect(r.problems).toEqual([
      '§4 DM: spec/sdtm.json keeps ACTARMUD as a null column / doc does not list it (column "Null Exp")',
      "§4: spec/sdtm.json has domain AE / the doc's table has no row for it",
    ]);
  });
  it('a rule with per-form overrides is populated, not a null column', () => {
    const doc = SDTM_DOC.replace('AGE (Exp)', 'AGE (Exp), RSSTRESN (Perm, ECOG only)');
    const r = compareSdtm(doc, [
      ...sdtmRules,
      {
        domain: 'DM',
        variable: 'RSSTRESN',
        core: 'Perm',
        op: 'const',
        params: { value: null },
        byForm: { F06: {} },
      },
    ]);
    expect(r.problems).toEqual([]);
  });
});

const ADAM_DOC = `### 5.0 ADaM variable lists

**ADSL**: one per subject.

| Variable | Label | Derivation | Mark |
|---|---|---|---|
| STUDYID, USUBJID | — | DM | ✓2 |
| AGE / AGEGR1 | Age | DM; flag AGEGRF when imputed | ✓2 |

**ADTR** (BDS): \`PARAMCD = SUMDIAM\`, "Sum".

Variables:
- \`AVAL\`, \`BASE\`.

### 5.1 next`;
const adamRules = ['STUDYID', 'USUBJID', 'AGE', 'AGEGR1', 'AGEGRF']
  .map((v) => ({ dataset: 'ADSL', variable: v }))
  .concat(
    ['STUDYID', 'USUBJID', 'PARAMCD', 'PARAM', 'AVAL', 'BASE'].map((v) => ({
      dataset: 'ADTR',
      variable: v,
    })),
  );

const COMP = { 'ADSL.AGEGRF': 'AGE' };

describe('compareAdam (§5.0)', () => {
  it("a variable named only in another row's derivation is not listed (its own row was deleted)", () => {
    const doc = ADAM_DOC.replace(
      '| AGE / AGEGR1 | Age | DM; flag AGEGRF when imputed | ✓2 |',
      '| AGE | Age | DM; AGEGR1 from AGE; flag AGEGRF when imputed | ✓2 |',
    );
    expect(compareAdam(doc, adamRules, COMP).problems).toEqual([
      "§5.0 ADSL: spec/adam.json derives ADSL.AGEGR1 / the doc's ADSL list does not name it",
    ]);
  });
  it('a companion counts only in the row the allow-list names', () => {
    expect(compareAdam(ADAM_DOC, adamRules, { 'ADSL.AGEGRF': 'STUDYID' }).problems).toEqual([
      "§5.0 ADSL: spec/adam.json derives ADSL.AGEGRF / the doc's ADSL list does not name it",
    ]);
  });
  it('accepts lists that match the spec (implicit keys, PARAMCD with its label, a companion named in a derivation)', () => {
    const r = compareAdam(ADAM_DOC, adamRules, COMP);
    expect(r.problems).toEqual([]);
    expect(r.inspected.datasets).toBe(2);
  });
  it('reports a spec variable the list does not name', () => {
    const r = compareAdam(ADAM_DOC, [...adamRules, { dataset: 'ADTR', variable: 'SRCVAR' }], COMP);
    expect(r.problems).toEqual([
      "§5.0 ADTR: spec/adam.json derives ADTR.SRCVAR / the doc's ADTR list does not name it",
    ]);
  });
  it('reports a documented variable the spec does not derive (a renamed spec variable)', () => {
    const r = compareAdam(
      ADAM_DOC,
      adamRules.map((x) => (x.variable === 'BASE' ? { ...x, variable: 'BASEX' } : x)),
      COMP,
    );
    expect(r.problems).toEqual([
      '§5.0 ADTR: doc names BASE / spec/adam.json has no ADTR.BASE',
      "§5.0 ADTR: spec/adam.json derives ADTR.BASEX / the doc's ADTR list does not name it",
    ]);
  });
});

const VIEW_DOC = `### 2.1 What each view needs

| # | View | ADaM inputs | SDTM | CDASH |
|---|---|---|---|---|
| V2 | Table 1 | ADSL: \`AGE\` \`SEX\` | DM | F01 |
| V3 | KM | ADTTE: \`AVAL\`; ADSL: \`TRT01P\` | DS | F08 |
| V4 | Same | as V3 | as V3 | as V3 |

### 2.2 Coverage matrix

| View | ADSL | ADTTE | ADRS | ADTR | ADAE | DM |
|---|---|---|---|---|---|---|
| V2 Table 1 | ● | | | | | ○ |
| V3 KM | ● | ● | | | | |
| V4 Same | ● | ● | | | | |

## 3. next`;
const viewRules = [
  ...['AGE', 'SEX', 'TRT01P'].map((v) => ({ dataset: 'ADSL', variable: v })),
  { dataset: 'ADTTE', variable: 'AVAL' },
];
const code = {
  table1Rows: ['ADSL.AGE', 'ADSL.SEX'],
  subgroups: [],
  requests: { V3: [{ v: 1, type: 'km', param: 'PFS', by: 'ADSL.TRT01P' }] },
};

describe('compareViews (§2.1, §2.2)', () => {
  it('accepts views whose inputs, matrix marks and requests agree', () => {
    const r = compareViews(VIEW_DOC, viewRules, code);
    expect(r.problems).toEqual([]);
    expect(r.inspected).toMatchObject({ views: 3, matrixRows: 3, viewsWithRequests: 1 });
  });
  it('reports a dataset a view reads that the matrix does not mark (V10 / V14 kind of drift)', () => {
    const r = compareViews(VIEW_DOC, viewRules, {
      ...code,
      requests: {
        V3: [{ v: 1, type: 'aggregate', source: 'ADAE', by: [{ field: 'ADSL.TRT01A' }] }],
      },
    });
    expect(r.problems).toEqual([
      "§2.2 V3: the site's requests for this view read ADAE / the matrix has no ● for ADAE",
      "§2.2 V3: the matrix marks ADTTE ● / the site's requests for this view do not read ADTTE",
    ]);
  });
  it('reports a matrix mark that §2.1 does not name, and a variable the spec lacks', () => {
    const doc = VIEW_DOC.replace('| V2 Table 1 | ● | |', '| V2 Table 1 | ● | ● |').replace(
      '`SEX`',
      '`SEXX`',
    );
    const r = compareViews(doc, viewRules, { ...code, table1Rows: ['ADSL.AGE', 'ADSL.SEXX'] });
    expect(r.problems).toEqual([
      '§2.1 V2: doc names ADSL.SEXX / spec/adam.json has no such variable',
      '§2.2 V2: the matrix marks ADTTE ● / §2.1 does not name ADTTE as an input',
    ]);
  });
  it('reports Table 1 rows that differ from the doc', () => {
    const r = compareViews(VIEW_DOC, viewRules, { ...code, table1Rows: ['ADSL.SEX', 'ADSL.AGE'] });
    expect(r.problems).toEqual([
      '§2.1 V2: doc lists ADSL.AGE ADSL.SEX / Table 1 (TABLE1_ROWS) shows ADSL.SEX ADSL.AGE',
    ]);
  });
  it('reads the datasets of a request from its type, source and fields', () => {
    expect([...requestDatasets({ type: 'tte' })].sort()).toEqual(['ADSL', 'ADTTE']);
    expect(
      [
        ...requestDatasets({ type: 'aggregate', source: 'ADSL', by: [{ field: 'DERIVED.BOR' }] }),
      ].sort(),
    ).toEqual(['ADRS', 'ADSL']);
  });
});

const ASSERT_DOC =
  '### 5.5 Consistency\n\n| ID | A | E |\n|---|---|---|\n| A01 | x | y |\n| A02 | x | y |\n\n## 6. next';
const README = `Which rules implement each data-spec §5.5 assertion:

| Assertion | Rules |
| --- | --- |
| A01 | CL-C001, CL-S001 |
| A02 | — not a rule |

Rules beyond §5.5: windows (\`CL-C002\`).

### Next`;
const catalog = {
  assertions: ['A01', 'A02'],
  coverage: [
    { assertion: 'A01', rules: ['CL-C001', 'CL-S001'] },
    { assertion: 'A02', rules: [] },
  ],
  ruleIds: ['CL-C001', 'CL-C002', 'CL-S001'],
};

describe('compareAssertions (§5.5, src/pipeline/README.md, the catalog)', () => {
  it('accepts a README that matches the catalog', () => {
    const r = compareAssertions(ASSERT_DOC, README, catalog);
    expect(r.problems).toEqual([]);
    expect(r.inspected).toEqual({ assertions: 2, readmeRows: 2, rules: 3 });
  });
  it('reports a rule added to the catalog but named nowhere in the README', () => {
    const r = compareAssertions(ASSERT_DOC, README, {
      ...catalog,
      ruleIds: [...catalog.ruleIds, 'CL-A001'],
    });
    expect(r.problems).toEqual([
      'src/pipeline/README.md: rule CL-A001 is in the catalog / neither the assertion table nor "Rules beyond §5.5" names it',
    ]);
  });
  it('reports an assertion whose rules differ, and an assertion missing from the doc', () => {
    const r = compareAssertions(ASSERT_DOC.replace('| A02 | x | y |\n', ''), README, {
      ...catalog,
      coverage: [{ assertion: 'A01', rules: ['CL-C001'] }, catalog.coverage[1]!],
    });
    expect(r.problems).toEqual([
      '§5.5: doc lists A01 / the catalog (ASSERTIONS) has A01 A02',
      'src/pipeline/README.md A01: README says CL-C001, CL-S001 / coverage() gives CL-C001',
    ]);
  });
});
