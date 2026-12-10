import { describe, expect, it } from 'vitest';
import {
  cifA,
  cifB,
  cumulativeIncidence,
  cutpointAnalysis,
  CUTPOINT_PERCENTS,
  grayTest,
  kaplanMeier,
  logRank,
  percentile,
  StatsInputError,
} from '../../src/engine/index.ts';

/**
 * Hand-worked examples and identities of the competing-risk functions and the cut-point analysis
 * (docs/statistical-methods.md §8, §9). Library references: engine-stats-cif-reference.test.ts.
 */

describe('cumulative incidence: hand-worked example', () => {
  // 1: cause 1, 2: cause 2, 3: censored, 4: cause 1 (the last subject at risk).
  const c = cumulativeIncidence([1, 2, 3, 4], [1, 2, 0, 1]);
  it('estimate, counts and delta-method se', () => {
    expect(c.rows.map((r) => [r.t, r.nRisk, r.nEvent, r.nCompeting, r.nCensor])).toEqual([
      [1, 4, 1, 0, 0],
      [2, 3, 0, 1, 0],
      [3, 2, 0, 0, 1],
      [4, 1, 1, 0, 0],
    ]);
    expect(c.rows.map((r) => r.cif)).toEqual([0.25, 0.25, 0.25, 0.75]);
    // Var F(1) = S(0)^2 d1 (n - d1) / n^3 = 3 / 64; nothing changes F after it until t = 4.
    for (const r of c.rows.slice(0, 3)) expect(r.se).toBeCloseTo(Math.sqrt(3) / 8, 15);
    // At t = 4 every subject at risk has the event: the variance is 0 * infinity.
    expect(c.rows[3]!.se).toBeNull();
    expect(c.rows[3]!.lower).toBeNull();
    expect([c.events, c.competing, c.cause]).toEqual([2, 1, 1]);
  });
  it('the interval is F^exp(+-z se / (F |ln F|))', () => {
    const r = c.rows[0]!;
    const w = (1.959963984540054 * r.se!) / (0.25 * Math.abs(Math.log(0.25)));
    expect(r.lower).toBeCloseTo(0.25 ** Math.exp(w), 15);
    expect(r.upper).toBeCloseTo(0.25 ** Math.exp(-w), 15);
    expect(r.lower!).toBeLessThan(0.25);
    expect(r.upper!).toBeGreaterThan(0.25);
  });
  it('the cause of interest can be any positive code', () => {
    const c2 = cumulativeIncidence([1, 2, 3, 4], [1, 2, 0, 1], { cause: 2 });
    expect(c2.rows.map((r) => r.cif)).toEqual([0, 0.25, 0.25, 0.25]);
    expect(c2.rows[0]!.lower).toBeNull(); // F = 0
  });
});

describe('cumulative incidence: identities', () => {
  const time = [3, 5, 5, 8, 8, 8, 12, 12, 15, 20, 20, 21, 25, 30];
  const status = [1, 2, 0, 1, 2, 1, 0, 3, 1, 2, 0, 1, 0, 2];
  it('the incidences of all causes and the all-cause Kaplan-Meier add up to 1', () => {
    const km = kaplanMeier(
      time,
      status.map((s) => (s > 0 ? 1 : 0)),
    );
    const f = [1, 2, 3].map((k) => cumulativeIncidence(time, status, { cause: k }).rows);
    km.rows.forEach((r, i) => {
      expect(f[0]![i]!.cif + f[1]![i]!.cif + f[2]![i]!.cif + r.surv).toBeCloseTo(1, 14);
    });
  });
  it('without competing events: F = 1 - KM and the se is Greenwood', () => {
    const t = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const e = [1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 0, 1] as const;
    const km = kaplanMeier(t, [...e]);
    cumulativeIncidence(t, [...e]).rows.forEach((r, i) => {
      expect(r.cif).toBeCloseTo(1 - km.rows[i]!.surv, 15);
      if (km.rows[i]!.se !== null) expect(r.se).toBeCloseTo(km.rows[i]!.se!, 15);
    });
  });
  it('invariant under a monotone change of the time scale', () => {
    const a = cumulativeIncidence(time, status).rows;
    const b = cumulativeIncidence(
      time.map((t) => t * t + 1),
      status,
    ).rows;
    expect(b.map((r) => [r.cif, r.se])).toEqual(a.map((r) => [r.cif, r.se]));
  });
  it('rejects bad status codes and causes', () => {
    expect(() => cumulativeIncidence([1, 2], [1, -1])).toThrow(StatsInputError);
    expect(() => cumulativeIncidence([1, 2], [1, 1.5])).toThrow(StatsInputError);
    expect(() => cumulativeIncidence([1, 2], [1, 0], { cause: 0 })).toThrow(StatsInputError);
    expect(() => cumulativeIncidence([1, 2], [1])).toThrow(StatsInputError);
  });
});

describe("Gray's test", () => {
  // Three groups, censoring, ties across causes and groups, two strata.
  const time: number[] = [];
  const status: number[] = [];
  const group: number[] = [];
  const strata: string[] = [];
  for (let i = 0; i < 90; i++) {
    time.push([3, 5, 5, 8, 12, 12, 20, 26][i % 8]! + (i % 7 === 0 ? 2 : 0));
    status.push([1, 2, 0, 1, 1, 2, 0, 1, 2, 1, 0][i % 11]!);
    group.push(i % 3);
    strata.push(i % 2 === 0 ? 'A' : 'B');
  }

  it('without censoring, before any group runs out: the score is the log-rank O - E with competing events kept at risk', () => {
    // Every group's last subject has the event of interest at the same, last time.
    const t = [1, 2, 2, 3, 4, 5, 6, 9, 1, 3, 3, 4, 6, 7, 8, 9, 2, 2, 4, 5, 5, 7, 8, 9];
    const s = [1, 2, 1, 1, 2, 1, 2, 1, 2, 1, 2, 1, 1, 2, 1, 1, 1, 2, 2, 1, 2, 1, 1, 1];
    const g = t.map((_, i) => Math.floor(i / 8));
    const gray = grayTest(t, s, g);
    const lr = logRank(
      t.map((x, i) => (s[i] === 2 ? 1e9 : x)),
      s.map((x) => (x === 1 ? 1 : 0)),
      g,
    );
    gray.score!.forEach((z, k) => {
      const o = lr.groups[k]!;
      expect(z).toBeCloseTo(o.observed - o.expected, 12);
    });
  });
  it('the scores add up to 0; the statistic has K - 1 degrees of freedom', () => {
    const r = grayTest(time, status, group);
    expect(r.status).toBe('ok');
    expect(r.df).toBe(2);
    expect(r.score!.reduce((a, b) => a + b, 0)).toBeCloseTo(0, 12);
    expect(r.groups.map((x) => x.n)).toEqual([30, 30, 30]);
    expect(r.p).toBeGreaterThan(0);
    expect(r.p).toBeLessThanOrEqual(1);
  });
  it('hand-worked: two groups, six subjects, one competing event, one censoring', () => {
    // Group 0: cause 1 at 1, cause 2 at 3, cause 1 at 5; group 1: cause 1 at 2 and 4, censored at 6.
    // R (group 0, 1) and dGamma at the cause-1 times 1, 2, 4, 5: (3, 3) 1/6; (2, 3) 1/5;
    // (2, 2) 1/4; (2, 1) 1/3. z0 = 1/2 - 2/5 - 1/2 + 1/3 = -1/15.
    // h_r = 3 throughout, so d = [[3/2, -3/2], [-3/2, 3/2]]; dF0 = 1/6 at each cause-1 time.
    // sigma_00 = 997837/4147200 (t = 1: a = 193/160, -407/240) + 1/4 (t = 2) + 49/144 (t = 3,
    // b = -7/4, dF2 = 1/3) + 25/144 (t = 4: a = 5/4, -5/4) + 1/4 (t = 5) = 5202637/4147200.
    // X^2 = (1/225) / sigma_00 = 18432/5202637.
    const time6 = [1, 2, 3, 4, 5, 6];
    const status6 = [1, 1, 2, 1, 1, 0];
    const r = grayTest(time6, status6, [0, 1, 0, 1, 0, 1]);
    expect(r.score![0]).toBeCloseTo(-1 / 15, 14);
    expect(r.statistic).toBeCloseTo(18432 / 5202637, 14);
    expect(r.groups).toEqual([
      { group: 0, n: 3, events: 2, competing: 1 },
      { group: 1, n: 3, events: 2, competing: 0 },
    ]);
    // the other group left out: the same statistic
    expect(grayTest(time6, status6, [1, 0, 1, 0, 1, 0]).statistic).toBeCloseTo(18432 / 5202637, 14);
  });
  it('does not depend on the labels of the groups or on which group is left out', () => {
    const a = grayTest(time, status, group);
    const b = grayTest(
      time,
      status,
      group.map((g) => ['z', 'y', 'x'][g]!),
    );
    expect(b.statistic).toBeCloseTo(a.statistic!, 10);
    expect(b.score).toEqual([...a.score!].reverse().map((v) => expect.closeTo(v, 12)));
    const s1 = grayTest(time, status, group, { strata });
    const s2 = grayTest(
      time,
      status,
      group.map((g) => (g + 1) % 3),
      { strata },
    );
    expect(s2.statistic).toBeCloseTo(s1.statistic!, 10);
  });
  it('invariant under a monotone change of the time scale', () => {
    const a = grayTest(time, status, group, { strata });
    const b = grayTest(
      time.map((t) => Math.log(t + 1)),
      status,
      group,
      { strata },
    );
    expect(b.statistic).toBe(a.statistic);
  });
  it('a constant stratum is no stratum; strata sum scores before the quadratic form', () => {
    const a = grayTest(time, status, group);
    const b = grayTest(time, status, group, { strata: time.map(() => 's') });
    expect(b.statistic).toBe(a.statistic);
    const s = grayTest(time, status, group, { strata });
    const parts = ['A', 'B'].map((x) => {
      const idx = strata.map((v, i) => (v === x ? i : -1)).filter((i) => i >= 0);
      return grayTest(
        idx.map((i) => time[i]!),
        idx.map((i) => status[i]!),
        idx.map((i) => group[i]!),
      );
    });
    s.score!.forEach((z, k) =>
      expect(z).toBeCloseTo(parts[0]!.score![k]! + parts[1]!.score![k]!, 12),
    );
    expect(s.strata).toBe(2);
  });
  it('the cause of interest can be any code', () => {
    const r = grayTest(time, status, group, { cause: 2 });
    expect(r.status).toBe('ok');
    expect(r.groups.map((g) => g.events)).toEqual(
      [0, 1, 2].map((k) => status.filter((s, i) => s === 2 && group[i] === k).length),
    );
  });
  it('statuses: one group, no events of the cause', () => {
    expect(grayTest([1, 2, 3], [1, 2, 0], [0, 0, 0]).status).toBe('one-group');
    const none = grayTest([1, 2, 3, 4], [2, 0, 2, 0], [0, 1, 0, 1]);
    expect(none.status).toBe('no-events');
    expect([none.statistic, none.p, none.score]).toEqual([null, null, null]);
    expect(grayTest([], [], []).status).toBe('one-group');
  });
  it('a group that runs out of subjects early takes no part after its last time', () => {
    // Group 0 (cause 1 at 1, cause 2 at 2) is empty after t = 2. Only t = 1 counts: R = h = (2, 6),
    // z0 = 1 - 2/8 = 3/4; d = (3/2, -3/2), no later hazard for group 0 (C = 0), dF0 = 1/8:
    // sigma_00 = (9/4 / 2 + 9/4 / 6) / 8 = 3/16, X^2 = (9/16) / (3/16) = 3 (cmprsk: 3).
    const r = grayTest(
      [1, 2, 3, 4, 5, 6, 7, 8],
      [1, 2, 1, 1, 2, 1, 1, 0],
      [0, 0, 1, 1, 1, 1, 1, 1],
    );
    expect(r.status).toBe('ok');
    expect(r.score![0]).toBeCloseTo(0.75, 14);
    expect(r.statistic).toBeCloseTo(3, 13);
  });
});

describe("Gray's test: a quadratic form below 0", () => {
  it('is reported as negative-statistic with p = 1, as cmprsk does (cmprsk: -1.85647788983709)', () => {
    // Six subjects, three groups, ties at t = 2; a tie factor is below 0 and the covariance
    // estimate is not positive definite.
    const r = grayTest([1, 2, 2, 1, 2, 1], [2, 1, 1, 1, 1, 0], [1, 0, 2, 0, 2, 1]);
    expect(r.status).toBe('negative-statistic');
    expect(r.statistic).toBeCloseTo(-1.85647788983709, 12);
    expect(r.p).toBe(1);
  });
});

describe('CIF-A and CIF-B coding (hand-written ADTTE and ADSL)', () => {
  const arm = 'KVR-3318 + Chemotherapy + Biologic';
  const ctl = 'Chemotherapy + Biologic';
  const rec = (id: string, p: string, aval: number, cnsr: number, ev: string, trtp = arm) => ({
    USUBJID: id,
    PARAMCD: p,
    AVAL: aval,
    CNSR: cnsr,
    EVNTDESC: ev,
    TRTP: trtp,
  });
  const adtte = [
    rec('A', 'PFS', 100, 0, 'DISEASE PROGRESSION'),
    rec('B', 'PFS', 120, 0, 'DEATH', ctl),
    rec('C', 'PFS', 90, 1, 'LAST ADEQUATE ASSESSMENT', ctl),
    rec('A', 'OS', 300, 0, 'DEATH'),
    rec('B', 'OS', 120, 0, 'DEATH', ctl),
    rec('C', 'OS', 400, 1, 'LAST KNOWN ALIVE', ctl),
    rec('D', 'OS', 50, 0, 'DEATH'),
    rec('A', 'DOR', 10, 0, 'DISEASE PROGRESSION'),
  ];
  const adsl = [
    { USUBJID: 'A', DTHCAUS: 'PROGRESSIVE DISEASE' },
    { USUBJID: 'B', DTHCAUS: 'ADVERSE EVENT' },
    { USUBJID: 'C', DTHCAUS: null },
    { USUBJID: 'D', DTHCAUS: 'OTHER' },
  ];
  it('CIF-A: progression 1, death 2, censoring 0, from PFS only', () => {
    expect(cifA(adtte)).toEqual({
      usubjid: ['A', 'B', 'C'],
      time: [100, 120, 90],
      status: [1, 2, 0],
      arm: [1, 0, 0],
    });
  });
  it('CIF-B: the chosen cause of death 1, another cause 2, censoring 0, from OS', () => {
    expect(cifB(adtte, adsl).status).toEqual([1, 2, 0, 2]);
    expect(cifB(adtte, adsl, 'ADVERSE EVENT').status).toEqual([2, 1, 0, 2]);
    expect(cifB(adtte, adsl, 'OTHER')).toEqual({
      usubjid: ['A', 'B', 'C', 'D'],
      time: [300, 120, 400, 50],
      status: [2, 2, 0, 1],
      arm: [1, 0, 0, 1],
    });
  });
  it('refuses a PFS event that is neither, a death without a cause, an unknown arm', () => {
    expect(() => cifA([rec('A', 'PFS', 1, 0, 'OTHER')])).toThrow(/neither/);
    expect(() => cifB([rec('C', 'OS', 1, 0, 'DEATH')], adsl)).toThrow(/without a cause/);
    expect(() => cifA([rec('A', 'PFS', 1, 1, 'X', 'Placebo')])).toThrow(/arm/);
  });
});

describe('cut-point analysis', () => {
  it('percentile: the ceil(P n / 100)-th smallest value', () => {
    const v = [5, 1, 4, 2, 3, 9, 8, 7, 6, 10];
    expect(percentile(v, 20)).toBe(2);
    expect(percentile(v, 25)).toBe(3); // ceil(2.5) = 3
    expect(percentile(v, 50)).toBe(5);
    expect(percentile(v, 55)).toBe(6); // ceil(5.5) = 6
    expect(percentile(v, 100)).toBe(10);
    expect(percentile([], 50)).toBeNull();
    // 0.55 * 20 is 11.000000000000002 in doubles; the rank stays 11
    const w = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(percentile(w, 55)).toBe(11);
    expect(() => percentile(v, 0)).toThrow(StatsInputError);
    expect(() => percentile(v, 12.5)).toThrow(StatsInputError);
  });
  it('the slider percentiles are 20, 25, ..., 80', () => {
    expect(CUTPOINT_PERCENTS).toEqual([20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80]);
  });
  it('high is >= the cut, low is below it; ties at the cut go high', () => {
    const value = [1, 2, 2, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const time = value.map((_, i) => 10 + ((i * 7) % 11));
    const event = value.map((_, i) => (i % 3 === 0 ? 0 : 1)) as (0 | 1)[];
    const arm = value.map((_, i) => (i % 2) as 0 | 1);
    const [r] = cutpointAnalysis(value, time, event, arm, [20]);
    expect(r!.cut).toBe(2); // ceil(0.2 * 12) = 3rd smallest
    expect([r!.high.n, r!.low.n]).toEqual([11, 1]);
    expect(r!.high.n1 + r!.high.n0).toBe(11);
  });
});

describe('cut-point analysis: sides that cannot be compared', () => {
  // Many subjects share the smallest value: the P20 cut is that value and the low side is empty.
  const value = [10, 10, 10, 10, 10, 10, 20, 30, 40, 50];
  const time = [5, 8, 3, 9, 4, 7, 6, 2, 10, 1];
  const event = [1, 0, 1, 1, 0, 1, 1, 0, 1, 1] as (0 | 1)[];
  const arm = [0, 1, 0, 1, 0, 1, 0, 1, 0, 1] as (0 | 1)[];
  it('an empty side: status empty, statuses of the fits, no interaction, nothing thrown', () => {
    const [r] = cutpointAnalysis(value, time, event, arm, [20]);
    expect(r!.cut).toBe(10);
    expect(r!.low).toMatchObject({ status: 'empty', n: 0, events: 0 });
    expect(r!.low.cox.status).toBe('empty');
    expect(r!.low.logRank.status).toBe('one-group');
    expect(r!.high.status).toBe('ok');
    expect(r!.interaction).toBeNull();
  });
  it('a side with one arm only, and a side without events', () => {
    const [oneArm] = cutpointAnalysis(
      [1, 2, 3, 3, 3, 3],
      [1, 2, 3, 4, 5, 6],
      [1, 1, 1, 0, 1, 1],
      [1, 1, 0, 1, 0, 1],
      [50],
    );
    expect(oneArm!.low).toMatchObject({ status: 'one-arm', n: 2, n1: 2 });
    const [quiet] = cutpointAnalysis(
      [1, 2, 3, 4, 5, 6],
      [1, 2, 3, 4, 5, 6],
      [0, 0, 1, 1, 1, 1],
      [0, 1, 0, 1, 0, 1],
      [50],
    );
    expect(quiet!.low).toMatchObject({ status: 'no-events', n: 2 });
    expect(quiet!.low.cox.status).toBe('no-events');
    expect(quiet!.interaction).toBeNull();
  });
  it('all values equal: every cut leaves the low side empty', () => {
    for (const r of cutpointAnalysis([7, 7, 7, 7], [1, 2, 3, 4], [1, 1, 0, 1], [0, 1, 0, 1]))
      expect(r.low.status).toBe('empty');
  });
});
