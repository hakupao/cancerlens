import { describe, expect, it } from 'vitest';
import {
  atRisk,
  chiSquareSf,
  chiSquareTest,
  clopperPearson,
  coxph,
  fisherExact,
  kaplanMeier,
  kmMedian,
  kmQuantile,
  logRank,
  normalQuantile,
  normalSf,
  riskDifference,
  survivalAt,
  welchT,
  wilcoxonRankSum,
  Z_975,
} from '../../src/engine/index.ts';
import { solve } from '../../src/engine/stats/linalg.ts';

/**
 * Hand-worked examples (made-up numbers, worked out in the comments) and identities that need no
 * outside reference. Test names are the cells of the coverage table in the step evidence.
 */
const Z = 1.959963984540054;
const near = (a: number | null, b: number, digits = 12) => expect(a).toBeCloseTo(b, digits);

describe('kaplanMeier: hand-worked', () => {
  // t = 1 3 3 4 6 8, event = 1 1 0 1 0 1 (the censoring at 3 is at risk at 3).
  //  t=1: n 6, d 1 -> S = 5/6;               gw = 1/(6*5) = 1/30
  //  t=3: n 5, d 1, c 1 -> S = 5/6*4/5 = 2/3; gw += 1/(5*4) -> 1/12
  //  t=4: n 3, d 1 -> S = 2/3*2/3 = 4/9;      gw += 1/(3*2) -> 1/4
  //  t=6: n 2, c 1 -> S = 4/9
  //  t=8: n 1, d 1 -> S = 0 (se and interval undefined)
  const km = kaplanMeier([1, 3, 3, 4, 6, 8], [1, 1, 0, 1, 0, 1]);
  it('km x regular: rows, Greenwood se, log-log interval', () => {
    expect(km.rows.map((r) => [r.t, r.nRisk, r.nEvent, r.nCensor])).toEqual([
      [1, 6, 1, 0],
      [3, 5, 1, 1],
      [4, 3, 1, 0],
      [6, 2, 0, 1],
      [8, 1, 1, 0],
    ]);
    const S = [5 / 6, 2 / 3, 4 / 9, 4 / 9, 0];
    const GW = [1 / 30, 1 / 12, 1 / 4, 1 / 4];
    km.rows.forEach((r, i) => near(r.surv, S[i]!, 15));
    for (let i = 0; i < 4; i++) {
      near(km.rows[i]!.se, S[i]! * Math.sqrt(GW[i]!));
      // theta = ln(-ln S), se(theta) = sqrt(gw)/|ln S|: lower = S^exp(z se), upper = S^exp(-z se)
      const w = (Z * Math.sqrt(GW[i]!)) / Math.abs(Math.log(S[i]!));
      near(km.rows[i]!.lower, S[i]! ** Math.exp(w));
      near(km.rows[i]!.upper, S[i]! ** Math.exp(-w));
      expect(km.rows[i]!.lower!).toBeLessThan(S[i]!);
      expect(km.rows[i]!.upper!).toBeGreaterThan(S[i]!);
    }
    expect(km.rows[4]).toMatchObject({ surv: 0, se: null, lower: null, upper: null });
    expect(km).toMatchObject({ n: 6, events: 4, level: 0.95 });
  });
  it('km x boundary: median, survivalAt, atRisk', () => {
    expect(kmMedian(km).t).toBe(4); // first S <= 0.5: S(4) = 4/9
    expect(survivalAt(km, 0.5)).toEqual({ surv: 1, se: 0, lower: null, upper: null });
    near(survivalAt(km, 3.5).surv, 2 / 3, 15);
    expect(survivalAt(km, 100).surv).toBe(0);
    expect(atRisk(km, [0, 3, 3.5, 8, 9])).toEqual([
      { t: 0, n: 6 },
      { t: 3, n: 5 },
      { t: 3.5, n: 3 },
      { t: 8, n: 1 },
      { t: 9, n: 0 },
    ]);
  });
  it('km x ties: the midpoint rule when S equals 1 - p exactly', () => {
    // 1 2 3 4, all events: S = .75 .5 .25 0. Median: S(2) = 0.5 exactly -> (2 + 3) / 2.
    const k = kaplanMeier([1, 2, 3, 4], [1, 1, 1, 1]);
    expect(kmMedian(k).t).toBe(2.5);
    expect(kmQuantile(k, 0.25).t).toBe(1.5); // S(1) = 0.75 exactly
    expect(kmQuantile(k, 0.6).t).toBe(3); // first S <= 0.4
    // 0.5 then only censorings: no later drop, the quantile is the left end.
    expect(kmMedian(kaplanMeier([1, 2, 3, 4], [1, 1, 0, 0])).t).toBe(2);
    // An event and a censoring at the same time: the censored subject is at risk, n(2) = 3.
    const tie = kaplanMeier([1, 2, 2, 3], [0, 1, 0, 1]);
    expect(tie.rows[1]).toMatchObject({ t: 2, nRisk: 3, nEvent: 1, nCensor: 1 });
    near(tie.rows[1]!.surv, 2 / 3, 15);
  });
  it('km x ties: "equal to 1 - p" is judged with a tolerance (S is 0.5000000000000001 here)', () => {
    // 24 deaths on days 1..24: S(12) = prod (1 - 1/n) is 1/2 exactly in theory, not in double.
    const t = Array.from({ length: 24 }, (_, i) => i + 1);
    const k = kaplanMeier(
      t,
      t.map(() => 1),
    );
    expect(k.rows[11]!.surv).not.toBe(0.5);
    expect(Math.abs(k.rows[11]!.surv - 0.5)).toBeLessThan(1e-15);
    expect(kmMedian(k).t).toBe(12.5);
  });
  it('km x boundary: survivalAt is right-continuous (at an event time, the value after it)', () => {
    near(survivalAt(km, 4).surv, 4 / 9, 15);
    near(survivalAt(km, 1).surv, 5 / 6, 15);
    near(survivalAt(km, 3).surv, 2 / 3, 15);
  });
  it('km x boundary: Brookmeyer-Crowley uses the band, not the point estimate', () => {
    // 20 subjects, events at 1..20, no censoring: the band is wider than the curve, so the limits
    // differ from the median; the upper band reaches 0.5 later than the curve does.
    const t = Array.from({ length: 20 }, (_, i) => i + 1);
    const k = kaplanMeier(
      t,
      t.map(() => 1),
    );
    const m = kmMedian(k);
    expect(m.t).toBe(10.5); // S(10) = 0.5 exactly
    // The limits are the quantiles of the band curves, computed here from the rows.
    const first = (c: (r: (typeof k.rows)[number]) => number) =>
      k.rows.find((r) => c(r) <= 0.5 + 1.5e-8)!.t;
    expect(m.lower).toBe(first((r) => r.lower ?? 1));
    expect(m.upper).toBe(first((r) => r.upper ?? 1));
    expect(m.lower!).toBeLessThan(10);
    expect(m.upper!).toBeGreaterThan(11);
  });
  it('km x undefined: not reached, an empty input, all censored, n = 1', () => {
    const none = kaplanMeier([5, 6], [0, 0]);
    expect(none.rows.map((r) => [r.surv, r.se, r.lower])).toEqual([
      [1, 0, null],
      [1, 0, null],
    ]);
    expect(kmMedian(none)).toEqual({ t: null, lower: null, upper: null });
    expect(kaplanMeier([], [])).toEqual({ n: 0, events: 0, level: 0.95, rows: [] });
    expect(kmMedian(kaplanMeier([], []))).toEqual({ t: null, lower: null, upper: null });
    // One subject who dies: S drops to 0; the band is never defined, so the limits are null.
    expect(kmMedian(kaplanMeier([5], [1]))).toEqual({ t: 5, lower: null, upper: null });
    expect(atRisk(kaplanMeier([], []), [0, 1])).toEqual([
      { t: 0, n: 0 },
      { t: 1, n: 0 },
    ]);
  });
  it('km x property: without censoring S is the empirical survival function', () => {
    const t = [5, 3, 3, 9, 1, 7, 7, 7, 2, 10];
    const k = kaplanMeier(
      t,
      t.map(() => 1),
    );
    for (const r of k.rows) near(r.surv, t.filter((x) => x > r.t).length / t.length, 15);
  });
});

describe('logRank: hand-worked', () => {
  // A (0): 2e 4e 5c; B (1): 3e 4e 6e.
  //  t=2: n 6 (3, 3), d 1:  E_A += 3/6 = 0.5;  V += 1 * (5/5) * (3/6)(3/6) = 0.25
  //  t=3: n 5 (2, 3), d 1:  E_A += 2/5 = 0.4;  V += 1 * (4/4) * (2/5)(3/5) = 0.24
  //  t=4: n 4 (2, 2), d 2:  E_A += 2*2/4 = 1;  V += 2 * (2/3) * (2/4)(2/4) = 1/3
  //  t=6: n 1 (0, 1), d 1:  E_A += 0;          V += 0 (n = 1)
  //  O_A = 2, E_A = 1.9, chi2 = 0.1^2 / (0.25 + 0.24 + 1/3)
  const T = [2, 4, 5, 3, 4, 6];
  const E = [1, 1, 0, 1, 1, 1];
  const G = [0, 0, 0, 1, 1, 1];
  it('logRank x regular and x ties: O, E, the hypergeometric variance', () => {
    const r = logRank(T, E, G);
    expect(r.status).toBe('ok');
    expect(r.groups.map((g) => [g.group, g.n, g.observed])).toEqual([
      [0, 3, 2],
      [1, 3, 3],
    ]);
    near(r.groups[0]!.expected, 1.9, 14);
    near(r.groups[1]!.expected, 3.1, 14);
    const V = 0.25 + 0.24 + 1 / 3;
    near(r.statistic, 0.01 / V, 14);
    near(r.p, 2 * normalSf(Math.sqrt(0.01 / V)), 14);
    expect(r.df).toBe(1);
  });
  it('logRank x strata: O - E and V are summed over strata before the quadratic form', () => {
    // Stratum Q repeats the data; stratum R has a single group (adds nothing).
    const r = logRank(
      [...T, ...T, 1, 2],
      [...E, ...E, 1, 1],
      [...G, ...G, 1, 1],
      [...T.map(() => 'P'), ...T.map(() => 'Q'), 'R', 'R'],
    );
    const V = 0.25 + 0.24 + 1 / 3;
    near(r.statistic, 0.2 ** 2 / (2 * V), 14); // (2 * 0.1)^2 / (2V), not 2 * 0.1^2 / V
    expect(r.strata).toBe(3);
  });
  it('logRank x K = 3: the quadratic form with the covariance of the first K - 1 groups', () => {
    const r = logRank(
      [1, 2, 3, 4, 5, 6, 7, 8, 9],
      [1, 1, 1, 1, 0, 1, 1, 1, 1],
      [0, 1, 2, 0, 1, 2, 0, 1, 2],
    );
    expect(r.df).toBe(2);
    // Recompute by hand: O - E for groups 0, 1 and V solved with the generic solver.
    let oe = [0, 0];
    const V = [
      [0, 0],
      [0, 0],
    ];
    const t = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const e = [1, 1, 1, 1, 0, 1, 1, 1, 1];
    const g = [0, 1, 2, 0, 1, 2, 0, 1, 2];
    for (let i = 0; i < 9; i++) {
      if (!e[i]) continue;
      const risk = [0, 1, 2].map((k) => t.filter((x, j) => x >= t[i]! && g[j] === k).length);
      const n = risk[0]! + risk[1]! + risk[2]!;
      oe = oe.map((v, k) => v + (g[i] === k ? 1 : 0) - risk[k]! / n);
      for (let a = 0; a < 2; a++)
        for (let b = 0; b < 2; b++)
          V[a]![b]! += (risk[a]! / n) * ((a === b ? 1 : 0) - risk[b]! / n);
    }
    const x = solve(V, oe)!;
    near(r.statistic, oe[0]! * x[0]! + oe[1]! * x[1]!, 12);
  });
  it('logRank x boundary: O = E gives statistic 0 and p = 1', () => {
    const r = logRank([1, 2, 1, 2], [1, 1, 1, 1], [0, 0, 1, 1]);
    expect(r.statistic).toBe(0);
    expect(r.p).toBe(1);
  });
  it('logRank x not estimable: one group, no events, a singular covariance', () => {
    expect(logRank([1, 2], [1, 0], [0, 0])).toMatchObject({ status: 'one-group', statistic: null });
    expect(logRank([1, 2], [0, 0], [0, 1])).toMatchObject({
      status: 'no-events',
      statistic: null,
      p: null,
    });
    // Group 1 leaves before the first event: never at risk at an event time.
    expect(logRank([5, 6, 1, 2], [1, 1, 0, 0], [0, 0, 1, 1])).toMatchObject({ status: 'singular' });
    expect(logRank([], [], [])).toMatchObject({ status: 'one-group', strata: 0 });
  });
  it('solve x singular: a zero pivot is null, not NaN', () => {
    expect(
      solve(
        [
          [1, 2],
          [2, 4],
        ],
        [1, 2],
      ),
    ).toBeNull();
    expect(solve([[0]], [1])).toBeNull();
    expect(
      solve(
        [
          [0, 1],
          [1, 0],
        ],
        [2, 3],
      ),
    ).toEqual([3, 2]);
  });
});

describe('coxph: hand-worked score and information at beta = 0', () => {
  // Same data, x = 1 for B. At beta = 0 every weight is 1:
  //  U(0) = sum over deaths of (x - mean x of the risk set):
  //    t=2: 0 - 3/6; t=3: 1 - 3/5; t=4: (0 + 1) - 2 * 2/4; t=6: 1 - 1  => -0.1 (= O_B - E_B)
  //  Breslow I(0) = sum d * var: 1*(1/4) + 1*(6/25) + 2*(1/4) + 0 = 0.99
  //  Efron at t=4 (d 2, one death in each group): j=0 var 1/4; j=1: risk 4 - 2/2 = 3,
  //    mean (2 - 1/2)/3 = 1/2, E[x^2] (2 - 1/2)/3 = 1/2, var 1/4 => also 0.5 here, so 0.99.
  const T = [2, 4, 5, 3, 4, 6];
  const E = [1, 1, 0, 1, 1, 1];
  const X = [0, 0, 0, 1, 1, 1];
  it('cox x regular: score test = U^2 / I at 0, both tie methods', () => {
    for (const ties of ['breslow', 'efron'] as const) {
      const c = coxph(T, E, X, { ties });
      near(c.score!.statistic, 0.01 / 0.99, 14);
      expect(c.status).toBe('ok');
    }
  });
  it('cox x regular: the score test p is the chi-square upper tail on 1 df (= 2 P(Z > sqrt X2))', () => {
    for (const ties of ['breslow', 'efron'] as const) {
      const c = coxph(T, E, X, { ties });
      expect(c.score!.p).toBe(chiSquareSf(c.score!.statistic, 1));
      near(c.score!.p, 2 * normalSf(Math.sqrt(0.01 / 0.99)), 14);
    }
  });
  it('cox x ties: Efron and Breslow differ when ties have unequal covariates', () => {
    // Three tied deaths at t = 4 with x = 0, 1, 1.
    const t = [4, 4, 4, 5, 6, 7, 2];
    const e = [1, 1, 1, 0, 1, 1, 1];
    const x = [0, 1, 1, 0, 1, 0, 1];
    const b = coxph(t, e, x, { ties: 'breslow' });
    const f = coxph(t, e, x, { ties: 'efron' });
    expect(Math.abs(b.beta! - f.beta!)).toBeGreaterThan(1e-3);
    // log L at 0, Breslow: sum over death times of -d ln(n): t2: -ln 7; t4: -3 ln 6; t6: -ln 2; t7: -ln 1
    near(b.logLik0, -Math.log(7) - 3 * Math.log(6) - Math.log(2), 13);
    // Efron at 0, t4: -(ln 6 + ln(6 - 1) + ln(6 - 2))
    near(f.logLik0, -Math.log(7) - Math.log(6) - Math.log(5) - Math.log(4) - Math.log(2), 13);
  });
  it('cox x not estimable: empty, no events, constant covariate, monotone likelihood', () => {
    const nulls = { beta: null, se: null, hr: null, lower: null, upper: null, z: null, p: null };
    expect(coxph([], [], [])).toMatchObject({ status: 'empty', ...nulls });
    expect(coxph([1, 2], [0, 0], [0, 1])).toMatchObject({ status: 'no-events', ...nulls });
    expect(coxph([1, 2, 3], [1, 1, 0], [1, 1, 1])).toMatchObject({
      status: 'constant-covariate',
      ...nulls,
    });
    // Constant within each stratum: absorbed by the strata.
    expect(
      coxph([1, 2, 3, 4], [1, 1, 1, 1], [0, 0, 1, 1], { strata: ['a', 'a', 'b', 'b'] }),
    ).toMatchObject({ status: 'constant-covariate' });
    // Group 1 has no event: beta -> -infinity. The score test still exists.
    const m = coxph([2, 3, 4, 5, 6, 7], [1, 1, 0, 1, 0, 0], [0, 0, 1, 0, 1, 1]);
    expect(m).toMatchObject({ status: 'monotone-likelihood', ...nulls });
    expect(m.score!.statistic).toBeGreaterThan(0);
    // Every death has the largest x of its risk set: beta -> +infinity.
    expect(coxph([1, 2, 3], [1, 1, 0], [5, 4, 0])).toMatchObject({ status: 'monotone-likelihood' });
    // One subject: no comparison.
    expect(coxph([5], [1], [1])).toMatchObject({ status: 'constant-covariate' });
  });
  it('cox x regular: Wald interval exp(beta +- 1.959963984540054 se), z and two-sided p', () => {
    const c = coxph([1, 2, 3, 4, 5, 6, 7, 8], [1, 1, 0, 1, 1, 1, 0, 1], [1, 0, 1, 1, 0, 0, 1, 0]);
    near(c.hr, Math.exp(c.beta!), 14);
    near(c.lower, Math.exp(c.beta! - Z * c.se!), 14);
    near(c.upper, Math.exp(c.beta! + Z * c.se!), 14);
    near(c.z, c.beta! / c.se!, 14);
    near(c.p, 2 * normalSf(Math.abs(c.z!)), 14);
    expect(c.iterations).toBeGreaterThan(0);
    expect(c.logLik!).toBeGreaterThanOrEqual(c.logLik0!);
  });
});

/** Made-up survival data from a fixed linear congruential sequence (test-only). */
function synthetic(n: number, distinct: boolean) {
  let s = 12345;
  const next = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const time: number[] = [];
  const event: (0 | 1)[] = [];
  const group: number[] = [];
  const strata: string[] = [];
  for (let i = 0; i < n; i++) {
    const g = next() < 0.5 ? 1 : 0;
    const t = -Math.log(1 - next()) * (g ? 14 : 10);
    time.push(distinct ? t : Math.ceil(t));
    event.push(next() < 0.75 ? 1 : 0);
    group.push(g);
    strata.push(next() < 0.4 ? 'S1' : 'S2');
  }
  return { time, event, group, strata };
}

describe('identities and properties', () => {
  const D = synthetic(200, true);
  const tied = synthetic(200, false);
  it('property: no ties -> Efron equals Breslow', () => {
    const b = coxph(D.time, D.event, D.group, { ties: 'breslow' });
    const e = coxph(D.time, D.event, D.group, { ties: 'efron' });
    near(e.beta, b.beta!, 12);
    near(e.se, b.se!, 12);
    near(e.logLik, b.logLik!, 10);
  });
  it('property: no ties, unstratified -> the Cox score test equals the log-rank statistic', () => {
    const c = coxph(D.time, D.event, D.group);
    near(c.score!.statistic, logRank(D.time, D.event, D.group).statistic!, 12);
  });
  it('property: swapping the groups inverts the HR and keeps p', () => {
    for (const d of [D, tied]) {
      const a = coxph(d.time, d.event, d.group, { strata: d.strata });
      const b = coxph(
        d.time,
        d.event,
        d.group.map((g) => 1 - g),
        { strata: d.strata },
      );
      near(b.hr, 1 / a.hr!, 12);
      near(b.lower, 1 / a.upper!, 12);
      near(b.p, a.p!, 12);
      near(
        logRank(
          d.time,
          d.event,
          d.group.map((g) => 1 - g),
        ).statistic,
        logRank(d.time, d.event, d.group).statistic!,
        12,
      );
    }
  });
  it('property: a monotone transformation of time changes neither log-rank nor Cox', () => {
    for (const d of [D, tied]) {
      const t2 = d.time.map((t) => Math.sqrt(t) * 3 + 1);
      near(
        logRank(t2, d.event, d.group, d.strata).statistic,
        logRank(d.time, d.event, d.group, d.strata).statistic!,
        12,
      );
      near(coxph(t2, d.event, d.group).beta, coxph(d.time, d.event, d.group).beta!, 12);
    }
  });
  it('property: a constant stratum equals no strata', () => {
    const one = tied.time.map(() => 'x');
    expect(logRank(tied.time, tied.event, tied.group, one).statistic).toBe(
      logRank(tied.time, tied.event, tied.group).statistic,
    );
    const a = coxph(tied.time, tied.event, tied.group, { strata: one });
    const b = coxph(tied.time, tied.event, tied.group);
    expect(a.beta).toBe(b.beta);
    expect(a.se).toBe(b.se);
  });
  it('property: Clopper-Pearson contains the estimate; closed forms at x = 0, x = n, x = 1 of 2', () => {
    for (const [x, n] of [
      [0, 10],
      [10, 10],
      [3, 17],
      [148, 233],
      [1, 1000],
    ] as const) {
      const c = clopperPearson(x, n);
      expect(c.lower!).toBeLessThanOrEqual(c.estimate!);
      expect(c.upper!).toBeGreaterThanOrEqual(c.estimate!);
    }
    // x = 0: upper = 1 - (alpha/2)^(1/n); x = n: lower = (alpha/2)^(1/n).
    expect(clopperPearson(0, 10)).toEqual({
      x: 0,
      n: 10,
      estimate: 0,
      lower: 0,
      upper: 1 - 0.025 ** 0.1,
    });
    expect(clopperPearson(10, 10)).toEqual({
      x: 10,
      n: 10,
      estimate: 1,
      lower: 0.025 ** 0.1,
      upper: 1,
    });
    // x = 1, n = 2: I_p(1, 2) = 1 - (1 - p)^2 = 0.025 -> p = 1 - sqrt(0.975); I_u(2, 1) = u^2 = 0.975.
    const h = clopperPearson(1, 2);
    near(h.lower, 1 - Math.sqrt(0.975), 14);
    near(h.upper, Math.sqrt(0.975), 14);
    expect(clopperPearson(0, 0)).toEqual({ x: 0, n: 0, estimate: null, lower: null, upper: null });
    // A different level.
    near(clopperPearson(0, 4, 0.9).upper, 1 - 0.05 ** 0.25, 14);
  });
  it('property: a 2 x 2 chi-square is the square of the pooled two-proportion z', () => {
    const [a, b, c, d] = [30, 20, 18, 32];
    const p1 = a / (a + c);
    const p2 = b / (b + d);
    const p = (a + b) / (a + b + c + d);
    const z = (p1 - p2) / Math.sqrt(p * (1 - p) * (1 / (a + c) + 1 / (b + d)));
    const r = chiSquareTest([
      [a, b],
      [c, d],
    ]);
    near(r.statistic, z * z, 12);
    near(r.p, 2 * normalSf(Math.abs(z)), 12);
  });
  it('level: a 90% interval uses z = 1.6448536269514722 (the 95% quantile), in KM and Cox', () => {
    const z90 = 1.6448536269514722;
    near(normalQuantile(0.95), z90, 14);
    const k = kaplanMeier([1, 3, 3, 4, 6, 8], [1, 1, 0, 1, 0, 1], { level: 0.9 });
    // t = 4: S = 4/9, gw = 1/4 (the hand-worked curve above).
    const w = (z90 * 0.5) / Math.abs(Math.log(4 / 9));
    near(k.rows[2]!.lower, (4 / 9) ** Math.exp(w), 13);
    const c = coxph([1, 2, 3, 4, 5, 6, 7, 8], [1, 1, 0, 1, 1, 1, 0, 1], [1, 0, 1, 1, 0, 0, 1, 0], {
      level: 0.9,
    });
    near(c.upper, Math.exp(c.beta! + z90 * c.se!), 13);
  });
  it('z: the 97.5% quantile constant equals normalQuantile(0.975)', () => {
    expect(Z_975).toBe(Z);
    near(normalQuantile(0.975), Z_975, 14);
  });
});

describe('two-group comparisons and Table 1 tests: hand-worked', () => {
  it('riskDifference x regular / boundary: p1 - p2 and the Wald interval', () => {
    const r = riskDifference(30, 50, 20, 50);
    const se = Math.sqrt((0.6 * 0.4) / 50 + (0.4 * 0.6) / 50);
    near(r.estimate, 0.2, 15);
    near(r.lower, 0.2 - Z * se, 14);
    near(r.upper, 0.2 + Z * se, 14);
    expect(riskDifference(0, 0, 1, 2)).toEqual({
      estimate: null,
      se: null,
      lower: null,
      upper: null,
    });
    expect(riskDifference(5, 5, 0, 5)).toEqual({ estimate: 1, se: 0, lower: 1, upper: 1 });
  });
  it('chiSquareTest x regular / boundary: statistic, df, smallest expected; empty rows dropped', () => {
    // [[10, 20], [30, 40]]: n 100, rows 30 / 70, cols 40 / 60, E = [[12, 18], [28, 42]];
    // every |O - E| is 2: chi2 = 4/12 + 4/18 + 4/28 + 4/42.
    const r = chiSquareTest([
      [10, 20],
      [30, 40],
    ]);
    near(r.statistic, 4 / 12 + 4 / 18 + 4 / 28 + 4 / 42, 14);
    expect(r).toMatchObject({ df: 1, minExpected: 12, status: 'ok' });
    const z = chiSquareTest([
      [10, 0, 20],
      [0, 0, 0],
      [30, 0, 40],
    ]);
    near(z.statistic, r.statistic!, 14);
    expect(z.df).toBe(1);
    expect(
      chiSquareTest([
        [5, 5],
        [5, 5],
      ]),
    ).toMatchObject({ statistic: 0, p: 1 });
    expect(chiSquareTest([[1, 2, 3]])).toMatchObject({ status: 'degenerate', statistic: null });
    expect(chiSquareTest([])).toMatchObject({ status: 'degenerate', df: 0 });
  });
  it('fisherExact x regular / boundary: tables no more probable than the observed one', () => {
    // [[3, 1], [1, 3]]: P(k) = C(4,k) C(4,4-k) / C(8,4) = [1, 16, 36, 16, 1] / 70; observed 16/70:
    // p = (1 + 16 + 16 + 1) / 70.
    near(
      fisherExact([
        [3, 1],
        [1, 3],
      ]).p,
      34 / 70,
      13,
    );
    near(
      fisherExact([
        [4, 0],
        [0, 4],
      ]).p,
      2 / 70,
      13,
    );
    expect(
      fisherExact([
        [0, 0],
        [0, 0],
      ]).p,
    ).toBe(1);
    // [[0, 1], [5, 4]]: P(k) = C(1, k) C(9, 5 - k) / C(10, 5) = 1/2 for k = 0 and k = 1; the
    // observed table is k = 0, both are "no more probable": p = 1. In double the two
    // probabilities differ in the last bit, so this needs the relative tolerance.
    expect(
      fisherExact([
        [0, 1],
        [5, 4],
      ]).p,
    ).toBe(1);
  });
  it('welchT x regular / boundary: t, Welch-Satterthwaite df', () => {
    // a: mean 2, var 1, n 3 -> 1/3; b: mean 5, var 20/3, n 4 -> 5/3; se^2 = 2.
    // df = 4 / ((1/3)^2 / 2 + (5/3)^2 / 3)
    const w = welchT([1, 2, 3], [2, 4, 6, 8]);
    near(w.t, -3 / Math.sqrt(2), 14);
    near(w.df, 4 / (1 / 18 + 25 / 27), 13);
    expect(w.difference).toBe(-3);
    expect(welchT([1], [1, 2])).toMatchObject({ status: 'too-few', t: null });
    expect(welchT([1, 1], [2, 2])).toMatchObject({
      status: 'zero-variance',
      t: null,
      difference: -1,
    });
  });
  it('wilcoxonRankSum x regular / ties / boundary: mid-ranks, tie and continuity corrections', () => {
    // a 1 2 3, b 4 5: W = 6, E = 3 * 6 / 2 = 9, Var = 3 * 2 / 12 * 6 = 3; z = -(3 - 0.5) / sqrt 3.
    const r = wilcoxonRankSum([1, 2, 3], [4, 5]);
    expect(r.w).toBe(6);
    near(r.z, -2.5 / Math.sqrt(3), 14);
    near(r.p, 2 * normalSf(2.5 / Math.sqrt(3)), 14);
    // a 1 2 2, b 2 3: ranks 1, (2+3+4)/3 = 3 for the 2s, 5. W = 7; ties: 3^3 - 3 = 24;
    // Var = 6/12 * (6 - 24 / 20) = 2.4; z = -(2 - 0.5) / sqrt 2.4.
    const t = wilcoxonRankSum([1, 2, 2], [2, 3]);
    expect(t.w).toBe(7);
    near(t.z, -1.5 / Math.sqrt(2.4), 14);
    // |W - E| <= 1/2: z = 0, p = 1 (scipy's convention, see the methods document).
    expect(wilcoxonRankSum([1, 4], [2, 3])).toMatchObject({ w: 5, z: 0, p: 1 });
    expect(wilcoxonRankSum([], [1])).toMatchObject({ status: 'empty' });
    expect(wilcoxonRankSum([2, 2], [2])).toMatchObject({ status: 'all-tied', w: 4 });
  });
});
