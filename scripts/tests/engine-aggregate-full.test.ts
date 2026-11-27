import { describe, expect, it } from 'vitest';
import {
  bucketCondition,
  catalogOf,
  evaluate,
  FIELDS,
  POPULATIONS,
  prepare,
  run,
  type AggregateResult,
  type FlowResult,
  type Prepared,
  type Summary,
} from '../../src/engine/index.ts';
import type { Row } from '../../src/pipeline/adam/types.ts';
import { Rng } from '../../src/pipeline/generate/rng.ts';
import { runPipeline } from '../../src/pipeline/index.ts';

/**
 * aggregate and flow on the full output of seeds 1 and 2: the examples of
 * docs/request-protocol.md §2-§3, reconciliation (buckets sum to the group, margins equal the
 * one-dimensional request, records sum to the filtered records), the bucketCondition equality on
 * seeded random requests, ten requests counted again by plain loops, and a loose time bound.
 */
const DATA = new Map<number, { P: Prepared; D: Record<string, Row[]> }>();
const data = (seed: number) => {
  let d = DATA.get(seed);
  if (!d) {
    const { adam } = runPipeline(seed);
    d = { P: prepare(adam), D: adam.datasets };
    DATA.set(seed, d);
  }
  return d;
};

const X = 'KVR-3318 + Chemotherapy + Biologic';
const C = 'Chemotherapy + Biologic';
const ALL = { and: [] };
const G = (population: string, where: unknown = ALL) => ({ v: 1, population, where });
const TEAE = { field: 'ADAE.TRTEMFL', op: 'is', value: 'Y' };
const GRADE3 = { field: 'ADAE.ATOXGRN', op: 'between', value: { min: 3 } };
type Req = Record<string, unknown>;
const agg = (group: unknown, by: unknown[], more: Req = {}): Req => ({
  v: 1,
  type: 'aggregate',
  group,
  source: 'ADSL',
  by,
  metric: { count: 'subjects' },
  ...more,
});
const A = (P: Prepared, req: unknown): AggregateResult => {
  const r = run(P, req);
  if (!r.ok || r.type !== 'aggregate') throw new Error(JSON.stringify(r));
  return r;
};
const F = (P: Prepared, req: unknown): FlowResult => {
  const r = run(P, req);
  if (!r.ok || r.type !== 'flow') throw new Error(JSON.stringify(r));
  return r;
};
const kv = (r: AggregateResult) => r.cells.map((c) => [...c.key, c.value]);

/** The examples of docs/request-protocol.md §2.8 and §3.4, with the seed 1 numbers given there. */
const DOC_EXAMPLES = {
  stage: agg(G('ITT'), [{ field: 'ADSL.STAGEDX' }]),
  armByBor: agg(G('ITT'), [{ field: 'ADSL.TRT01P', missing: false }, { field: 'DERIVED.BOR' }]),
  age: agg(G('ITT'), [{ field: 'ADSL.AGE', bins: { width: 10 } }]),
  randMonth: agg(G('ITT'), [{ field: 'ADSL.RANDDT', interval: 'month' }]),
  aeTable: agg(
    G('SAF'),
    [
      { field: 'ADAE.AEDECOD', empty: false, missing: false },
      { field: 'ADSL.TRT01A', missing: false },
    ],
    { source: 'ADAE', where: TEAE },
  ),
  grade3: agg(G('SAF'), [{ field: 'ADSL.TRT01A', missing: false }], {
    source: 'ADAE',
    where: { and: [TEAE, GRADE3] },
    metric: { count: 'records' },
  }),
  ageSummary: agg(G('ITT'), [{ field: 'ADSL.TRT01P', missing: false }], {
    metric: { summary: 'ADSL.AGE' },
  }),
  flow: {
    v: 1,
    type: 'flow',
    group: G('ITT'),
    steps: ['ADSL.TRT01P', 'ADSL.SUBL2C', 'ADSL.SUBL3C'],
  },
};

describe('the examples of docs/request-protocol.md (seed 1)', () => {
  const P = () => data(1).P;
  it('1. one dimension: stage at diagnosis', () => {
    expect(kv(A(P(), DOC_EXAMPLES.stage))).toEqual([
      ['I', 13],
      ['II', 54],
      ['III', 98],
      ['IV', 301],
      [null, 0],
    ]);
  });
  it('2. two dimensions: arm x best overall response, and a cell back to a condition', () => {
    const r = A(P(), DOC_EXAMPLES.armByBor);
    expect(kv(r)).toEqual([
      [X, 'CR', 12],
      [X, 'PR', 136],
      [X, 'SD', 63],
      [X, 'PD', 12],
      [X, 'NE', 10],
      [X, null, 0],
      [C, 'CR', 4],
      [C, 'PR', 128],
      [C, 'SD', 78],
      [C, 'PD', 17],
      [C, 'NE', 6],
      [C, null, 0],
    ]);
    expect(r.dims[0]!.buckets.map((b) => [b.key, b.subjects])).toEqual([
      [X, 233],
      [C, 233],
    ]);
    const b = bucketCondition(DOC_EXAMPLES.armByBor, [X, 'PR']);
    expect(b.ok && b.condition).toEqual({
      and: [
        { field: 'ADSL.TRT01P', op: 'in', value: [X] },
        { field: 'DERIVED.BOR', op: 'in', value: ['PR'] },
      ],
    });
    expect(b.ok && evaluate(P(), b.group)).toMatchObject({ count: 136 });
  });
  it('3. age histogram', () => {
    const r = A(P(), DOC_EXAMPLES.age);
    expect(r.dims[0]!.buckets.map((b) => [b.key, b.min, b.max, b.value])).toEqual([
      [3, 30, 40, 6],
      [4, 40, 50, 35],
      [5, 50, 60, 144],
      [6, 60, 70, 181],
      [7, 70, 80, 77],
      [8, 80, 90, 23],
      [null, undefined, undefined, 0],
    ]);
  });
  it('4. randomization by month', () => {
    const r = A(P(), DOC_EXAMPLES.randMonth);
    const b = r.dims[0]!.buckets;
    expect(b).toHaveLength(19);
    expect(b.slice(0, 3).map((x) => [x.key, x.to, x.value])).toEqual([
      ['2022-09-01', '2022-09-30', 4],
      ['2022-10-01', '2022-10-31', 17],
      ['2022-11-01', '2022-11-30', 13],
    ]);
    expect(b.slice(-3).map((x) => [x.key, x.to, x.value])).toEqual([
      ['2024-01-01', '2024-01-31', 44],
      ['2024-02-01', '2024-02-29', 25],
      [null, undefined, 0],
    ]);
  });
  it('5. AE table: subjects with the term over the subjects of the arm', () => {
    const r = A(P(), DOC_EXAMPLES.aeTable);
    expect(r.cells.slice(0, 4).map((c) => [...c.key, c.subjects])).toEqual([
      ['Diarrhoea', X, 123],
      ['Diarrhoea', C, 84],
      ['Nausea', X, 108],
      ['Nausea', C, 107],
    ]);
    expect(r.dims[1]!.buckets.map((b) => [b.key, b.subjects, b.total])).toEqual([
      [X, 227, 227],
      [C, 232, 232],
    ]);
    expect(r.dims[0]!.buckets[0]).toMatchObject({ key: 'Diarrhoea', subjects: 207 });
    expect(r.dims[0]!.buckets).toHaveLength(38);
    const b = bucketCondition(DOC_EXAMPLES.aeTable, ['Diarrhoea', C]);
    expect(b.ok && evaluate(P(), b.group)).toMatchObject({ count: 84 });
  });
  it('6. grade >= 3 TEAE records by arm: subjects with a record and the arm denominators', () => {
    const r = A(P(), DOC_EXAMPLES.grade3);
    expect(r.dims[0]!.buckets.map((b) => [b.key, b.subjects, b.value, b.total])).toEqual([
      [X, 183, 345, 227],
      [C, 165, 276, 232],
    ]);
    expect(r.total).toEqual({ subjects: 348, value: 621 });
  });
  it('7. summary: age by arm', () => {
    const r = A(P(), DOC_EXAMPLES.ageSummary);
    const s = r.cells.map((c) => c.value as Summary);
    expect(s.map((x) => [x.n, x.median, x.q1, x.q3, x.min, x.max])).toEqual([
      [233, 61, 55, 68, 37, 85],
      [233, 63, 56, 69, 36, 86],
    ]);
    expect(s[0]!.mean).toBeCloseTo(61.97, 2);
    expect(s[0]!.sd).toBeCloseTo(9.58, 2);
  });
  it('8. flow: arm -> line 2 -> line 3, both missing options', () => {
    const r = F(P(), DOC_EXAMPLES.flow);
    expect(r.steps.map((s) => s.subjects)).toEqual([466, 466, 466]);
    expect(r.nodes.filter((n) => n.step === 1).map((n) => [n.key, n.subjects])).toEqual([
      ['DOUBLET CHEMOTHERAPY ± ANTI-VEGF', 147],
      ['ANTI-EGFR-CONTAINING', 4],
      ['ORAL LATER-LINE AGENT', 9],
      ['CLINICAL TRIAL', 23],
      ['NONE', 85],
      [null, 198],
    ]);
    expect(r.links.find((l) => l.step === 1 && l.from === null)).toEqual({
      step: 1,
      from: null,
      to: null,
      subjects: 198,
    });
    const d = F(P(), { ...DOC_EXAMPLES.flow, missing: 'drop' });
    expect(d.steps.map((s) => s.subjects)).toEqual([466, 268, 262]);
  });
});

const CAT = catalogOf(FIELDS);
const SUBJECT_LEVEL = [...CAT.fields.values()].filter((f) => f.table === null);
const CATEGORICAL = SUBJECT_LEVEL.filter(
  (f) =>
    f.kind === 'flag' || ((f.kind === 'category' || f.kind === 'ordinal') && f.values !== null),
);
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

for (const seed of [1, 2])
  describe(`reconciliation on seed ${seed}`, () => {
    it('every subject-level dimension: the buckets (missing included) sum to the group', () => {
      const { P } = data(seed);
      const dims: unknown[] = [
        ...CATEGORICAL.map((f) => ({ field: f.id })),
        { field: 'ADSL.SITEID' },
        { field: 'ADSL.AGE', bins: { width: 5 } },
        { field: 'ADSL.BSLD', bins: { breaks: [20, 50, 100, 150] } },
        { field: 'ADSL.RANDDT', interval: 'month' },
        { field: 'ADSL.DIAGDT', interval: 'year' },
      ];
      let checked = 0;
      for (const p of POPULATIONS)
        for (const d of dims) {
          const r = A(P, agg(G(p), [d]));
          const b = r.dims[0]!.buckets;
          expect(sum(b.map((x) => x.subjects))).toBe(r.group.count);
          expect(sum(b.map((x) => x.total!))).toBe(r.group.count);
          expect(sum(r.cells.map((c) => c.value as number))).toBe(r.group.count);
          checked++;
        }
      expect(checked).toBe(POPULATIONS.length * dims.length);
      expect(dims.length).toBe(51); // 46 closed categories, ordinals and flags, and 5 more
    });

    it('two dimensions: each margin equals the one-dimensional request; ADSL rows and columns sum to it', () => {
      const { P } = data(seed);
      const PAIRS: [string, unknown, unknown, Req][] = [
        ['ITT', { field: 'ADSL.TRT01P' }, { field: 'DERIVED.BOR' }, {}],
        ['SCREENED', { field: 'ADSL.AGE', bins: { width: 10 } }, { field: 'ADSL.SEX' }, {}],
        ['RSEVAL', { field: 'ADSL.RANDDT', interval: 'quarter' }, { field: 'ADSL.STAGEDX' }, {}],
        [
          'SAF',
          { field: 'ADAE.AEDECOD' },
          { field: 'ADSL.TRT01A' },
          { source: 'ADAE', where: TEAE },
        ],
        [
          'SAF',
          { field: 'ADAE.ATOXGRN' },
          { field: 'ADAE.AESER' },
          { source: 'ADAE', metric: { count: 'records' } },
        ],
        [
          'ITT',
          { field: 'ADRS.AVALC' },
          { field: 'ADSL.TRT01P' },
          { source: 'ADRS', where: { field: 'ADRS.PARAMCD', op: 'in', value: ['OVR'] } },
        ],
        [
          'ITT',
          { field: 'ADSL.TRT01P' },
          { field: 'ADSL.SEX' },
          { metric: { summary: 'ADSL.BSLD' } },
        ],
      ];
      for (const [p, a, b, more] of PAIRS) {
        const two = A(P, agg(G(p), [a, b], more));
        const one = [A(P, agg(G(p), [a], more)), A(P, agg(G(p), [b], more))];
        for (let i = 0; i < 2; i++) {
          expect(two.dims[i]!.buckets).toEqual(one[i]!.dims[0]!.buckets);
          expect(one[i]!.cells.map((c) => c.value)).toEqual(
            two.dims[i]!.buckets.map((x) => x.value),
          );
        }
        const additive =
          two.metric &&
          'count' in two.metric &&
          (more['source'] === undefined || two.metric.count === 'records');
        if (additive)
          for (let i = 0; i < 2; i++)
            for (const x of two.dims[i]!.buckets)
              expect(
                sum(two.cells.filter((c) => c.key[i] === x.key).map((c) => c.value as number)),
              ).toBe(x.value);
      }
    });

    it('records: the cells of a records count sum to the records that pass where (plain filter)', () => {
      const { P, D } = data(seed);
      const saf = new Set(D['ADSL']!.filter((s) => s['SAFFL'] === 'Y').map((s) => s['USUBJID']));
      const plain = D['ADAE']!.filter(
        (r) =>
          saf.has(r['USUBJID']) &&
          typeof r['ATOXGRN'] === 'number' &&
          (r['ATOXGRN'] as number) >= 3,
      ).length;
      const r = A(
        P,
        agg(G('SAF'), [{ field: 'ADAE.AEBODSYS' }, { field: 'ADSL.TRT01A' }], {
          source: 'ADAE',
          where: GRADE3,
          metric: { count: 'records' },
        }),
      );
      expect(sum(r.cells.map((c) => c.value as number))).toBe(plain);
      expect(r.total.value).toBe(plain);
    });
  });

/** A seeded random aggregate request: valid by construction, any kind, both sources. */
function randomRequest(rng: Rng): Req {
  const pick = <T>(xs: readonly T[]): T => xs[rng.int(0, xs.length - 1)]!;
  const datasets = [...CAT.recordDatasets];
  const source = rng.chance(0.5) ? 'ADSL' : pick(datasets);
  const table = source === 'ADSL' ? null : source;
  const usable = [...CAT.fields.values()].filter(
    (f) =>
      (f.table === null || f.table === table) && f.id !== 'ADSL.USUBJID' && f.id !== 'ADSL.SUBJID',
  );
  // Record-level fields of the source half the time (there are fewer of them), and numbers and
  // dates often enough to exercise both binnings.
  const own = usable.filter((f) => f.table !== null);
  const numeric = usable.filter((f) => f.kind === 'number' || f.kind === 'date');
  const dim = () => {
    const f =
      own.length && rng.chance(0.5) ? pick(own) : rng.chance(0.3) ? pick(numeric) : pick(usable);
    const d: Req = { field: f.id };
    if (f.kind === 'number')
      d['bins'] = rng.chance(0.6)
        ? {
            width: pick([0.5, 1, 2.5, 5, 7, 10, 25, 50, 100, 250]),
            origin: pick([0, 0, -3, 1.5, 10]),
          }
        : {
            breaks: [
              ...new Set(Array.from({ length: rng.int(2, 5) }, () => rng.int(-50, 400))),
            ].sort((a, b) => a - b),
          };
    if (f.kind === 'date') d['interval'] = pick(['week', 'month', 'quarter', 'year']);
    if (rng.chance(0.2)) d['empty'] = false;
    if (rng.chance(0.2)) d['missing'] = false;
    return d;
  };
  const groups: unknown[] = [
    ALL,
    { field: 'ADSL.SEX', op: 'in', value: ['F'] },
    { field: 'ADSL.AGE', op: 'between', value: { min: 65 } },
    { not: { field: 'ADSL.RASSTAT', op: 'in', value: ['MUTANT'] } },
    { exists: 'ADAE', where: GRADE3 },
    { field: 'DERIVED.BOR', op: 'in', value: ['CR', 'PR'] },
    { or: [] },
  ];
  const wheres: Record<string, unknown[]> = {
    ADAE: [TEAE, GRADE3, { field: 'ADAE.AESER', op: 'is', value: 'Y' }],
    ADRS: [{ field: 'ADRS.PARAMCD', op: 'in', value: ['OVR'] }],
    ADTR: [{ field: 'ADTR.ANL01FL', op: 'is', value: 'Y' }],
    ADTTE: [{ field: 'ADTTE.PARAMCD', op: 'in', value: ['PFS', 'OS'] }],
  };
  const numbers = usable.filter((f) => f.kind === 'number' && f.table === table);
  const req = agg(G(pick(POPULATIONS), pick(groups)), Array.from({ length: rng.int(0, 2) }, dim), {
    source,
  });
  if (table && rng.chance(0.6)) req['where'] = pick(wheres[table]!);
  const m = rng.next();
  if (m < 0.2 && numbers.length) req['metric'] = { summary: pick(numbers).id };
  else if (m < 0.5 && table) req['metric'] = { count: 'records' };
  return req;
}

describe('bucketCondition: group AND condition evaluates to the cell, on random requests', () => {
  for (const [seed, n] of [
    [1, 300],
    [2, 100],
  ] as const)
    it(`seed ${seed}: ${n} seeded random requests, every cell`, () => {
      const { P } = data(seed);
      const rng = new Rng(9000 + seed);
      let cells = 0;
      let requests = 0;
      while (requests < n) {
        const req = randomRequest(rng);
        const r = run(P, req);
        if (!r.ok) {
          // Only data-dependent limits may fail: the generator builds valid requests.
          expect(r.errors.map((e) => e.code)).toEqual(['TOO_MANY_BUCKETS']);
          continue;
        }
        requests++;
        if (r.type !== 'aggregate') continue;
        for (const c of r.cells) {
          const b = bucketCondition(req, c.key);
          expect(b.ok, JSON.stringify([req, c.key])).toBe(true);
          if (!b.ok) continue;
          const e = evaluate(P, b.group);
          expect(e.ok && e.count, JSON.stringify([req, c.key])).toBe(c.subjects);
          cells++;
        }
      }
      expect(cells).toBeGreaterThan(n * 3);
    });
});

describe('ten requests counted again by plain loops (seed 1)', () => {
  const rows = (d: string) => data(1).D[d]!;
  const adsl = () => rows('ADSL');
  const inPop = (fl: string) => adsl().filter((s) => s[fl] === 'Y');
  const tally = <T>(xs: T[]) => {
    const m = new Map<T, number>();
    for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
    return m;
  };
  const P = () => data(1).P;

  it('1. STAGEDX in ITT', () => {
    const t = tally(inPop('ITTFL').map((s) => s['STAGEDX'] ?? null));
    expect(kv(A(P(), DOC_EXAMPLES.stage))).toEqual(
      ['I', 'II', 'III', 'IV', null].map((k) => [k, t.get(k) ?? 0]),
    );
  });
  it('2. TRT01P x BOR in ITT', () => {
    const bor = new Map(
      rows('ADRS')
        .filter((r) => r['PARAMCD'] === 'BOR')
        .map((r) => [r['USUBJID'], r['AVALC']]),
    );
    const t = tally(inPop('ITTFL').map((s) => `${s['TRT01P']}|${bor.get(s['USUBJID']) ?? null}`));
    for (const c of A(P(), DOC_EXAMPLES.armByBor).cells)
      expect(c.value).toBe(t.get(`${c.key[0]}|${c.key[1]}`) ?? 0);
  });
  it('3. AGE by tens in ITT', () => {
    const t = tally(inPop('ITTFL').map((s) => Math.floor((s['AGE'] as number) / 10)));
    for (const c of A(P(), DOC_EXAMPLES.age).cells)
      expect(c.value).toBe(t.get(c.key[0] as number) ?? 0);
  });
  it('4. RANDDT by month in ITT, with an independent calendar (Date in UTC)', () => {
    const month = (d: number) => new Date(d * 86400000).toISOString().slice(0, 7) + '-01';
    const t = tally(inPop('ITTFL').map((s) => month(s['RANDDT'] as number)));
    for (const c of A(P(), DOC_EXAMPLES.randMonth).cells)
      expect(c.value).toBe(t.get(c.key[0] as string) ?? 0);
  });
  it('5. AE table: subjects with a TEAE of the term by arm, and the arm sizes in SAF', () => {
    const saf = new Map(inPop('SAFFL').map((s) => [s['USUBJID'], s['TRT01A']]));
    const seen = new Map<string, Set<unknown>>();
    for (const r of rows('ADAE')) {
      if (r['TRTEMFL'] !== 'Y' || !saf.has(r['USUBJID'])) continue;
      const k = `${r['AEDECOD']}|${saf.get(r['USUBJID'])}`;
      if (!seen.has(k)) seen.set(k, new Set());
      seen.get(k)!.add(r['USUBJID']);
    }
    const r = A(P(), DOC_EXAMPLES.aeTable);
    for (const c of r.cells)
      expect(c.subjects).toBe(seen.get(`${c.key[0]}|${c.key[1]}`)?.size ?? 0);
    const arms = tally([...saf.values()]);
    expect(r.dims[1]!.buckets.map((b) => b.total)).toEqual([arms.get(X), arms.get(C)]);
  });
  it('6. grade >= 3 TEAE: records and subjects by arm', () => {
    const saf = new Map(inPop('SAFFL').map((s) => [s['USUBJID'], s['TRT01A']]));
    const hits = rows('ADAE').filter(
      (r) => r['TRTEMFL'] === 'Y' && saf.has(r['USUBJID']) && (r['ATOXGRN'] as number) >= 3,
    );
    const r = A(P(), DOC_EXAMPLES.grade3);
    for (const arm of [X, C]) {
      const mine = hits.filter((h) => saf.get(h['USUBJID']) === arm);
      const b = r.dims[0]!.buckets.find((x) => x.key === arm)!;
      expect([b.value, b.subjects]).toEqual([
        mine.length,
        new Set(mine.map((h) => h['USUBJID'])).size,
      ]);
    }
  });
  it('7. median and quartiles of AGE by arm (type 2 by hand)', () => {
    const q = (xs: number[], p: number) => {
      const s = [...xs].sort((a, b) => a - b);
      const np = s.length * p;
      const j = Math.floor(np);
      return np === j ? (s[j - 1]! + s[j]!) / 2 : s[j]!;
    };
    const r = A(P(), DOC_EXAMPLES.ageSummary);
    for (const c of r.cells) {
      const ages = inPop('ITTFL')
        .filter((s) => s['TRT01P'] === c.key[0])
        .map((s) => s['AGE'] as number);
      const v = c.value as Summary;
      expect([v.q1, v.median, v.q3]).toEqual([q(ages, 0.25), q(ages, 0.5), q(ages, 0.75)]);
      expect(v.mean).toBeCloseTo(sum(ages) / ages.length, 10);
    }
  });
  it('8. DTHFL in SCREENED: Y, and everyone else in N', () => {
    const y = adsl().filter((s) => s['DTHFL'] === 'Y').length;
    expect(kv(A(P(), agg(G('SCREENED'), [{ field: 'ADSL.DTHFL' }])))).toEqual([
      ['Y', y],
      ['N', adsl().length - y],
    ]);
  });
  it('9. ADTR PCHG mean of analysed scans by visit', () => {
    const r = A(
      P(),
      agg(G('SCREENED'), [{ field: 'ADTR.AVISIT', missing: false, empty: false }], {
        source: 'ADTR',
        where: { field: 'ADTR.ANL01FL', op: 'is', value: 'Y' },
        metric: { summary: 'ADTR.PCHG' },
      }),
    );
    for (const c of r.cells) {
      const xs = rows('ADTR')
        .filter(
          (t) => t['ANL01FL'] === 'Y' && t['AVISIT'] === c.key[0] && typeof t['PCHG'] === 'number',
        )
        .map((t) => t['PCHG'] as number);
      const v = c.value as Summary;
      expect(v.n).toBe(xs.length);
      if (xs.length) expect(v.mean).toBeCloseTo(sum(xs) / xs.length, 10);
    }
  });
  it('10. flow: arm -> line 2 links', () => {
    const t = tally(inPop('ITTFL').map((s) => `${s['TRT01P']}|${s['SUBL2C'] ?? null}`));
    const f = F(P(), DOC_EXAMPLES.flow);
    for (const l of f.links.filter((x) => x.step === 0))
      expect(l.subjects).toBe(t.get(`${l.from}|${l.to}`));
    expect(sum(f.links.filter((x) => x.step === 0).map((l) => l.subjects))).toBe(466);
  });
});

describe('performance on seed 1 (loose bound; measured numbers are in the README)', () => {
  it('the AE table and a two-dimensional ADSL request each run well under 50 ms', () => {
    const { P } = data(1);
    for (const req of [DOC_EXAMPLES.aeTable, DOC_EXAMPLES.armByBor]) {
      for (let i = 0; i < 5; i++) run(P, req);
      const times: number[] = [];
      for (let i = 0; i < 31; i++) {
        const t0 = performance.now();
        run(P, req);
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      expect(times[15]).toBeLessThan(50);
    }
  });
});
