/**
 * The safety section against its independent reference (scripts/reference/safety_reference.py,
 * plain Python and statsmodels on safety-inputs.json): for six groups (the whole safety
 * population, a subgroup, one planned arm, one patient, a patient without any treatment-emergent
 * event, no patient) and both "every event" and "treatment-related only", the engine's counts
 * through the page's model: the arms and their sizes, "any adverse event", every organ-system
 * group and every event term at any grade and at grade ≥ 3, in the page's order; the butterfly
 * plot's terms (default and all), both arms' counts and the difference with its interval at both
 * grades. Subjects are positions in the safety population; the SHA-256 of the ids in that order
 * ties them to the page's subjects. The literal anchors are request-protocol §2.8 examples 5 and 6.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createTranslator } from 'next-intl';
import { beforeAll, describe, expect, it } from 'vitest';
import { run, type AggregateResult } from '../../src/engine/aggregate/index.ts';
import { prepare, type Prepared } from '../../src/engine/query/index.ts';
import type { Row } from '../../src/pipeline/adam/types.ts';
import { PUBLISHED_SEED, runPipeline, sha256Text } from '../../src/pipeline/index.ts';
import en from '../../src/i18n/en.json';
import {
  aeChoice,
  aeTableModel,
  bflyModel,
  type AeExtra,
  type AeTableModel,
} from '../../src/ui/charts/build/ae.ts';
import type { Ctx } from '../../src/ui/charts/build/types.ts';
import { makeFormat } from '../../src/ui/charts/format.ts';
import { makeLabels } from '../../src/ui/charts/labels.ts';
import { ARM_CTL, ARM_EXP, namePalette } from '../../src/ui/charts/tokens.ts';
import { aeBody, aeMapBody } from '../../src/ui/pages/requests.ts';
import { compose, type Body } from '../../src/ui/views/registry.ts';
import { buildSafetyInputs } from '../lib/safety-reference-inputs.ts';

type ByArm = Record<string, number>;
interface Section {
  count: number;
  arms: ByArm;
  any: { all: ByArm; g3: ByArm };
  groups: { key: string; all: ByArm; g3: ByArm; total: number }[];
  terms: { key: string; group: string; all: ByArm; g3: ByArm; total: number }[];
  butterfly: {
    common: string[];
    all: string[];
    rows: Record<
      'all' | 'g3',
      {
        key: string;
        exp: number | null;
        ctl: number | null;
        diff: {
          status: string;
          estimate: number | null;
          lower: number | null;
          upper: number | null;
        };
      }[]
    >;
  };
}
const GROUPS = ['all', 'rasWildType', 'control', 'first', 'noTeae', 'none'] as const;
type GroupName = (typeof GROUPS)[number];

const DIR = new URL('../reference/', import.meta.url);
const RAW = readFileSync(new URL('safety-inputs.json', DIR));
const EX = JSON.parse(readFileSync(new URL('safety-expected.json', DIR), 'utf8')) as {
  inputsSha256: string;
  idsSha256: string;
  versions: Record<string, string>;
  groups: Record<GroupName, number | number[]>;
  sections: Record<GroupName, Record<'all' | 'related', Section>>;
  records: Record<string, { records: number; subjects: number }>;
  flags: { termFlagEqual: boolean; groupFlagEqual: boolean; relatedLostByFlag: number };
};

const t = createTranslator({ locale: 'en', messages: en as never, namespace: 'chart' as never });
const tt = (k: string, v?: Record<string, string | number>) =>
  (t as (a: string, b?: unknown) => string)(k, v);
const CTX: Ctx = {
  palette: namePalette(),
  labels: makeLabels(en as unknown as Record<string, unknown>, tt, makeFormat('en', tt('nr'))),
  mode: 'light',
  width: 900,
  labelWidth: 200,
};
const TOL = 12; // decimal places: 1e-12

let P: Prepared;
let ids: string[];
let compared = 0;
beforeAll(() => {
  const { adam } = runPipeline(PUBLISHED_SEED);
  P = prepare(adam);
  ids = (adam.datasets as Record<string, Row[]>)
    ['ADSL']!.filter((r) => r['SAFFL'] === 'Y')
    .map((r) => String(r['USUBJID']));
}, 60_000);

/** The page's group for each reference group: the safety population with the group's conditions
 * (the page puts the current group's conditions in SAF). */
function groupOf(name: GroupName): unknown {
  const where = (w: unknown) => ({ v: 1, population: 'SAF', where: w });
  const one = (pos: number) => where({ field: 'ADSL.USUBJID', op: 'in', value: [ids[pos]] });
  switch (name) {
    case 'all':
      return where({ and: [] });
    case 'rasWildType':
      return where({ field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] });
    case 'control':
      return where({ field: 'ADSL.TRT01P', op: 'in', value: [ARM_CTL] });
    case 'first':
      return one((EX.groups.first as number[])[0]!);
    case 'noTeae':
      return one((EX.groups.noTeae as number[])[0]!);
    case 'none':
      return where({ or: [] });
  }
}
const ask = (body: Body, group: unknown): AggregateResult => {
  const r = run(P, compose(body, group as never));
  if (!r.ok || r.type !== 'aggregate') throw new Error(JSON.stringify(r));
  return r;
};
function section(name: GroupName, related: boolean) {
  const g = groupOf(name);
  const extra: AeExtra = {
    termG3: ask(aeBody('term', true, related), g),
    group: ask(aeBody('group', false, related), g),
    groupG3: ask(aeBody('group', true, related), g),
    any: ask(aeBody('any', false, related), g),
    anyG3: ask(aeBody('any', true, related), g),
    map: ask(aeMapBody(related), g),
  };
  const term = ask(aeBody('term', false, related), g);
  return { term, extra, table: aeTableModel(term, extra, CTX) };
}
/** A model row's counts by arm key (the model's arms are in its own order). */
const byArm = (m: AeTableModel, xs: { x: number }[]) =>
  Object.fromEntries(m.arms.map((a, i) => [a.key, xs[i]!.x]));
const same = (a: unknown, b: unknown) => {
  expect(a).toEqual(b);
  compared += 1;
};

describe('the reference files', () => {
  it('safety-inputs.json is what the pipeline produces now (rerun make-safety-inputs.ts and safety_reference.py if not)', async () => {
    expect(JSON.parse(RAW.toString('utf8'))).toEqual(
      JSON.parse(JSON.stringify(await buildSafetyInputs())),
    );
  });
  it('safety-expected.json was computed from these inputs with the pinned versions', () => {
    expect(EX.inputsSha256).toBe(createHash('sha256').update(RAW).digest('hex'));
    expect(EX.versions).toMatchObject({ statsmodels: '0.15.0', scipy: '1.18.1' });
  });
  it('the positions are the page subjects: the SHA-256 of the safety population ids in ADSL order', async () => {
    expect(EX.idsSha256).toBe(await sha256Text(ids.join('\n')));
    expect(ids).toHaveLength(EX.sections.all.all.count);
  });
});

describe('literal anchors (request-protocol §2.8 examples 5 and 6, seed 1016)', () => {
  it('diarrhoea 129 / 232 and 82 / 228; any grade ≥ 3: 204 / 232 and 176 / 228', () => {
    const { table } = section('all', false);
    const d = table.groups.flatMap((g) => g.terms).find((r) => r.key === 'Diarrhoea')!;
    expect(table.arms.map((a) => [a.key, a.n])).toEqual([
      [ARM_EXP, 232],
      [ARM_CTL, 228],
    ]);
    expect(d.all.map((c) => c.x)).toEqual([129, 82]);
    expect(table.any.g3.map((c) => c.x)).toEqual([204, 176]);
    expect(table.any.all.map((c) => c.x)).toEqual([232, 227]);
  });
  it('grade ≥ 3 records: 352 of 204 subjects and 280 of 176 (the engine and the reference)', () => {
    const r = ask(
      {
        v: 1,
        type: 'aggregate',
        source: 'ADAE',
        where: {
          and: [
            { field: 'ADAE.TRTEMFL', op: 'is', value: 'Y' },
            { field: 'ADAE.ATOXGRN', op: 'between', value: { min: 3 } },
          ],
        },
        by: [{ field: 'ADSL.TRT01A', missing: false }],
        metric: { count: 'records' },
      },
      groupOf('all'),
    );
    const got = Object.fromEntries(
      r.cells.map((c) => [String(c.key[0]), { records: c.value, subjects: c.subjects }]),
    );
    expect(got).toEqual({
      [ARM_EXP]: { records: 352, subjects: 204 },
      [ARM_CTL]: { records: 280, subjects: 176 },
    });
    expect(EX.records).toEqual(got);
  });
});

describe('the counting rule: once per term / group at the worst grade', () => {
  it('the first-worst-occurrence flags give the same patients (every event); with the related filter they lose some, so the page counts distinct patients', () => {
    expect(EX.flags.termFlagEqual).toBe(true);
    expect(EX.flags.groupFlagEqual).toBe(true);
    expect(EX.flags.relatedLostByFlag).toBe(3);
    // one flagged record per patient and term: counted as records, the flag gives the patients
    const flagged = ask(
      {
        ...aeBody('term', false, false),
        where: {
          and: [
            { field: 'ADAE.TRTEMFL', op: 'is', value: 'Y' },
            { field: 'ADAE.AOCCPIFL', op: 'is', value: 'Y' },
          ],
        },
        metric: { count: 'records' },
      },
      groupOf('all'),
    );
    const plain = ask(aeBody('term', false, false), groupOf('all'));
    expect(flagged.cells.map((c) => c.value)).toEqual(plain.cells.map((c) => c.subjects));
  });
});

describe.each(GROUPS)('group %s', (name) => {
  it.each(['all', 'related'] as const)(
    '%s events: the table, row by row in the page order',
    (kind) => {
      const ex = EX.sections[name][kind];
      const { table, term } = section(name, kind === 'related');
      same(Object.fromEntries(table.arms.map((a) => [a.key, a.n])), ex.arms);
      if (Object.keys(ex.arms).length === 0) {
        // no patient: the tile says so, nothing is counted
        expect(table.groupCount).toBe(0);
        return;
      }
      same(byArm(table, table.any.all), ex.any.all);
      same(byArm(table, table.any.g3), ex.any.g3);
      same(
        table.groups.map((g) => g.row.key),
        ex.groups.map((g) => g.key),
      );
      for (const [i, g] of table.groups.entries()) {
        const e = ex.groups[i]!;
        same(byArm(table, g.row.all), e.all);
        same(byArm(table, g.row.g3), e.g3);
        same(g.row.total, e.total);
        const terms = ex.terms.filter((x) => x.group === g.row.key);
        same(
          g.terms.map((r) => r.key),
          terms.map((x) => x.key),
        );
        for (const [j, r] of g.terms.entries()) {
          same(byArm(table, r.all), terms[j]!.all);
          same(byArm(table, r.g3), terms[j]!.g3);
          same(r.total, terms[j]!.total);
        }
      }
      // every term of the reference is in the table, in some group
      same(table.groups.flatMap((g) => g.terms).length, ex.terms.length);
      // the butterfly plot's rows: default (common) and every term
      const choice = aeChoice(term);
      same(choice.common, ex.butterfly.common);
      same(choice.all, ex.butterfly.all);
    },
  );
  it.each(['all', 'related'] as const)(
    '%s events: the butterfly plot at both grades, every difference and interval',
    (kind) => {
      const ex = EX.sections[name][kind];
      for (const grade of ['all', 'g3'] as const) {
        const r = ask(aeBody('term', grade === 'g3', kind === 'related'), groupOf(name));
        const m = bflyModel(r, ex.butterfly.all, CTX);
        const rows = ex.butterfly.rows[grade];
        same(
          m.rows.map((x) => x.key),
          rows.map((x) => x.key),
        );
        for (const [i, row] of m.rows.entries()) {
          const e = rows[i]!;
          same(row.exp?.x ?? null, e.exp);
          same(row.ctl?.x ?? null, e.ctl);
          same(row.diff.status, e.diff.status);
          for (const k of ['estimate', 'lower', 'upper'] as const) {
            if (e.diff[k] === null) same(row.diff[k], null);
            else {
              expect(row.diff[k]).toBeCloseTo(e.diff[k]!, TOL);
              compared += 1;
            }
          }
        }
      }
    },
  );
});

describe('totals', () => {
  it('compared more than 3000 numbers', () => {
    expect(compared).toBeGreaterThan(3000);
  });
});
