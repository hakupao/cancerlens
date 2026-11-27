import { describe, expect, it } from 'vitest';
import {
  atRisk,
  betaInc,
  betaIncInv,
  chiSquareSf,
  chiSquareTest,
  clopperPearson,
  coxph,
  fisherExact,
  gammaInc,
  kaplanMeier,
  kmQuantile,
  logGamma,
  logRank,
  normalQuantile,
  normalSf,
  riskDifference,
  StatsInputError,
  survivalAt,
  tSf,
  welchT,
  wilcoxonRankSum,
  type StatsErrorCode,
} from '../../src/engine/index.ts';

/**
 * Entry checks of the statistics core: NaN, Infinity, negative values, wrong types, mismatched
 * lengths throw a StatsInputError with a stable code, and nothing loops. Every call must throw
 * or return within 50 ms (an old project froze the browser when Kaplan-Meier met a NaN).
 */
function within50ms<T>(f: () => T): { value?: T; code?: StatsErrorCode } {
  const t0 = performance.now();
  let out: { value?: T; code?: StatsErrorCode };
  try {
    out = { value: f() };
  } catch (e) {
    if (!(e instanceof StatsInputError)) throw e;
    out = { code: e.code };
  }
  expect(performance.now() - t0).toBeLessThan(50);
  return out;
}
const code = (f: () => unknown) => within50ms(f).code;

const BAD_TIMES: [string, unknown][] = [
  ['NaN', [1, NaN]],
  ['Infinity', [1, Infinity]],
  ['negative', [1, -1]],
  ['a string', [1, '2']],
  ['null', [1, null]],
];

describe('survival functions: invalid input throws with a code, within 50 ms', () => {
  it.each(BAD_TIMES)('kaplanMeier / logRank / coxph: time with %s -> TIME', (_, t) => {
    expect(code(() => kaplanMeier(t, [1, 0]))).toBe('TIME');
    expect(code(() => logRank(t, [1, 0], [0, 1]))).toBe('TIME');
    expect(code(() => coxph(t, [1, 0], [0, 1]))).toBe('TIME');
  });
  it('event indicators other than 0 / 1 -> EVENT (true, 2, NaN, -1)', () => {
    for (const e of [true, 2, NaN, -1, 0.5])
      expect(code(() => kaplanMeier([1, 2], [1, e]))).toBe('EVENT');
    expect(code(() => coxph([1, 2], [1, '1'], [0, 1]))).toBe('EVENT');
  });
  it('lengths that differ -> LENGTH', () => {
    expect(code(() => kaplanMeier([1, 2], [1]))).toBe('LENGTH');
    expect(code(() => logRank([1, 2], [1, 0], [0]))).toBe('LENGTH');
    expect(code(() => logRank([1, 2], [1, 0], [0, 1], ['a']))).toBe('LENGTH');
    expect(code(() => coxph([1, 2], [1, 0], [0, 1, 1]))).toBe('LENGTH');
    expect(code(() => coxph([1, 2], [1, 0], [0, 1], { strata: [] }))).toBe('LENGTH');
  });
  it('not an array -> NOT_ARRAY; a typed array is accepted', () => {
    for (const x of [null, undefined, 5, 'abc', { length: 2 }])
      expect(code(() => kaplanMeier(x, [1, 0]))).toBe('NOT_ARRAY');
    expect(
      within50ms(() => kaplanMeier(new Float64Array([1, 2]), new Uint8Array([1, 0]))).value!.n,
    ).toBe(2);
  });
  it('group and strata labels: NaN, null, objects, mixed strings and numbers -> LABEL', () => {
    for (const g of [
      [0, NaN],
      [0, null],
      [0, {}],
      [0, '1'],
      [0, Infinity],
    ]) {
      expect(code(() => logRank([1, 2], [1, 0], g))).toBe('LABEL');
      expect(code(() => coxph([1, 2], [1, 0], [0, 1], { strata: g }))).toBe('LABEL');
    }
  });
  it('a covariate that is not a finite number -> VALUE', () => {
    for (const x of [
      [0, NaN],
      [0, Infinity],
      [0, '1'],
    ])
      expect(code(() => coxph([1, 2], [1, 0], x))).toBe('VALUE');
  });
  it('options: ties, level, quantile p, survivalAt / atRisk times', () => {
    expect(code(() => coxph([1, 2], [1, 0], [0, 1], { ties: 'exact' as never }))).toBe('OPTION');
    for (const level of [0, 1, NaN, 95, -0.5])
      expect(code(() => kaplanMeier([1], [1], { level }))).toBe('LEVEL');
    const km = kaplanMeier([1, 2], [1, 1]);
    for (const p of [0, 1, NaN, 2]) expect(code(() => kmQuantile(km, p))).toBe('LEVEL');
    expect(code(() => survivalAt(km, NaN))).toBe('TIME');
    expect(code(() => atRisk(km, [0, -1]))).toBe('TIME');
  });
  it('empty input returns an empty result, never NaN', () => {
    expect(within50ms(() => kaplanMeier([], [])).value).toEqual({
      n: 0,
      events: 0,
      level: 0.95,
      rows: [],
    });
    expect(within50ms(() => logRank([], [], [])).value!.status).toBe('one-group');
    expect(within50ms(() => coxph([], [], [])).value!.status).toBe('empty');
  });
  it('a long input is refused before any work (TOO_LARGE)', () => {
    const long = { length: 2_000_000 };
    expect(code(() => kaplanMeier(Object.assign([], long), []))).toBe('TOO_LARGE');
  });
});

describe('proportions and Table 1 tests: invalid input', () => {
  it('counts: negative, fractional, NaN, x > n -> COUNT', () => {
    for (const [x, n] of [
      [-1, 5],
      [1.5, 5],
      [NaN, 5],
      [6, 5],
      [1, Infinity],
    ])
      expect(code(() => clopperPearson(x, n))).toBe('COUNT');
    expect(code(() => riskDifference(1, 2, 3, 2))).toBe('COUNT');
    expect(code(() => clopperPearson(1, 2, 2))).toBe('LEVEL');
  });
  it('tables: ragged, not 2 x 2 for Fisher, a NaN or negative cell', () => {
    expect(code(() => chiSquareTest([[1, 2], [3]]))).toBe('TABLE');
    expect(
      code(() =>
        fisherExact([
          [1, 2, 3],
          [3, 4, 5],
        ]),
      ),
    ).toBe('TABLE');
    expect(code(() => fisherExact([[1, 2]]))).toBe('TABLE');
    expect(
      code(() =>
        chiSquareTest([
          [1, NaN],
          [3, 4],
        ]),
      ),
    ).toBe('COUNT');
    expect(
      code(() =>
        fisherExact([
          [1, -2],
          [3, 4],
        ]),
      ),
    ).toBe('COUNT');
    expect(code(() => chiSquareTest('abc'))).toBe('NOT_ARRAY');
  });
  it('samples: NaN, Infinity, strings -> VALUE; empty samples return a status', () => {
    for (const a of [
      [1, NaN],
      [Infinity, 1],
      ['1', 2],
    ]) {
      expect(code(() => welchT(a, [1, 2]))).toBe('VALUE');
      expect(code(() => wilcoxonRankSum([1, 2], a))).toBe('VALUE');
    }
    expect(within50ms(() => welchT([], [])).value!.status).toBe('too-few');
    expect(within50ms(() => wilcoxonRankSum([], [])).value!.status).toBe('empty');
  });
});

describe('distribution functions: NaN and parameters outside the domain throw (VALUE)', () => {
  it('each function', () => {
    const calls: (() => unknown)[] = [
      () => normalSf(NaN),
      () => normalQuantile(NaN),
      () => normalQuantile(1.5),
      () => chiSquareSf(NaN, 1),
      () => chiSquareSf(1, 0),
      () => chiSquareSf(1, NaN),
      () => tSf(NaN, 3),
      () => tSf(1, -1),
      () => betaInc(NaN, 1, 1),
      () => betaInc(0.5, 0, 1),
      () => betaInc(1.5, 1, 1),
      () => betaIncInv(NaN, 1, 1),
      () => betaIncInv(0.5, 1, Infinity),
      () => gammaInc(-1, 1),
      () => gammaInc(1, NaN),
      () => logGamma(0),
      () => logGamma(NaN),
    ];
    for (const f of calls) expect(code(f)).toBe('VALUE');
  });
  it('infinite arguments where they are meaningful: the limits, not NaN', () => {
    expect(normalSf(Infinity)).toBe(0);
    expect(normalSf(-Infinity)).toBe(1);
    expect(chiSquareSf(Infinity, 3)).toBe(0);
    expect(tSf(Infinity, 3)).toBe(0);
    expect(tSf(-Infinity, 3)).toBe(1);
    expect(normalQuantile(0)).toBe(-Infinity);
    expect(normalQuantile(1)).toBe(Infinity);
  });
  it('extreme but valid arguments finish within 50 ms', () => {
    within50ms(() => betaIncInv(1e-300, 0.01, 5000));
    within50ms(() => betaInc(0.5, 1e5, 1e5));
    within50ms(() => chiSquareSf(1e6, 3));
    within50ms(() => normalQuantile(1e-300));
    within50ms(() => tSf(1e-300, 1e6));
  });
});
