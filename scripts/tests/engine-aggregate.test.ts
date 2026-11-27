import { describe, expect, it } from 'vitest';
import {
  bucketCondition,
  canonicalizeRequest,
  evaluate,
  LIMITS,
  prepare,
  REQUEST_LIMITS,
  run,
  validateRequest,
  type AggregateResult,
  type Population,
  type RequestError,
  type Summary,
} from '../../src/engine/index.ts';
import { C, aggFixture, X } from '../lib/engine-agg-fixture.ts';
import { id } from '../lib/engine-fixture.ts';

/**
 * aggregate on the hand-written fixture (engine-fixture.ts + engine-agg-fixture.ts, 10 subjects).
 * Every bucket count and summary value below is worked out by hand from those tables. Test names
 * are the cells of the coverage table: kind x binning x unit x source x (normal / empty /
 * missing / boundary). Every successful result is also checked cell by cell against
 * bucketCondition + evaluate.
 */
const P = prepare(aggFixture());
const ALL = { and: [] };
const G = (where: unknown = ALL, population: Population = 'SCREENED') => ({
  v: 1,
  population,
  where,
});
const L = (field: string, op: string, value?: unknown) =>
  value === undefined ? { field, op } : { field, op, value };
const SUBJ = (...ns: number[]) => L('ADSL.USUBJID', 'in', ns.map(id));
const NONE = { or: [] };

type Req = Record<string, unknown>;
const agg = (by: unknown[], more: Req = {}): Req => ({
  v: 1,
  type: 'aggregate',
  group: G(),
  source: 'ADSL',
  by,
  metric: { count: 'subjects' },
  ...more,
});

/** Run, and check every cell against bucketCondition: the property the drill-down relies on. */
function ok(req: Req): AggregateResult {
  const r = run(P, req);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  if (r.type !== 'aggregate') throw new Error('not an aggregate');
  for (const c of r.cells) {
    const b = bucketCondition(req, c.key);
    if (!b.ok) throw new Error(`${JSON.stringify(c.key)}: ${JSON.stringify(b.errors)}`);
    const e = evaluate(P, b.group);
    if (!e.ok || e.count !== c.subjects)
      throw new Error(`cell ${JSON.stringify(c.key)}: ${c.subjects} vs ${e.ok && e.count}`);
  }
  return r;
}
/** [key, value] of every cell of a one-dimensional result. */
const cells = (r: AggregateResult) => r.cells.map((c) => [c.key[0], c.value]);
const keys = (r: AggregateResult, i = 0) => r.dims[i]!.buckets.map((b) => b.key);
const codes = (errors: RequestError[]) => errors.map(({ code, path }) => ({ code, path }));
const errs = (req: unknown) => {
  const r = run(P, req);
  return r.ok ? [] : codes(r.errors);
};

const STAGES = ['I', 'II', 'III', 'IV'];

describe('category / ordinal x subjects x ADSL', () => {
  it('ordinal x normal: registry order, missing bucket last', () => {
    expect(cells(ok(agg([{ field: 'ADSL.STAGEDX' }])))).toEqual([
      ['I', 1],
      ['II', 1],
      ['III', 2],
      ['IV', 3],
      [null, 3],
    ]);
  });
  it('ordinal x population ITT: the screen failures drop out', () => {
    const r = ok(agg([{ field: 'ADSL.STAGEDX' }], { group: G(ALL, 'ITT') }));
    expect(cells(r)).toEqual([
      ['I', 1],
      ['II', 1],
      ['III', 2],
      ['IV', 3],
      [null, 1],
    ]);
    expect(r.group).toEqual({ population: 'ITT', base: 8, count: 8 });
    expect(r.total).toEqual({ subjects: 8, value: 8 });
  });
  it('ordinal x zero buckets: listed values nobody has are 0 buckets; empty: false drops them', () => {
    const g = G(L('ADSL.SEX', 'in', ['M'])); // T02 T03 T06 T08 T09
    expect(cells(ok(agg([{ field: 'ADSL.STAGEDX' }], { group: g })))).toEqual([
      ['I', 0],
      ['II', 1],
      ['III', 1],
      ['IV', 1],
      [null, 2],
    ]);
    expect(cells(ok(agg([{ field: 'ADSL.STAGEDX', empty: false }], { group: g })))).toEqual([
      ['II', 1],
      ['III', 1],
      ['IV', 1],
      [null, 2],
    ]);
  });
  it('ordinal x missing: false drops the missing bucket (its subjects stay in the total)', () => {
    const r = ok(agg([{ field: 'ADSL.STAGEDX', missing: false }]));
    expect(keys(r)).toEqual(STAGES);
    expect(r.total.value).toBe(10);
  });
  it('ordinal x no missing: the missing bucket is still returned, as 0', () => {
    expect(cells(ok(agg([{ field: 'ADSL.SEX' }])))).toEqual([
      ['F', 5],
      ['M', 5],
      [null, 0],
    ]);
  });
  it('ordinal (numbers) x normal: ECOGBL 0-4, values keep their JSON type', () => {
    expect(cells(ok(agg([{ field: 'ADSL.ECOGBL' }])))).toEqual([
      [0, 4],
      [1, 4],
      [2, 0],
      [3, 0],
      [4, 0],
      [null, 2],
    ]);
  });
  it('category x empty group: every listed value as 0, and the missing bucket', () => {
    const r = ok(agg([{ field: 'ADSL.RASSTAT' }], { group: G(NONE) }));
    expect(cells(r)).toEqual([
      ['WILD-TYPE', 0],
      ['MUTANT', 0],
      [null, 0],
    ]);
    expect(r.group).toEqual({ population: 'SCREENED', base: 10, count: 0 });
  });
  it('category x all missing: only the missing bucket has subjects', () => {
    expect(cells(ok(agg([{ field: 'ADSL.RASSTAT' }], { group: G(SUBJ(4, 8)) })))).toEqual([
      ['WILD-TYPE', 0],
      ['MUTANT', 0],
      [null, 2],
    ]);
    expect(
      cells(ok(agg([{ field: 'ADSL.RASSTAT', empty: false }], { group: G(SUBJ(4, 8)) }))),
    ).toEqual([[null, 2]]);
  });
  it('category x one bucket: a group of one value', () => {
    expect(
      cells(
        ok(agg([{ field: 'ADSL.RASSTAT', empty: false, missing: false }], { group: G(SUBJ(2)) })),
      ),
    ).toEqual([['MUTANT', 1]]);
  });
  it('category (open) x normal: only values that occur, by code point, then missing', () => {
    expect(cells(ok(agg([{ field: 'ADSL.SITEID' }])))).toEqual([
      ['101', 5],
      ['102', 5],
      [null, 0],
    ]);
    expect(cells(ok(agg([{ field: 'ADSL.SITEID' }], { group: G(SUBJ(6, 7)) })))).toEqual([
      ['102', 2],
      [null, 0],
    ]);
  });
  it('category (open) x code point order: U+FFFF sorts before an astral character', () => {
    const p = prepare({
      datasets: {
        ADSL: ['b', '\u{1F600}', 'a', '￿', 'B', null].map((s, i) => ({
          USUBJID: `S${i}`,
          SITEID: s,
        })),
      },
    });
    const r = run(p, agg([{ field: 'ADSL.SITEID' }]));
    expect(r.ok && r.type === 'aggregate' && r.cells.map((c) => c.key[0])).toEqual([
      'B',
      'a',
      'b',
      '￿',
      '\u{1F600}',
      null,
    ]);
  });
  it('category x a value outside the list: its own bucket after the listed ones; no condition', () => {
    const data = aggFixture();
    data.datasets['ADSL']![0]!['RASSTAT'] = 'UNKNOWN';
    const p = prepare(data);
    const r = run(p, agg([{ field: 'ADSL.RASSTAT' }]));
    expect(r.ok && r.type === 'aggregate' && r.cells.map((c) => [c.key[0], c.value])).toEqual([
      ['WILD-TYPE', 4],
      ['MUTANT', 3],
      ['UNKNOWN', 1],
      [null, 2],
    ]);
    const b = bucketCondition(agg([{ field: 'ADSL.RASSTAT' }]), ['UNKNOWN']);
    expect(b.ok ? [] : codes(b.errors)).toEqual([{ code: 'BUCKET_KEY', path: 'key[0]' }]);
  });
  it('derived ordinal x normal: DERIVED.BOR, missing without a record', () => {
    expect(cells(ok(agg([{ field: 'DERIVED.BOR' }])))).toEqual([
      ['CR', 1],
      ['PR', 2],
      ['SD', 2],
      ['PD', 1],
      ['NE', 1],
      [null, 3],
    ]);
  });
});

describe('flag x subjects x ADSL', () => {
  it('flag (no = N) x normal: Y, N, then missing (screen failures)', () => {
    expect(cells(ok(agg([{ field: 'ADSL.LIVMETFL' }])))).toEqual([
      ['Y', 4],
      ['N', 4],
      [null, 2],
    ]);
  });
  it('flag (no = null) x normal: null is N, so there is no missing bucket', () => {
    const r = ok(agg([{ field: 'ADSL.DTHFL' }]));
    expect(cells(r)).toEqual([
      ['Y', 3],
      ['N', 7],
    ]);
    const b = bucketCondition(agg([{ field: 'ADSL.DTHFL' }]), [null]);
    expect(b.ok ? [] : codes(b.errors)).toEqual([{ code: 'BUCKET_KEY', path: 'key[0]' }]);
  });
  it('flag (no = null) x empty group: Y 0, N 0', () => {
    expect(cells(ok(agg([{ field: 'ADSL.DTHFL' }], { group: G(NONE) })))).toEqual([
      ['Y', 0],
      ['N', 0],
    ]);
  });
  it('flag (no = null) x a literal "N": in the N bucket, and `is "N"` selects it (§1.3)', () => {
    // The data never writes "N" in a Y / null flag; if it did, the bucket and its condition agree.
    const data = aggFixture();
    data.datasets['ADSL'] = data.datasets['ADSL']!.map((r) =>
      r['USUBJID'] === id(1) ? { ...r, DTHFL: 'N' } : r,
    );
    const Q = prepare(data);
    const req = agg([{ field: 'ADSL.DTHFL' }]);
    const r = run(Q, req);
    if (!r.ok || r.type !== 'aggregate') throw new Error('not an aggregate');
    expect(r.cells.map((c) => [c.key[0], c.subjects])).toEqual([
      ['Y', 3],
      ['N', 7],
    ]);
    const b = bucketCondition(req, ['N']);
    if (!b.ok) throw new Error('no condition');
    const e = evaluate(Q, b.group);
    expect(e.ok && e.count).toBe(7);
    expect(e.ok && e.subjects).toContain(id(1));
  });
  it('derived flag (no = N) x normal: DERIVED.PFSEVFL', () => {
    // PFS CNSR 0 (event): T02 T03 T04 T09 T10; 1: T01 T05 T06; no record: T07 T08.
    expect(cells(ok(agg([{ field: 'DERIVED.PFSEVFL' }])))).toEqual([
      ['Y', 5],
      ['N', 3],
      [null, 2],
    ]);
  });
});

describe('number x width x subjects x ADSL', () => {
  const AGE = (bins: unknown, more: Req = {}) => agg([{ field: 'ADSL.AGE', bins, ...more }]);
  it('number x width x normal: every bin from the lowest to the highest used, 0 bins included', () => {
    const r = ok(AGE({ width: 10 }));
    expect(cells(r)).toEqual([
      [1, 1],
      [2, 0],
      [3, 0],
      [4, 2],
      [5, 2],
      [6, 3],
      [7, 1],
      [8, 1],
      [null, 0],
    ]);
    expect(r.dims[0]!.buckets[0]).toEqual({
      key: 1,
      subjects: 1,
      value: 1,
      min: 10,
      max: 20,
      minIncluded: true,
      maxIncluded: false,
      total: 1,
    });
  });
  it('number x width x boundary: a value on an edge is in the bin above ([a, b))', () => {
    // 40 -> [40, 50); 70 -> [70, 80); 80 -> [80, 90).
    const r = ok(AGE({ width: 10 }, {}));
    const of = (k: number) => r.cells.find((c) => c.key[0] === k)!.value;
    expect([of(4), of(7), of(8)]).toEqual([2, 1, 1]);
    expect(
      cells(ok(agg([{ field: 'ADSL.AGE', bins: { width: 10 } }], { group: G(SUBJ(3)) }))),
    ).toEqual([
      [7, 1],
      [null, 0],
    ]);
  });
  it('number x width x width does not divide the range (7)', () => {
    expect(cells(ok(AGE({ width: 7 })))).toEqual([
      [2, 1],
      [3, 0],
      [4, 0],
      [5, 1],
      [6, 1],
      [7, 2],
      [8, 0],
      [9, 3],
      [10, 1],
      [11, 1],
      [null, 0],
    ]);
  });
  it('number x width x origin 5: bins [5 + 10k, 15 + 10k)', () => {
    const r = ok(AGE({ width: 10, origin: 5 }));
    expect(cells(r)).toEqual([
      [1, 1],
      [2, 0],
      [3, 1],
      [4, 2],
      [5, 2],
      [6, 3],
      [7, 1],
      [null, 0],
    ]);
    expect(r.dims[0]!.buckets.slice(0, 1).map((b) => [b.min, b.max])).toEqual([[15, 25]]);
  });
  it('number x width x negative and decimal values: bins below 0 have negative keys', () => {
    const r = ok(agg([{ field: 'ADSL.TRTDURD', bins: { width: 1 } }]));
    expect(cells(r)).toEqual([
      [-3, 1],
      [-2, 0],
      [-1, 1],
      [0, 3],
      [1, 0],
      [2, 1],
      [3, 0],
      [4, 0],
      [5, 0],
      [6, 0],
      [7, 0],
      [8, 0],
      [9, 0],
      [10, 1],
      [null, 3],
    ]);
    expect(r.dims[0]!.buckets[0]).toMatchObject({ key: -3, min: -3, max: -2 });
  });
  it('number x width x decimal width 0.1: decimal edges, so 0.3 is in [0.3, 0.4)', () => {
    // T02 0, T03 0.1, T05 0.3. 3 * 0.1 is 0.30000000000000004 in floating point; the edge is
    // rounded to 0.3, so 0.3 sits on an edge and belongs to bin 3.
    const g = G(L('ADSL.TRTDURD', 'between', { min: 0, max: 0.5 }));
    const r = ok(agg([{ field: 'ADSL.TRTDURD', bins: { width: 0.1 } }], { group: g }));
    expect(cells(r)).toEqual([
      [0, 1],
      [1, 1],
      [2, 0],
      [3, 1],
      [null, 0],
    ]);
    expect(r.dims[0]!.buckets[3]).toMatchObject({ min: 0.3, max: 0.4 });
  });
  it('number x width x decimal width: 0.7 and 0.8 on edges; the upper edge is edge(k + 1)', () => {
    // 7 * 0.1 is 0.7000000000000001 and 0.7 + 0.1 is 0.7999999999999999: unrounded, 0.7 would
    // fall in bin 6, and a condition built as edge(k) + width would miss 0.7999999999999999.
    const VALUES = [0.7, 0.75, 0.7999999999999999, 0.8, 0.85];
    const p = prepare({
      datasets: { ADSL: VALUES.map((v, i) => ({ USUBJID: `S${i}`, TRTDURD: v })) },
    });
    const req = agg([{ field: 'ADSL.TRTDURD', bins: { width: 0.1 } }]);
    const r = run(p, req);
    if (!r.ok || r.type !== 'aggregate') throw new Error(JSON.stringify(r));
    expect(r.cells.map((c) => [c.key[0], c.value])).toEqual([
      [7, 3],
      [8, 2],
      [null, 0],
    ]);
    for (const c of r.cells) {
      const b = bucketCondition(req, c.key);
      expect(b.ok && evaluate(p, b.group)).toMatchObject({ count: c.subjects });
    }
    const b7 = bucketCondition(req, [7]);
    expect(b7.ok && b7.condition).toEqual({
      and: [L('ADSL.TRTDURD', 'between', { min: 0.7 }), L('ADSL.TRTDURD', 'lt', 0.8)],
    });
  });
  it('number x width x negative origin: an edge that cancels to a tiny number is 0', () => {
    // origin 0.3, width 0.1: bin -3 starts at 0.3 - 0.30000000000000004 = -5.6e-17, rounded to 0.
    const r = ok(
      agg([{ field: 'ADSL.TRTDURD', bins: { width: 0.1, origin: 0.3 } }], {
        group: G(L('ADSL.TRTDURD', 'between', { min: 0, max: 0.05 })),
      }),
    );
    expect(r.dims[0]!.buckets[0]).toMatchObject({ key: -3, min: 0, max: 0.1, value: 1 });
  });
  it('number x width x one bin', () => {
    // SITEID 101: BSLD 50, 80.5, -, 30, 120.
    expect(
      cells(
        ok(
          agg([{ field: 'ADSL.BSLD', bins: { width: 1000 } }], {
            group: G(L('ADSL.SITEID', 'in', ['101'])),
          }),
        ),
      ),
    ).toEqual([
      [0, 4],
      [null, 1],
    ]);
  });
  it('number x width x all missing / empty group: only the missing bucket', () => {
    const W = [{ field: 'ADSL.BSLD', bins: { width: 10 } }];
    expect(cells(ok(agg(W, { group: G(SUBJ(3, 7, 8)) })))).toEqual([[null, 3]]);
    expect(cells(ok(agg(W, { group: G(NONE) })))).toEqual([[null, 0]]);
  });
  it('number x width x empty: false drops the 0 bins inside the range', () => {
    expect(keys(ok(AGE({ width: 10 }, { empty: false, missing: false })))).toEqual([
      1, 4, 5, 6, 7, 8,
    ]);
  });
});

describe('number x breaks x subjects x ADSL', () => {
  const AGE = (breaks: number[], more: Req = {}) =>
    agg([{ field: 'ADSL.AGE', bins: { breaks }, ...more }]);
  it('number x breaks x normal: [40, 65), [65, 80]; below; no value above, so no above bucket', () => {
    const r = ok(AGE([40, 65, 80]));
    expect(cells(r)).toEqual([
      ['below', 1],
      [0, 5],
      [1, 4],
      [null, 0],
    ]);
    expect(
      r.dims[0]!.buckets.map(({ key, min, max, minIncluded, maxIncluded }) => [
        key,
        min,
        max,
        minIncluded,
        maxIncluded,
      ]),
    ).toEqual([
      ['below', null, 40, false, false],
      [0, 40, 65, true, false],
      [1, 65, 80, true, true],
      [null, undefined, undefined, undefined, undefined],
    ]);
  });
  it('number x breaks x boundary: the first break is in the first interval, the last one is in the last', () => {
    // 18 and 50 sit on the breaks: both in [18, 50]; 55 and above are above.
    expect(cells(ok(AGE([18, 50])))).toEqual([
      [0, 4],
      ['above', 6],
      [null, 0],
    ]);
  });
  it('number x breaks x overflow on both sides', () => {
    expect(cells(ok(AGE([45, 65])))).toEqual([
      ['below', 2],
      [0, 5],
      ['above', 3],
      [null, 0],
    ]);
  });
  it('number x breaks x zero interval inside: kept; empty: false drops it', () => {
    expect(cells(ok(AGE([20, 30, 40, 90])))).toEqual([
      ['below', 1],
      [0, 0],
      [1, 0],
      [2, 9],
      [null, 0],
    ]);
    expect(keys(ok(AGE([20, 30, 40, 90], { empty: false })))).toEqual(['below', 2, null]);
  });
  it('number x breaks x negative and decimal breaks', () => {
    // TRTDURD: -2.5, 0, 0.1, -, 0.3, 10, -, -, -0.5, 2.
    expect(
      cells(ok(agg([{ field: 'ADSL.TRTDURD', bins: { breaks: [-1, -0.5, 0.1, 2] } }]))),
    ).toEqual([
      ['below', 1],
      [0, 0],
      [1, 2],
      [2, 3],
      ['above', 1],
      [null, 3],
    ]);
  });
});

describe('date x interval x subjects x ADSL', () => {
  const RAND = (interval: string, group = G()) =>
    agg([{ field: 'ADSL.RANDDT', interval }], { group });
  it('date x year', () => {
    const r = ok(RAND('year'));
    expect(cells(r)).toEqual([
      ['2022-01-01', 1],
      ['2023-01-01', 6],
      ['2024-01-01', 1],
      [null, 2],
    ]);
    expect(r.dims[0]!.buckets[0]).toMatchObject({ from: '2022-01-01', to: '2022-12-31' });
  });
  it('date x quarter: the quarter boundary (2023-06-30 is in Q2), an empty quarter kept', () => {
    const r = ok(RAND('quarter'));
    expect(cells(r)).toEqual([
      ['2022-10-01', 1],
      ['2023-01-01', 4],
      ['2023-04-01', 1],
      ['2023-07-01', 1],
      ['2023-10-01', 0],
      ['2024-01-01', 1],
      [null, 2],
    ]);
    expect(r.dims[0]!.buckets[2]).toMatchObject({ from: '2023-04-01', to: '2023-06-30' });
  });
  it('date x month: month end, leap day, every month between the first and the last', () => {
    const r = ok(RAND('month'));
    expect(cells(r)).toEqual([
      ['2022-12-01', 1],
      ['2023-01-01', 3],
      ['2023-02-01', 0],
      ['2023-03-01', 1],
      ['2023-04-01', 0],
      ['2023-05-01', 0],
      ['2023-06-01', 1],
      ['2023-07-01', 0],
      ['2023-08-01', 0],
      ['2023-09-01', 1],
      ['2023-10-01', 0],
      ['2023-11-01', 0],
      ['2023-12-01', 0],
      ['2024-01-01', 0],
      ['2024-02-01', 1],
      [null, 2],
    ]);
    expect(r.dims[0]!.buckets[1]).toMatchObject({ from: '2023-01-01', to: '2023-01-31' });
    expect(r.dims[0]!.buckets[2]).toMatchObject({ from: '2023-02-01', to: '2023-02-28' });
    expect(r.dims[0]!.buckets[14]).toMatchObject({ from: '2024-02-01', to: '2024-02-29' });
  });
  it('date x week: weeks start on Monday; Sat 2022-12-31 and Sun 2023-01-01 share a week', () => {
    const g = G(L('ADSL.RANDDT', 'between', { min: '2022-12-01', max: '2023-01-31' }));
    const r = ok(RAND('week', g));
    expect(cells(r)).toEqual([
      ['2022-12-26', 2],
      ['2023-01-02', 0],
      ['2023-01-09', 2],
      [null, 0],
    ]);
    expect(r.dims[0]!.buckets[0]).toMatchObject({ from: '2022-12-26', to: '2023-01-01' });
  });
  it('date x empty group and all missing: only the missing bucket', () => {
    expect(cells(ok(RAND('month', G(NONE))))).toEqual([[null, 0]]);
    expect(cells(ok(RAND('month', G(SUBJ(7, 8)))))).toEqual([[null, 2]]);
  });
  it('date x one bucket', () => {
    expect(cells(ok(RAND('year', G(SUBJ(1, 10)))))).toEqual([
      ['2023-01-01', 2],
      [null, 0],
    ]);
  });
});

describe('two dimensions x subjects x ADSL', () => {
  it('treatment x BOR: dense grid, first dimension outermost; margins and totals', () => {
    const r = ok(
      agg([{ field: 'ADSL.TRT01P' }, { field: 'DERIVED.BOR', missing: false }], {
        group: G(ALL, 'ITT'),
      }),
    );
    // X: T01 PR, T03 -, T04 SD, T09 PR. C: T02 PD, T05 CR, T06 NE, T10 SD.
    expect(r.cells.map((c) => [...c.key, c.value])).toEqual([
      [X, 'CR', 0],
      [X, 'PR', 2],
      [X, 'SD', 1],
      [X, 'PD', 0],
      [X, 'NE', 0],
      [C, 'CR', 1],
      [C, 'PR', 0],
      [C, 'SD', 1],
      [C, 'PD', 1],
      [C, 'NE', 1],
      [null, 'CR', 0],
      [null, 'PR', 0],
      [null, 'SD', 0],
      [null, 'PD', 0],
      [null, 'NE', 0],
    ]);
    expect(r.dims[0]!.buckets.map((b) => [b.key, b.subjects, b.total])).toEqual([
      [X, 4, 4],
      [C, 4, 4],
      [null, 0, 0],
    ]);
    // The hidden missing BOR bucket (T03) still counts in the X margin: 3 cells sum to 3, margin 4.
    expect(r.dims[1]!.buckets.map((b) => [b.key, b.value])).toEqual([
      ['CR', 1],
      ['PR', 2],
      ['SD', 2],
      ['PD', 1],
      ['NE', 1],
    ]);
  });
  it('the same with every bucket: rows and columns sum to the margins, the margins to the group', () => {
    const r = ok(agg([{ field: 'ADSL.TRT01P' }, { field: 'DERIVED.BOR' }]));
    const [a, b] = r.dims;
    for (const x of a!.buckets)
      expect(
        r.cells.filter((c) => c.key[0] === x.key).reduce((s, c) => s + (c.value as number), 0),
      ).toBe(x.value);
    for (const y of b!.buckets)
      expect(
        r.cells.filter((c) => c.key[1] === y.key).reduce((s, c) => s + (c.value as number), 0),
      ).toBe(y.value);
    expect(a!.buckets.reduce((s, x) => s + x.subjects, 0)).toBe(10);
  });
  it('number x date: AGE bins x RANDDT year', () => {
    const r = ok(
      agg([
        { field: 'ADSL.AGE', bins: { breaks: [0, 60, 100] }, missing: false },
        { field: 'ADSL.RANDDT', interval: 'year', missing: false },
      ]),
    );
    // < 60: T01 2023, T06 2023, T07 -, T09 2023, T10 2023. >= 60: T02 2023, T03 2023, T04 2022, T05 2024, T08 -.
    expect(r.cells.map((c) => [...c.key, c.value])).toEqual([
      [0, '2022-01-01', 0],
      [0, '2023-01-01', 4],
      [0, '2024-01-01', 0],
      [1, '2022-01-01', 1],
      [1, '2023-01-01', 2],
      [1, '2024-01-01', 1],
    ]);
  });
});

describe('record-level source: ADAE, the AE table and its denominators', () => {
  const TEAE = L('ADAE.TRTEMFL', 'is', 'Y');
  /** `where: null` in `more` leaves the key out (every record). */
  const ae = (by: unknown[], more: Req = {}) => {
    const r = agg(by, { group: G(ALL, 'SAF'), source: 'ADAE', where: TEAE, ...more });
    if (r['where'] === null) delete r['where'];
    return r;
  };
  it('no dimension x subjects and records: units are the records; the orphan record is out', () => {
    expect(ok(ae([], { metric: { count: 'records' } })).cells).toEqual([
      { key: [], subjects: 6, value: 11 },
    ]);
    const all = ok(ae([], { where: null, metric: { count: 'records' } }));
    expect(all.total).toEqual({ subjects: 6, value: 12 });
    expect(all.group).toEqual({ population: 'SAF', base: 7, count: 7 });
  });
  it('category (record) x subjects: AEDECOD, distinct subjects per term', () => {
    const r = ok(ae([{ field: 'ADAE.AEDECOD', empty: false }]));
    expect(cells(r)).toEqual([
      ['Diarrhoea', 5],
      ['Nausea', 3],
      ['Anaemia', 1],
      [null, 0],
    ]);
    expect(r.dims[0]!.level).toBe('record');
    expect(r.dims[0]!.buckets[0]!.total).toBeUndefined();
  });
  it('category (record) x records', () => {
    expect(
      cells(ok(ae([{ field: 'ADAE.AEDECOD', empty: false }], { metric: { count: 'records' } }))),
    ).toEqual([
      ['Diarrhoea', 6],
      ['Nausea', 3],
      ['Anaemia', 2],
      [null, 0],
    ]);
  });
  it('AE table: term x arm; the arm denominators count subjects with or without an AE', () => {
    const r = ok(ae([{ field: 'ADAE.AEDECOD', empty: false }, { field: 'ADSL.TRT01A' }]));
    expect(r.cells.map((c) => [...c.key, c.value])).toEqual([
      ['Diarrhoea', X, 3],
      ['Diarrhoea', C, 2],
      ['Diarrhoea', null, 0],
      ['Nausea', X, 1],
      ['Nausea', C, 2],
      ['Nausea', null, 0],
      ['Anaemia', X, 0],
      ['Anaemia', C, 1],
      ['Anaemia', null, 0],
      [null, X, 0],
      [null, C, 0],
      [null, null, 0],
    ]);
    // C: T02 T05 T06 T10 are in SAF; T06 has no AE. Subjects with a TEAE: T02 T05 T10.
    expect(r.dims[1]!.buckets.map((b) => [b.key, b.subjects, b.total])).toEqual([
      [X, 3, 3],
      [C, 3, 4],
      [null, 0, 0],
    ]);
  });
  it('empty: false keeps a subject-level bucket with no unit but subjects in its total', () => {
    // Anaemia TEAEs: only in C. The X arm has no unit but 3 SAF subjects: kept, with total 3.
    const r = ok(
      ae([{ field: 'ADSL.TRT01A', empty: false }], {
        where: { and: [TEAE, L('ADAE.AEDECOD', 'in', ['Anaemia'])] },
      }),
    );
    expect(r.dims[0]!.buckets.map((b) => [b.key, b.subjects, b.total])).toEqual([
      [X, 0, 3],
      [C, 1, 4],
      [null, 0, 0],
    ]);
  });
  it('AE table x records: Diarrhoea x C has 3 records of 2 subjects', () => {
    const r = ok(
      ae(
        [
          { field: 'ADAE.AEDECOD', empty: false },
          { field: 'ADSL.TRT01A', missing: false },
        ],
        { metric: { count: 'records' } },
      ),
    );
    expect(r.cells.find((c) => c.key[0] === 'Diarrhoea' && c.key[1] === C)).toEqual({
      key: ['Diarrhoea', C],
      subjects: 2,
      value: 3,
    });
  });
  it('ordinal (record) x records x missing: a grade-less record is in the missing bucket', () => {
    const r = ok(ae([{ field: 'ADAE.ATOXGRN' }], { where: null, metric: { count: 'records' } }));
    expect(r.cells.map((c) => [c.key[0], c.value, c.subjects])).toEqual([
      [1, 2, 2],
      [2, 3, 3],
      [3, 4, 4],
      [4, 1, 1],
      [5, 1, 1],
      [null, 1, 1],
    ]);
  });
  it('flag (record, no = null) x records: null is N, no missing bucket', () => {
    const r = ok(ae([{ field: 'ADAE.TRTEMFL' }], { where: null, metric: { count: 'records' } }));
    expect(cells(r)).toEqual([
      ['Y', 11],
      ['N', 1],
    ]);
  });
  it('record source x a subject with one record', () => {
    expect(
      cells(
        ok(
          ae([{ field: 'ADAE.AEDECOD', empty: false }], {
            group: G(SUBJ(9), 'SAF'),
            metric: { count: 'records' },
          }),
        ),
      ),
    ).toEqual([
      ['Diarrhoea', 1],
      [null, 0],
    ]);
  });
  it('record source x empty group: 0 everywhere, denominators 0', () => {
    const r = ok(ae([{ field: 'ADSL.TRT01A' }], { group: G(NONE, 'SAF') }));
    expect(r.dims[0]!.buckets.map((b) => [b.key, b.subjects, b.total])).toEqual([
      [X, 0, 0],
      [C, 0, 0],
      [null, 0, 0],
    ]);
  });
  it('record source x number (subject-level) dimension: the axis covers every group subject', () => {
    // SAF AGE: T01 45, T02 65, T03 70, T05 80, T06 18, T09 50, T10 40. T06 (18) has no AE, so
    // bin 0 has a denominator and no subject with a record; bin 1 [20, 40) is empty.
    const r = ok(ae([{ field: 'ADSL.AGE', bins: { width: 20 } }]));
    expect(r.dims[0]!.buckets.map((b) => [b.key, b.subjects, b.total])).toEqual([
      [0, 0, 1],
      [1, 0, 0],
      [2, 3, 3],
      [3, 2, 2],
      [4, 1, 1],
      [null, 0, 0],
    ]);
  });
  it('number (record) x width x records: ADTR PCHG, negative bins, grade-less scans missing', () => {
    // PCHG: -, -30, -, 24.2, -, -100 (T01 T01 T02 T02 T05 T05).
    const r = ok(
      agg([{ field: 'ADTR.PCHG', bins: { width: 50 } }], {
        source: 'ADTR',
        metric: { count: 'records' },
      }),
    );
    expect(r.cells.map((c) => [c.key[0], c.value, c.subjects])).toEqual([
      [-2, 1, 1],
      [-1, 1, 1],
      [0, 1, 1],
      [null, 3, 3],
    ]);
    expect(r.dims[0]!.buckets[0]).toMatchObject({ min: -100, max: -50 });
  });
  it('number (record) x breaks x records: -30 on the first break, nothing above', () => {
    const r = ok(
      agg([{ field: 'ADTR.PCHG', bins: { breaks: [-30, 0, 30] } }], {
        source: 'ADTR',
        metric: { count: 'records' },
      }),
    );
    expect(cells(r)).toEqual([
      ['below', 1],
      [0, 1],
      [1, 1],
      [null, 3],
    ]);
  });
  it('flag (record, no = N) x records and subjects: AESER, a missing bucket at 0', () => {
    const r = ok(ae([{ field: 'ADAE.AESER' }], { where: null, metric: { count: 'records' } }));
    // Only ADAE row 2 (T02) is serious; every other record of a SAF subject is N.
    expect(r.cells.map((c) => [c.key[0], c.value, c.subjects])).toEqual([
      ['Y', 1, 1],
      ['N', 11, 6],
      [null, 0, 0],
    ]);
  });
  it('record source x date (record-level) dimension: ADRS ADT by month', () => {
    const r = ok(
      agg([{ field: 'ADRS.ADT', interval: 'month' }], {
        source: 'ADRS',
        where: L('ADRS.PARAMCD', 'in', ['OVR']),
        metric: { count: 'records' },
      }),
    );
    // OVR scans: T01 2023-03-07, 2023-05-02; T02 2023-04-26 (19423, 19479, 19473).
    expect(cells(r)).toEqual([
      ['2023-03-01', 1],
      ['2023-04-01', 1],
      ['2023-05-01', 1],
      [null, 0],
    ]);
  });
});

describe('summary', () => {
  const S = (group: unknown, more: Req = {}) =>
    agg([], { group, metric: { summary: 'ADSL.AGE' }, ...more });
  const sum = (req: Req) => ok(req).total.value as Summary;
  const NULLS = { mean: null, sd: null, median: null, q1: null, q3: null, min: null, max: null };
  it('summary x n = 0: every statistic null, no NaN', () => {
    expect(sum(S(G(NONE)))).toEqual({ n: 0, missing: 0, ...NULLS });
    expect(sum(S(G(SUBJ(3, 7, 8)), { metric: { summary: 'ADSL.BSLD' } }))).toEqual({
      n: 0,
      missing: 3,
      ...NULLS,
    });
  });
  it('summary x n = 1: sd null, every quantile the value', () => {
    expect(sum(S(G(SUBJ(1))))).toEqual({
      n: 1,
      missing: 0,
      mean: 45,
      sd: null,
      median: 45,
      q1: 45,
      q3: 45,
      min: 45,
      max: 45,
    });
  });
  it('summary x n = 2: 45, 65', () => {
    expect(sum(S(G(SUBJ(1, 2))))).toEqual({
      n: 2,
      missing: 0,
      mean: 55,
      sd: Math.sqrt(200),
      median: 55,
      q1: 45,
      q3: 65,
      min: 45,
      max: 65,
    });
  });
  it('summary x even n = 4: 45 64 65 70; quartiles average at whole positions', () => {
    const s = sum(S(G(SUBJ(1, 2, 3, 4))));
    expect({ ...s, sd: null }).toEqual({
      n: 4,
      missing: 0,
      mean: 61,
      sd: null,
      median: 64.5,
      q1: 54.5,
      q3: 67.5,
      min: 45,
      max: 70,
    });
    expect(s.sd).toBeCloseTo(Math.sqrt(362 / 3), 12);
  });
  it('summary x odd n = 5: 45 64 65 70 80', () => {
    const s = sum(S(G(SUBJ(1, 2, 3, 4, 5))));
    expect([s.n, s.mean, s.median, s.q1, s.q3]).toEqual([5, 64.8, 65, 64, 70]);
  });
  it('summary x n = 6: q1 and q3 are order statistics, the median an average (type 2)', () => {
    // 18 45 55 64 65 70 (T06 T01 T07 T04 T02 T03): q1 x(2), median (x(3) + x(4)) / 2, q3 x(5).
    const s = sum(S(G(SUBJ(1, 2, 3, 4, 6, 7))));
    expect([s.q1, s.median, s.q3]).toEqual([45, 59.5, 65]);
  });
  it('summary x missing values: BSLD, n 7, missing 3', () => {
    // 50 80.5 30 120 10 65 50.
    const s = sum(S(G(), { metric: { summary: 'ADSL.BSLD' } }));
    expect([s.n, s.missing, s.median, s.q1, s.q3, s.min, s.max]).toEqual([
      7, 3, 50, 30, 80.5, 10, 120,
    ]);
    expect(s.mean).toBeCloseTo(405.5 / 7, 12);
  });
  it('summary x sum order: values are added in unit (row) order', () => {
    // 1e16 + -1e16 + 1 = 1 in row order; any sorted order loses the 1 (the spacing at 1e16 is 2).
    const p = prepare({
      datasets: { ADSL: [1e16, -1e16, 1].map((v, i) => ({ USUBJID: `S${i}`, BSLD: v })) },
    });
    const r = run(p, agg([], { metric: { summary: 'ADSL.BSLD' } }));
    expect(r.ok && r.type === 'aggregate' && (r.total.value as Summary).mean).toBe(1 / 3);
  });
  it('summary x one dimension: per bucket, and the margin of each bucket is the cell', () => {
    const r = ok(agg([{ field: 'ADSL.SEX', missing: false }], { metric: { summary: 'ADSL.AGE' } }));
    // F: 45 64 80 55 40; M: 65 70 18 66 50.
    expect(r.cells.map((c) => [c.key[0], c.subjects, (c.value as Summary).median])).toEqual([
      ['F', 5, 55],
      ['M', 5, 65],
    ]);
    expect(r.dims[0]!.buckets.map((b) => b.value)).toEqual(r.cells.map((c) => c.value));
  });
  it('summary x record source: ADTR PCHG per record, in record order', () => {
    const r = ok(
      agg([{ field: 'ADTR.AVISIT', empty: false, missing: false }], {
        source: 'ADTR',
        metric: { summary: 'ADTR.PCHG' },
      }),
    );
    const scr = r.cells[0]!.value as Summary;
    const w8 = r.cells[1]!.value as Summary;
    expect([r.cells[0]!.key[0], scr.n, scr.missing, scr.mean]).toEqual(['SCREENING', 0, 3, null]);
    expect([r.cells[1]!.key[0], w8.n, w8.missing, w8.median, w8.q1, w8.q3, w8.min, w8.max]).toEqual(
      ['WEEK 8 TUMOR ASSESSMENT', 3, 0, -30, -100, 24.2, -100, 24.2],
    );
    expect(w8.mean).toBeCloseTo(-105.8 / 3, 12);
    const m = -105.8 / 3;
    expect(w8.sd).toBeCloseTo(
      Math.sqrt(((-30 - m) ** 2 + (24.2 - m) ** 2 + (-100 - m) ** 2) / 2),
      12,
    );
    expect(r.cells.map((c) => c.subjects)).toEqual([3, 3]);
  });
});

describe('determinism and the canonical form', () => {
  const A = agg([{ field: 'ADSL.AGE', bins: { width: 10 } }, { field: 'ADSL.SEX' }], {
    group: G({ and: [L('ADSL.RASSTAT', 'in', ['MUTANT', 'WILD-TYPE'])] }, 'ITT'),
  });
  const B = {
    metric: { count: 'subjects' },
    by: [
      { missing: true, bins: { origin: -0, width: 10 }, field: 'ADSL.AGE' },
      { empty: true, field: 'ADSL.SEX' },
    ],
    source: 'ADSL',
    group: {
      where: { and: [L('ADSL.RASSTAT', 'in', ['WILD-TYPE', 'MUTANT', 'MUTANT'])] },
      population: 'ITT',
      v: 1,
    },
    type: 'aggregate',
    v: 1,
  };
  it('two spellings of the same request: one key, the same result', () => {
    const a = canonicalizeRequest(A);
    const b = canonicalizeRequest(B);
    expect(a.ok && b.ok).toBe(true);
    expect(a).toEqual(b);
    expect(JSON.stringify(run(P, A))).toBe(JSON.stringify(run(P, B)));
  });
  it('the same request twice gives the same bytes', () => {
    expect(JSON.stringify(run(P, A))).toBe(JSON.stringify(run(P, A)));
  });
  it('what changes the result changes the key: origin, a hidden bucket, the unit, the order of dims', () => {
    const k = (r: Req) => {
      const c = canonicalizeRequest(r);
      return c.ok ? c.key : c.errors;
    };
    const base = k(agg([{ field: 'ADSL.AGE', bins: { width: 10 } }]));
    expect(k(agg([{ field: 'ADSL.AGE', bins: { width: 10, origin: 5 } }]))).not.toBe(base);
    expect(k(agg([{ field: 'ADSL.AGE', bins: { width: 10 }, missing: false }]))).not.toBe(base);
    expect(k(agg([{ field: 'ADSL.AGE', bins: { width: 10 }, missing: true }]))).toBe(base);
    expect(k(agg([{ field: 'ADSL.SEX' }, { field: 'ADSL.RASSTAT' }]))).not.toBe(
      k(agg([{ field: 'ADSL.RASSTAT' }, { field: 'ADSL.SEX' }])),
    );
    const rec = { source: 'ADAE', metric: { count: 'records' } };
    expect(k(agg([], rec))).not.toBe(k(agg([], { ...rec, metric: { count: 'subjects' } })));
    expect(k(agg([], rec))).not.toBe(k(agg([], { ...rec, where: ALL }))); // nothing logical is rewritten
  });
  it('the exact form', () => {
    expect(canonicalizeRequest(agg([{ field: 'ADSL.SEX' }]))).toEqual({
      ok: true,
      key: '{"by":[{"empty":true,"field":"ADSL.SEX","missing":true}],"group":{"population":"SCREENED","v":1,"where":{"and":[]}},"metric":{"count":"subjects"},"source":"ADSL","type":"aggregate","v":1}',
    });
  });
});

describe('bucketCondition', () => {
  it('the condition of each kind of bucket', () => {
    const cond = (req: Req, key: unknown[]) => {
      const b = bucketCondition(req, key);
      return b.ok ? b.condition : codes(b.errors);
    };
    expect(cond(agg([{ field: 'ADSL.SEX' }, { field: 'ADSL.DTHFL' }]), ['F', 'N'])).toEqual({
      and: [L('ADSL.SEX', 'in', ['F']), L('ADSL.DTHFL', 'is', 'N')],
    });
    expect(cond(agg([{ field: 'ADSL.AGE', bins: { width: 10, origin: 5 } }]), [2])).toEqual({
      and: [L('ADSL.AGE', 'between', { min: 25 }), L('ADSL.AGE', 'lt', 35)],
    });
    const br = agg([{ field: 'ADSL.AGE', bins: { breaks: [40, 65, 80] } }]);
    expect(cond(br, ['below'])).toEqual({ and: [L('ADSL.AGE', 'lt', 40)] });
    expect(cond(br, [0])).toEqual({
      and: [L('ADSL.AGE', 'between', { min: 40 }), L('ADSL.AGE', 'lt', 65)],
    });
    expect(cond(br, [1])).toEqual({ and: [L('ADSL.AGE', 'between', { min: 65, max: 80 })] });
    expect(cond(br, ['above'])).toEqual({ and: [L('ADSL.AGE', 'gt', 80)] });
    expect(cond(br, [null])).toEqual({ and: [L('ADSL.AGE', 'isMissing')] });
    expect(cond(agg([{ field: 'ADSL.RANDDT', interval: 'quarter' }]), ['2023-04-01'])).toEqual({
      and: [L('ADSL.RANDDT', 'between', { min: '2023-04-01', max: '2023-06-30' })],
    });
  });
  it('record source: one exists holding the where and the record-level dimensions', () => {
    const req = agg([{ field: 'ADAE.AEDECOD' }, { field: 'ADSL.TRT01A' }], {
      group: G(ALL, 'SAF'),
      source: 'ADAE',
      where: L('ADAE.TRTEMFL', 'is', 'Y'),
    });
    const b = bucketCondition(req, ['Nausea', C]);
    expect(b.ok && b.condition).toEqual({
      and: [
        L('ADSL.TRT01A', 'in', [C]),
        {
          exists: 'ADAE',
          where: { and: [L('ADAE.TRTEMFL', 'is', 'Y'), L('ADAE.AEDECOD', 'in', ['Nausea'])] },
        },
      ],
    });
    expect(b.ok && b.group).toEqual({
      population: 'SAF',
      v: 1,
      where: { and: [ALL, b.ok && b.condition] },
    });
    // No dimension: the subjects with at least one record that passes where.
    const none = bucketCondition({ ...req, by: [] }, []);
    expect(none.ok && evaluate(P, none.group)).toMatchObject({ count: 6 });
  });
  it('a bucket hidden by missing: false or empty: false still translates (§2.6)', () => {
    const hidden = bucketCondition(agg([{ field: 'ADSL.LIVMETFL', missing: false }]), [null]);
    expect(hidden.ok && evaluate(P, hidden.group)).toMatchObject({ count: 2 });
    const empty = bucketCondition(agg([{ field: 'ADSL.STAGEDX', empty: false }]), ['I']);
    expect(empty.ok && empty.condition).toEqual({ and: [L('ADSL.STAGEDX', 'in', ['I'])] });
  });
  it('BUCKET_KEY: not a list, wrong length, a value of the wrong type or not listed, a bad bin', () => {
    const bad = (req: Req, key: unknown) => {
      const b = bucketCondition(req, key);
      return b.ok ? [] : codes(b.errors);
    };
    const one = agg([{ field: 'ADSL.SEX' }]);
    expect(bad(one, 'F')).toEqual([{ code: 'BUCKET_KEY', path: 'key' }]);
    expect(bad(one, ['F', 'M'])).toEqual([{ code: 'BUCKET_KEY', path: 'key' }]);
    expect(bad(one, ['X'])).toEqual([{ code: 'BUCKET_KEY', path: 'key[0]' }]);
    expect(bad(agg([{ field: 'ADSL.ECOGBL' }]), ['1'])).toEqual([
      { code: 'BUCKET_KEY', path: 'key[0]' },
    ]);
    expect(bad(agg([{ field: 'ADSL.LIVMETFL' }]), ['y'])).toEqual([
      { code: 'BUCKET_KEY', path: 'key[0]' },
    ]);
    const w = agg([{ field: 'ADSL.AGE', bins: { width: 10 } }]);
    expect(bad(w, [1.5])).toEqual([{ code: 'BUCKET_KEY', path: 'key[0]' }]);
    expect(bad(w, ['below'])).toEqual([{ code: 'BUCKET_KEY', path: 'key[0]' }]);
    expect(bad(w, [1e300])).toEqual([{ code: 'BUCKET_KEY', path: 'key[0]' }]);
    const br = agg([{ field: 'ADSL.AGE', bins: { breaks: [40, 65, 80] } }]);
    expect(bad(br, [2])).toEqual([{ code: 'BUCKET_KEY', path: 'key[0]' }]);
    expect(bad(br, [-1])).toEqual([{ code: 'BUCKET_KEY', path: 'key[0]' }]);
    const m = agg([{ field: 'ADSL.RANDDT', interval: 'month' }]);
    expect(bad(m, ['2023-01-02'])).toEqual([{ code: 'BUCKET_KEY', path: 'key[0]' }]);
    expect(bad(m, ['2023-02-30'])).toEqual([{ code: 'BUCKET_KEY', path: 'key[0]' }]);
    expect(bad(agg([{ field: 'ADSL.RANDDT', interval: 'week' }]), ['2023-01-01'])).toEqual([
      { code: 'BUCKET_KEY', path: 'key[0]' },
    ]);
    expect(
      bad({ v: 1, type: 'flow', group: G(), steps: ['ADSL.SEX', 'ADSL.RASSTAT'] }, ['F']),
    ).toEqual([{ code: 'REQUEST_TYPE', path: 'type' }]);
    expect(bad({ v: 2 }, [])).toEqual([{ code: 'VERSION', path: 'v' }]);
  });
  it('a group at the depth limit cannot take the condition: TOO_DEEP, not a wrong count', () => {
    const nest = (n: number): unknown =>
      n === 0 ? L('ADSL.SEX', 'in', ['F']) : { not: nest(n - 1) };
    const deep = agg([{ field: 'ADSL.SEX' }], { group: G(nest(LIMITS.depth - 1)) });
    expect(run(P, deep).ok).toBe(true);
    const b = bucketCondition(deep, ['F']);
    expect(b.ok ? [] : b.errors.map((e) => e.code)).toEqual(['TOO_DEEP']);
    const fine = agg([{ field: 'ADSL.SEX' }], { group: G(nest(LIMITS.depth - 2)) });
    expect(bucketCondition(fine, ['F']).ok).toBe(true);
  });
});

describe('errors: every code, with its path', () => {
  const W = { field: 'ADSL.AGE', bins: { width: 10 } };
  const CASES: [string, unknown, { code: string; path: string }[]][] = [
    ['NODE_SHAPE: not an object', [1], [{ code: 'NODE_SHAPE', path: '' }]],
    [
      'VERSION: nothing else is checked',
      { v: 2, type: 'x', foo: 1 },
      [{ code: 'VERSION', path: 'v' }],
    ],
    ['MISSING_KEY: type', { v: 1 }, [{ code: 'MISSING_KEY', path: 'type' }]],
    [
      'REQUEST_TYPE: unknown',
      { v: 1, type: 'histogram' },
      [{ code: 'REQUEST_TYPE', path: 'type' }],
    ],
    [
      'REQUEST_TYPE: not a string; a prototype name',
      { v: 1, type: 'constructor' },
      [{ code: 'REQUEST_TYPE', path: 'type' }],
    ],
    [
      'MISSING_KEY: group, source, by, metric',
      { v: 1, type: 'aggregate' },
      [
        { code: 'MISSING_KEY', path: 'group' },
        { code: 'MISSING_KEY', path: 'source' },
      ],
    ],
    [
      'MISSING_KEY: by and metric',
      { v: 1, type: 'aggregate', group: G(), source: 'ADSL' },
      [
        { code: 'MISSING_KEY', path: 'by' },
        { code: 'MISSING_KEY', path: 'metric' },
      ],
    ],
    [
      'UNKNOWN_KEY: on the request',
      { ...agg([]), limit: 5 },
      [{ code: 'UNKNOWN_KEY', path: 'limit' }],
    ],
    [
      'group errors keep their code, under group.',
      { ...agg([]), group: { v: 1, population: 'ALL', where: L('ADSL.NOPE', 'in', ['x']) } },
      [
        { code: 'POPULATION', path: 'group.population' },
        { code: 'UNKNOWN_FIELD', path: 'group.where.field' },
      ],
    ],
    ['group not an object', { ...agg([]), group: 5 }, [{ code: 'NODE_SHAPE', path: 'group' }]],
    ['group version', { ...agg([]), group: { v: 2 } }, [{ code: 'VERSION', path: 'group.v' }]],
    ['SOURCE: unknown', agg([], { source: 'ADXX' }), [{ code: 'SOURCE', path: 'source' }]],
    [
      'SOURCE: derived is not a dataset',
      agg([], { source: 'DERIVED' }),
      [{ code: 'SOURCE', path: 'source' }],
    ],
    ['SOURCE: not a string', agg([], { source: ['ADSL'] }), [{ code: 'SOURCE', path: 'source' }]],
    [
      'WHERE_SOURCE: where on ADSL',
      agg([], { where: ALL }),
      [{ code: 'WHERE_SOURCE', path: 'where' }],
    ],
    [
      'where errors: an ADSL field in the record where',
      agg([], { source: 'ADAE', where: L('ADSL.AGE', 'gt', 1) }),
      [{ code: 'FIELD_DATASET', path: 'where.field' }],
    ],
    [
      'DIM_COUNT: three dimensions',
      agg([{ field: 'ADSL.SEX' }, { field: 'ADSL.SEX' }, { field: 'ADSL.SEX' }]),
      [{ code: 'DIM_COUNT', path: 'by' }],
    ],
    [
      'DIM_COUNT: by not a list',
      agg({ field: 'ADSL.SEX' } as unknown as unknown[]),
      [{ code: 'DIM_COUNT', path: 'by' }],
    ],
    [
      'NODE_SHAPE: a dimension that is not an object',
      agg(['ADSL.SEX']),
      [{ code: 'NODE_SHAPE', path: 'by[0]' }],
    ],
    [
      'MISSING_KEY: a dimension without field',
      agg([{ bins: { width: 1 } }]),
      [{ code: 'MISSING_KEY', path: 'by[0].field' }],
    ],
    [
      'VALUE_TYPE: field not a string',
      agg([{ field: 5 }]),
      [{ code: 'VALUE_TYPE', path: 'by[0].field' }],
    ],
    [
      'UNKNOWN_FIELD',
      agg([{ field: 'ADSL.NOPE' }]),
      [{ code: 'UNKNOWN_FIELD', path: 'by[0].field' }],
    ],
    [
      'RECORD_FIELD: an ADAE field with source ADSL',
      agg([{ field: 'ADAE.AEDECOD' }]),
      [{ code: 'RECORD_FIELD', path: 'by[0].field' }],
    ],
    [
      'FIELD_DATASET: an ADRS field with source ADAE',
      agg([{ field: 'ADRS.AVALC' }], { source: 'ADAE' }),
      [{ code: 'FIELD_DATASET', path: 'by[0].field' }],
    ],
    [
      'UNKNOWN_KEY: bins on a category',
      agg([{ field: 'ADSL.SEX', bins: { width: 1 } }]),
      [{ code: 'UNKNOWN_KEY', path: 'by[0].bins' }],
    ],
    [
      'UNKNOWN_KEY: interval on a number',
      agg([{ ...W, interval: 'month' }]),
      [{ code: 'UNKNOWN_KEY', path: 'by[0].interval' }],
    ],
    [
      'MISSING_KEY: a number without bins',
      agg([{ field: 'ADSL.AGE' }]),
      [{ code: 'MISSING_KEY', path: 'by[0].bins' }],
    ],
    [
      'BINS: width 0',
      agg([{ field: 'ADSL.AGE', bins: { width: 0 } }]),
      [{ code: 'BINS', path: 'by[0].bins.width' }],
    ],
    [
      'BINS: width negative',
      agg([{ field: 'ADSL.AGE', bins: { width: -1 } }]),
      [{ code: 'BINS', path: 'by[0].bins.width' }],
    ],
    [
      'BINS: width NaN',
      agg([{ field: 'ADSL.AGE', bins: { width: NaN } }]),
      [{ code: 'BINS', path: 'by[0].bins.width' }],
    ],
    [
      'BINS: width a string',
      agg([{ field: 'ADSL.AGE', bins: { width: '10' } }]),
      [{ code: 'BINS', path: 'by[0].bins.width' }],
    ],
    [
      'BINS: origin Infinity',
      agg([{ field: 'ADSL.AGE', bins: { width: 1, origin: Infinity } }]),
      [{ code: 'BINS', path: 'by[0].bins.origin' }],
    ],
    [
      'BINS: width and breaks',
      agg([{ field: 'ADSL.AGE', bins: { width: 1, breaks: [1, 2] } }]),
      [{ code: 'BINS', path: 'by[0].bins' }],
    ],
    [
      'BINS: neither',
      agg([{ field: 'ADSL.AGE', bins: {} }]),
      [{ code: 'BINS', path: 'by[0].bins' }],
    ],
    [
      'BINS: not an object',
      agg([{ field: 'ADSL.AGE', bins: 10 }]),
      [{ code: 'BINS', path: 'by[0].bins' }],
    ],
    [
      'BINS: one break',
      agg([{ field: 'ADSL.AGE', bins: { breaks: [1] } }]),
      [{ code: 'BINS', path: 'by[0].bins.breaks' }],
    ],
    [
      'BINS: breaks not a list',
      agg([{ field: 'ADSL.AGE', bins: { breaks: 5 } }]),
      [{ code: 'BINS', path: 'by[0].bins.breaks' }],
    ],
    [
      'BINS: breaks not increasing',
      agg([{ field: 'ADSL.AGE', bins: { breaks: [1, 3, 3] } }]),
      [{ code: 'BINS', path: 'by[0].bins.breaks[2]' }],
    ],
    [
      'BINS: a break that is not a number',
      agg([{ field: 'ADSL.AGE', bins: { breaks: [1, null] } }]),
      [{ code: 'BINS', path: 'by[0].bins.breaks[1]' }],
    ],
    [
      'UNKNOWN_KEY: in bins',
      agg([{ field: 'ADSL.AGE', bins: { width: 1, step: 2 } }]),
      [{ code: 'UNKNOWN_KEY', path: 'by[0].bins.step' }],
    ],
    [
      'MISSING_KEY: a date without interval',
      agg([{ field: 'ADSL.RANDDT' }]),
      [{ code: 'MISSING_KEY', path: 'by[0].interval' }],
    ],
    [
      'INTERVAL: day',
      agg([{ field: 'ADSL.RANDDT', interval: 'day' }]),
      [{ code: 'INTERVAL', path: 'by[0].interval' }],
    ],
    [
      'INTERVAL: not a string',
      agg([{ field: 'ADSL.RANDDT', interval: 7 }]),
      [{ code: 'INTERVAL', path: 'by[0].interval' }],
    ],
    [
      'OPTION: empty not a boolean',
      agg([{ field: 'ADSL.SEX', empty: 'no' }]),
      [{ code: 'OPTION', path: 'by[0].empty' }],
    ],
    [
      'OPTION: missing not a boolean',
      agg([{ field: 'ADSL.SEX', missing: 0 }]),
      [{ code: 'OPTION', path: 'by[0].missing' }],
    ],
    ['METRIC: not an object', agg([], { metric: 'count' }), [{ code: 'METRIC', path: 'metric' }]],
    [
      'METRIC: count and summary',
      agg([], { metric: { count: 'subjects', summary: 'ADSL.AGE' } }),
      [{ code: 'METRIC', path: 'metric' }],
    ],
    [
      'METRIC: an unknown unit',
      agg([], { metric: { count: 'events' } }),
      [{ code: 'METRIC', path: 'metric.count' }],
    ],
    [
      'METRIC: records on ADSL',
      agg([], { metric: { count: 'records' } }),
      [{ code: 'METRIC', path: 'metric.count' }],
    ],
    [
      'METRIC: summary of a category',
      agg([], { metric: { summary: 'ADSL.SEX' } }),
      [{ code: 'METRIC', path: 'metric.summary' }],
    ],
    [
      'UNKNOWN_KEY: in metric',
      agg([], { metric: { count: 'subjects', of: 'x' } }),
      [{ code: 'UNKNOWN_KEY', path: 'metric.of' }],
    ],
    [
      'RECORD_FIELD: summary of an ADTR field on ADSL',
      agg([], { metric: { summary: 'ADTR.PCHG' } }),
      [{ code: 'RECORD_FIELD', path: 'metric.summary' }],
    ],
    [
      'FIELD_DATASET: summary of an ADSL field on ADTR',
      agg([], { source: 'ADTR', metric: { summary: 'ADSL.AGE' } }),
      [{ code: 'FIELD_DATASET', path: 'metric.summary' }],
    ],
    [
      'UNKNOWN_FIELD: summary',
      agg([], { metric: { summary: 'ADSL.NOPE' } }),
      [{ code: 'UNKNOWN_FIELD', path: 'metric.summary' }],
    ],
  ];
  for (const [name, input, expected] of CASES)
    it(name, () => {
      expect(codes(validateRequest(input))).toEqual(expected);
      expect(errs(input)).toEqual(expected);
      const k = canonicalizeRequest(input);
      expect(k.ok).toBe(false);
      for (const e of validateRequest(input)) expect(e.message).toMatch(/^[\x20-\x7e]+$/);
    });

  it('TOO_MANY_BUCKETS: one dimension over the limit (an error, not a cut)', () => {
    expect(errs(agg([{ field: 'ADSL.AGE', bins: { width: 0.01 } }]))).toEqual([
      { code: 'TOO_MANY_BUCKETS', path: 'by[0]' },
    ]);
    expect(errs(agg([{ field: 'ADSL.AGE', bins: { width: 1e-300 } }]))).toEqual([
      { code: 'TOO_MANY_BUCKETS', path: 'by[0]' },
    ]);
    // The request itself is valid: the count depends on the data.
    expect(validateRequest(agg([{ field: 'ADSL.AGE', bins: { width: 0.01 } }]))).toEqual([]);
  });
  it('TOO_MANY_BUCKETS: at the limit is fine', () => {
    // AGE 18..80 with width 62 / 998: bins 0..998 hold 18..80, plus missing: exactly the limit.
    const r = run(P, agg([{ field: 'ADSL.AGE', bins: { width: 62 / 998, origin: 18 } }]));
    expect(r.ok).toBe(true);
    expect(r.ok && r.type === 'aggregate' && r.dims[0]!.buckets.length).toBeLessThanOrEqual(
      REQUEST_LIMITS.buckets,
    );
  });
  it('TOO_MANY_BUCKETS: exactly 1000 buckets pass, 1001 do not (the missing bucket counts)', () => {
    // AGE 18..80. Width 62 / 998 from 18: bins 0..998 (999) + missing = 1000.
    const at = run(P, agg([{ field: 'ADSL.AGE', bins: { width: 62 / 998, origin: 18 } }]));
    expect(at.ok && at.type === 'aggregate' && at.dims[0]!.buckets.length).toBe(1000);
    // Width 62 / 999: bins 0..999 (1000) + missing = 1001, even with the missing bucket hidden.
    for (const missing of [true, false])
      expect(
        errs(agg([{ field: 'ADSL.AGE', bins: { width: 62 / 999, origin: 18 }, missing }])),
      ).toEqual([{ code: 'TOO_MANY_BUCKETS', path: 'by[0]' }]);
  });
  it('breaks: 998 breaks (1000 buckets with below, above, missing) are valid and run; 999 are BINS', () => {
    const breaks = (n: number) => Array.from({ length: n }, (_, i) => i / 10);
    const ok998 = agg([{ field: 'ADSL.AGE', bins: { breaks: breaks(998) } }]);
    expect(validateRequest(ok998)).toEqual([]);
    expect(run(P, ok998).ok).toBe(true);
    const bad = agg([{ field: 'ADSL.AGE', bins: { breaks: breaks(999) } }]);
    expect(codes(validateRequest(bad))).toEqual([{ code: 'BINS', path: 'by[0].bins.breaks' }]);
    expect(REQUEST_LIMITS.breaks + 2).toBe(REQUEST_LIMITS.buckets);
  });
  it('TOO_MANY_BUCKETS: exactly 10000 cells pass, 10100 do not', () => {
    // 100 breaks from 0 to 99 hold every AGE: 99 intervals + missing = 100 shown buckets.
    const b = (n: number) => ({ breaks: Array.from({ length: n }, (_, i) => i) });
    const at = run(
      P,
      agg([
        { field: 'ADSL.AGE', bins: b(100) },
        { field: 'ADSL.AGE', bins: b(100) },
      ]),
    );
    expect(at.ok && at.type === 'aggregate' && at.cells.length).toBe(10000);
    expect(
      errs(
        agg([
          { field: 'ADSL.AGE', bins: b(100) },
          { field: 'ADSL.AGE', bins: b(101) },
        ]),
      ),
    ).toEqual([{ code: 'TOO_MANY_BUCKETS', path: 'by' }]);
  });
  it('TOO_MANY_BUCKETS: the cells of two dimensions', () => {
    const many = agg([
      { field: 'ADSL.AGE', bins: { width: 0.1 } },
      { field: 'ADSL.TRTDURD', bins: { width: 0.1 } },
    ]);
    expect(errs(many)).toEqual([{ code: 'TOO_MANY_BUCKETS', path: 'by' }]);
  });
  it('BINS at run time: a width too small for the size of the values', () => {
    expect(errs(agg([{ field: 'ADSL.AGE', bins: { width: 1, origin: 1e17 } }]))).toEqual([
      { code: 'BINS', path: 'by[0].bins' },
    ]);
  });
  it('UNREADABLE: a getter that throws; a Proxy that throws', () => {
    const getter = Object.defineProperty(
      { v: 1, type: 'aggregate', group: G(), source: 'ADSL', metric: { count: 'subjects' } },
      'by',
      {
        enumerable: true,
        get() {
          throw new Error('boom');
        },
      },
    );
    expect(errs(getter)).toEqual([{ code: 'UNREADABLE', path: '' }]);
    const proxy = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error('boom');
        },
        getOwnPropertyDescriptor() {
          throw new Error('boom');
        },
      },
    );
    expect(errs({ ...agg([]), metric: proxy })).toEqual([{ code: 'UNREADABLE', path: '' }]);
    const b = bucketCondition(
      agg([{ field: 'ADSL.SEX' }]),
      new Proxy(['F'], {
        get() {
          throw new Error('boom');
        },
      }),
    );
    expect(b.ok ? [] : codes(b.errors)).toEqual([{ code: 'UNREADABLE', path: 'key' }]);
  });
  it('lists whose length grows on every read: by and breaks read their length once', () => {
    const grow = (items: unknown[]) => {
      let reads = 0;
      return new Proxy(items, {
        get(t, k, r) {
          if (k !== 'length') return Reflect.get(t, k, r) as unknown;
          if (++reads > 50) throw new Error('length read in a loop');
          return Math.max(t.length, reads);
        },
      });
    };
    expect(validateRequest(agg(grow([{ field: 'ADSL.SEX' }])))).toEqual([]);
    expect(validateRequest(agg([{ field: 'ADSL.AGE', bins: { breaks: grow([1, 2]) } }]))).toEqual(
      [],
    );
  });
  it(`errors stop at ${LIMITS.errors}`, () => {
    const g = {
      v: 1,
      population: 'ITT',
      where: { or: Array.from({ length: 200 }, () => L('ADSL.SEX', 'in', ['X'])) },
    };
    expect(validateRequest(agg([], { group: g, limit: 1 }))).toHaveLength(LIMITS.errors);
  });
});
