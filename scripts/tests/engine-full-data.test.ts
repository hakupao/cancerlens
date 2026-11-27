import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluate, prepare, type Prepared } from '../../src/engine/index.ts';
import type { Row } from '../../src/pipeline/adam/types.ts';
import { runPipeline } from '../../src/pipeline/index.ts';
import { isoToDays } from '../../src/pipeline/sdtm/dates.ts';
import { BIG_TREE } from '../lib/engine-chain.ts';

/**
 * The engine on the full output of seed 1 (579 screened, 466 ITT), against plain filter code
 * written here: ten conditions counted twice, independently.
 */
let P: Prepared;
let D: Record<string, Row[]>;
beforeAll(() => {
  const { adam } = runPipeline(1);
  D = adam.datasets;
  P = prepare(adam);
});

const rows = (d: string) => D[d] ?? [];
const pop: Record<string, (r: Row) => boolean> = {
  SCREENED: () => true,
  ITT: (r) => r['ITTFL'] === 'Y',
  SAF: (r) => r['SAFFL'] === 'Y',
  RSEVAL: (r) => r['RSEVALFL'] === 'Y',
};
/** Subjects (ADSL order) in the population with a record of `d` that passes `f`, at least n. */
const has = (d: string, f: (r: Row) => boolean, n = 1) => {
  let count: Map<unknown, number> | null = null; // built on first use, after beforeAll
  return (s: Row) => {
    if (!count) {
      count = new Map();
      for (const r of rows(d))
        if (f(r)) count.set(r['USUBJID'], (count.get(r['USUBJID']) ?? 0) + 1);
    }
    return (count.get(s['USUBJID']) ?? 0) >= n;
  };
};
const num = (v: unknown) => (typeof v === 'number' ? v : null);
const day = (iso: string) => isoToDays(iso)!;
const bor = (u: unknown, cd = 'BOR') =>
  rows('ADRS').find((r) => r['USUBJID'] === u && r['PARAMCD'] === cd)?.['AVALC'] ?? null;
const worst = (u: unknown) => {
  const g = rows('ADAE')
    .filter((r) => r['USUBJID'] === u && r['TRTEMFL'] === 'Y' && typeof r['ATOXGRN'] === 'number')
    .map((r) => r['ATOXGRN'] as number);
  return g.length ? Math.max(...g) : null;
};
const STAGE = ['I', 'II', 'III', 'IV'];

const CHECKS: { name: string; population: string; where: unknown; plain: (s: Row) => boolean }[] = [
  {
    name: 'RAS wild-type and left-sided',
    population: 'ITT',
    where: {
      and: [
        { field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] },
        { field: 'ADSL.PRIMSIDE', op: 'in', value: ['LEFT'] },
      ],
    },
    plain: (s) => s['RASSTAT'] === 'WILD-TYPE' && s['PRIMSIDE'] === 'LEFT',
  },
  {
    name: 'grade >= 3 diarrhoea (one record)',
    population: 'SAF',
    where: {
      exists: 'ADAE',
      where: {
        and: [
          { field: 'ADAE.AEDECOD', op: 'in', value: ['Diarrhoea'] },
          { field: 'ADAE.ATOXGRN', op: 'between', value: { min: 3 } },
        ],
      },
    },
    plain: has('ADAE', (r) => r['AEDECOD'] === 'Diarrhoea' && (num(r['ATOXGRN']) ?? 0) >= 3),
  },
  {
    name: 'a grade >= 3 AE and a diarrhoea (any records)',
    population: 'SAF',
    where: {
      and: [
        { exists: 'ADAE', where: { field: 'ADAE.ATOXGRN', op: 'between', value: { min: 3 } } },
        { exists: 'ADAE', where: { field: 'ADAE.AEDECOD', op: 'in', value: ['Diarrhoea'] } },
      ],
    },
    plain: (s) =>
      has('ADAE', (r) => (num(r['ATOXGRN']) ?? 0) >= 3)(s) &&
      has('ADAE', (r) => r['AEDECOD'] === 'Diarrhoea')(s),
  },
  {
    name: 'responders (BOR CR / PR) without liver metastases',
    population: 'ITT',
    where: {
      and: [
        { field: 'DERIVED.BOR', op: 'in', value: ['CR', 'PR'] },
        { not: { field: 'ADSL.LIVMETFL', op: 'is', value: 'Y' } },
      ],
    },
    plain: (s) => ['CR', 'PR'].includes(bor(s['USUBJID']) as string) && s['LIVMETFL'] !== 'Y',
  },
  {
    name: 'not RAS mutant (missing included), all screened',
    population: 'SCREENED',
    where: { not: { field: 'ADSL.RASSTAT', op: 'in', value: ['MUTANT'] } },
    plain: (s) => s['RASSTAT'] !== 'MUTANT',
  },
  {
    name: 'age 65-75 and ECOG 1',
    population: 'ITT',
    where: {
      and: [
        { field: 'ADSL.AGE', op: 'between', value: { min: 65, max: 75 } },
        { field: 'ADSL.ECOGBL', op: 'in', value: [1] },
      ],
    },
    plain: (s) => (num(s['AGE']) ?? -1) >= 65 && (num(s['AGE']) ?? 99) <= 75 && s['ECOGBL'] === 1,
  },
  {
    name: 'randomized in the first half of 2023 and died',
    population: 'ITT',
    where: {
      and: [
        { field: 'ADSL.RANDDT', op: 'between', value: { min: '2023-01-01', max: '2023-06-30' } },
        { field: 'ADSL.DTHFL', op: 'is', value: 'Y' },
      ],
    },
    plain: (s) => {
      const d = num(s['RANDDT']);
      return d !== null && d >= day('2023-01-01') && d <= day('2023-06-30') && s['DTHFL'] === 'Y';
    },
  },
  {
    name: 'at least two analysed scans with a shrinkage of 30% or more',
    population: 'ITT',
    where: {
      exists: 'ADTR',
      atLeast: 2,
      where: {
        and: [
          { field: 'ADTR.PCHG', op: 'between', value: { max: -30 } },
          { field: 'ADTR.ANL01FL', op: 'is', value: 'Y' },
        ],
      },
    },
    plain: has('ADTR', (r) => (num(r['PCHG']) ?? 0) <= -30 && r['ANL01FL'] === 'Y', 2),
  },
  {
    name: 'worst TEAE grade >= 3, on the experimental arm or an anti-EGFR antibody',
    population: 'SAF',
    where: {
      and: [
        { field: 'DERIVED.AEWORST', op: 'between', value: { min: 3 } },
        {
          or: [
            { field: 'ADSL.TRT01A', op: 'in', value: ['KVR-3318 + Chemotherapy + Biologic'] },
            { field: 'ADSL.BIOLCAT', op: 'in', value: ['ANTI-EGFR'] },
          ],
        },
      ],
    },
    plain: (s) =>
      (worst(s['USUBJID']) ?? 0) >= 3 &&
      (s['TRT01A'] === 'KVR-3318 + Chemotherapy + Biologic' || s['BIOLCAT'] === 'ANTI-EGFR'),
  },
  {
    name: 'a PFS event before day 180, stage III or IV at diagnosis',
    population: 'ITT',
    where: {
      and: [
        {
          exists: 'ADTTE',
          where: {
            and: [
              { field: 'ADTTE.PARAMCD', op: 'in', value: ['PFS'] },
              { field: 'ADTTE.CNSR', op: 'in', value: [0] },
              { field: 'ADTTE.AVAL', op: 'lt', value: 180 },
            ],
          },
        },
        { field: 'ADSL.STAGEDX', op: 'between', value: { min: 'III' } },
      ],
    },
    plain: (s) =>
      has(
        'ADTTE',
        (r) => r['PARAMCD'] === 'PFS' && r['CNSR'] === 0 && (num(r['AVAL']) ?? 999) < 180,
      )(s) && STAGE.indexOf(s['STAGEDX'] as string) >= 2,
  },
];

describe('seed 1, full data: the engine against plain filter code', () => {
  it('the populations: 579 screened, 466 ITT', () => {
    const base = (p: string) => {
      const r = evaluate(P, { v: 1, population: p, where: { and: [] } });
      return r.ok ? r.base : -1;
    };
    expect(['SCREENED', 'ITT', 'SAF', 'RSEVAL'].map(base)).toEqual(
      ['SCREENED', 'ITT', 'SAF', 'RSEVAL'].map((p) => rows('ADSL').filter(pop[p]!).length),
    );
    expect(base('SCREENED')).toBe(579);
    expect(base('ITT')).toBe(466);
  });

  for (const c of CHECKS)
    it(c.name, () => {
      const r = evaluate(P, { v: 1, population: c.population, where: c.where });
      if (!r.ok) throw new Error(JSON.stringify(r.errors));
      const plain = rows('ADSL')
        .filter((s) => pop[c.population]!(s) && c.plain(s))
        .map((s) => s['USUBJID']);
      expect(r.subjects).toEqual(plain);
      expect(r.nodes[0]?.subjects).toBe(r.count);
      for (const n of r.nodes) expect(n.subjects).toBeLessThanOrEqual(r.base);
      expect(r.count).toBeGreaterThan(0);
      expect(r.count).toBeLessThan(r.base);
    });

  it('the two diarrhoea conditions give different counts on real data', () => {
    const n = (i: number) => {
      const c = CHECKS[i]!;
      const r = evaluate(P, { v: 1, population: c.population, where: c.where });
      return r.ok ? r.count : -1;
    };
    expect(n(1)).toBeLessThan(n(2));
  });
});

describe('performance: a 20-leaf tree with 3 exists on seed 1', () => {
  it('has 20 leaves and 3 exists, hits a non-empty set', () => {
    const s = JSON.stringify(BIG_TREE);
    expect(s.match(/"field"/g)).toHaveLength(20);
    expect(s.match(/"exists"/g)).toHaveLength(3);
    const r = evaluate(P, BIG_TREE);
    expect(r.ok && r.count > 0 && r.count < r.base).toBe(true);
  });

  // A loose bound only: the suite runs in parallel. The 5 ms target is measured on its own
  // (median of warm runs); the figures are in src/engine/README.md.
  it('evaluate (validation included) stays far below 50 ms', () => {
    const times: number[] = [];
    for (let i = 0; i < 30; i++) {
      const t0 = performance.now();
      evaluate(P, BIG_TREE);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    expect(times[15]).toBeLessThan(50);
  });
});

describe('docs/request-protocol.md: the example counts are what seed 1 gives', () => {
  const doc = readFileSync(new URL('../../docs/request-protocol.md', import.meta.url), 'utf8');
  const examples = [
    ...doc.matchAll(
      /```json\n(\{\n\s+"v": 1,(?:(?!```)[\s\S])*)```\n+Seed 1: \*\*(\d+)\*\* of (\d+)/g,
    ),
  ];
  it('the document has 4-6 examples', () => {
    expect(examples.length).toBeGreaterThanOrEqual(4);
    expect(examples.length).toBeLessThanOrEqual(6);
  });
  for (const [i, m] of examples.entries())
    it(`example ${i + 1}`, () => {
      const r = evaluate(P, JSON.parse(m[1]!));
      if (!r.ok) throw new Error(JSON.stringify(r.errors));
      expect([r.count, r.base]).toEqual([Number(m[2]), Number(m[3])]);
    });
});
