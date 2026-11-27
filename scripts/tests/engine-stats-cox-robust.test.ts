import { describe, expect, it } from 'vitest';
import { chiSquareSf, coxph, type Cox } from '../../src/engine/index.ts';

/**
 * coxph with a continuous covariate at extreme scales: the fitted beta is a stationary point
 * whenever the status is ok, nothing is NaN or infinite, and the fit is invariant under a change
 * of scale of the covariate. The data are made-up deterministic formulas.
 */

/**
 * |U| / sqrt(I) at beta, computed independently: Efron ties, the covariate centred and divided
 * by its largest absolute deviation, exp() taken relative to the largest term of each risk set.
 */
function stationarity(t: number[], e: number[], x: number[], beta: number): number {
  const n = t.length;
  const mean = x.reduce((a, v) => a + v / n, 0);
  const m = Math.max(...x.map((v) => Math.abs(v - mean)));
  const xs = x.map((v) => (v - mean) / m);
  const g = beta * m;
  let U = 0;
  let I = 0;
  for (const tt of [...new Set(t)]) {
    const dead = t.map((_, i) => i).filter((i) => t[i] === tt && e[i] === 1);
    if (!dead.length) continue;
    const risk = t.map((_, i) => i).filter((i) => t[i]! >= tt);
    const top = Math.max(...risk.map((i) => g * xs[i]!));
    const w = (i: number) => Math.exp(g * xs[i]! - top);
    const sum = (ids: number[], f: (i: number) => number) => ids.reduce((a, i) => a + f(i), 0);
    const [r0, r1, r2] = [0, 1, 2].map((k) => sum(risk, (i) => w(i) * xs[i]! ** k));
    const [e0, e1, e2] = [0, 1, 2].map((k) => sum(dead, (i) => w(i) * xs[i]! ** k));
    U += sum(dead, (i) => xs[i]!);
    for (let j = 0; j < dead.length; j++) {
      const f = j / dead.length;
      const a0 = r0! - f * e0!;
      const mu = (r1! - f * e1!) / a0;
      U -= mu;
      I += (r2! - f * e2!) / a0 - mu * mu;
    }
  }
  return Math.abs(U) / Math.sqrt(I);
}

const NUMERIC = ['beta', 'se', 'hr', 'lower', 'upper', 'z', 'p', 'logLik', 'logLik0'] as const;

/** The contract of a fit: no NaN / Infinity anywhere; ok means a finite stationary estimate. */
function checkFit(c: Cox, t: number[], e: number[], x: number[]) {
  for (const k of NUMERIC) {
    const v = c[k];
    if (v !== null) expect(Number.isFinite(v), `${k} = ${v}`).toBe(true);
  }
  if (c.score) {
    expect(Number.isFinite(c.score.statistic)).toBe(true);
    expect(c.score.p).toBe(chiSquareSf(c.score.statistic, 1));
  }
  if (c.status === 'ok') {
    for (const k of NUMERIC) expect(c[k], k).not.toBeNull();
    expect(c.hr!).toBeGreaterThan(0);
    expect(c.lower!).toBeGreaterThan(0);
    expect(c.upper!).toBeGreaterThan(0);
    expect(stationarity(t, e, x, c.beta!)).toBeLessThanOrEqual(1e-8);
  }
  if (c.status === 'out-of-range') {
    expect([c.hr, c.lower, c.upper]).toEqual([null, null, null]);
    expect(c.z).not.toBeNull();
    if (c.beta !== null) expect(stationarity(t, e, x, c.beta)).toBeLessThanOrEqual(1e-8);
  }
}

/** n subjects dying at 1..n, larger x first; subject 10 has x just below subject 11 (nearly
 * separated: the maximum of the likelihood is at a very large beta). */
function nearSeparated(n: number, delta: number) {
  const t = Array.from({ length: n }, (_, i) => i + 1);
  const e = t.map(() => 1);
  const x = t.map((_, i) => (n - i) / n);
  x[9] = x[10]! - delta;
  return { t, e, x };
}

/** 50 subjects, every third censored, x = (17 i mod 23) / 23. */
const T50 = Array.from({ length: 50 }, (_, i) => i + 1);
const E50 = T50.map((_, i) => (i % 3 ? 1 : 0));
const X50 = T50.map((_, i) => ((i * 17) % 23) / 23);

describe('coxph: continuous covariates at extreme scales', () => {
  it('cox x not estimable: where exp() would overflow, no false convergence (ok only at a stationary point)', () => {
    for (const [n, delta] of [
      [50, 2e-16],
      [200, 1e-6],
      [2000, 1e-6],
    ] as const) {
      const { t, e, x } = nearSeparated(n, delta);
      const c = coxph(t, e, x);
      checkFit(c, t, e, x);
      // exp(beta) overflows at the maximum: never ok; the fit, where found, is a stationary point.
      expect(['out-of-range', 'not-converged']).toContain(c.status);
    }
    // n = 200: a likelihood so flat that rounding keeps the step from vanishing; the last iterate
    // is the maximum (a 60-digit root of U(beta) = 0: 2898.9268934715206).
    const { t, e, x } = nearSeparated(200, 1e-6);
    const c = coxph(t, e, x);
    expect(c.status).toBe('out-of-range');
    expect(Math.abs(c.beta! - 2898.9268934715206) / 2898.9268934715206).toBeLessThan(1e-8);
  });
  it('cox x boundary: a finite hazard ratio whose interval overflows -> out-of-range', () => {
    // beta is about 195 (exp(beta) about 6e84, a finite double) but se is about 629, so
    // exp(beta + z se) overflows and exp(beta - z se) underflows.
    const { t, e, x } = nearSeparated(20, 1e-4);
    const c = coxph(t, e, x);
    expect(c.status).toBe('out-of-range');
    expect(Number.isFinite(Math.exp(c.beta!))).toBe(true);
    expect(c.se!).toBeGreaterThan(500);
    expect(Number.isFinite(Math.exp(c.beta! + 1.96 * c.se!))).toBe(false);
    checkFit(c, t, e, x);
  });
  it('cox x boundary: beta underflows to 0 (|x| = 2^1023, a nearly null effect) -> ok, HR and interval 1', () => {
    // Pairs dying at 1..6, one with x = 2^1023 and one with x = -2^1023, so the effect is 0; the
    // first x is moved by one unit in the last place, so the true beta is about -1e-325, below the
    // smallest subnormal: the correctly rounded beta is 0 and every reported field is finite.
    const t = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6];
    const e = t.map(() => 1);
    const x = t.map((_, i) => (i % 2 ? -1 : 1) * 2 ** 1023);
    x[0] = 2 ** 1023 * (1 - 2 ** -52);
    const c = coxph(t, e, x);
    expect(c.status).toBe('ok');
    expect(c.beta === 0).toBe(true);
    expect(c.z).not.toBe(0);
    expect([c.hr, c.lower, c.upper]).toEqual([1, 1, 1]);
    for (const k of NUMERIC) expect(Number.isNaN(c[k]), k).toBe(false);
    expect(c.se!).toBeGreaterThan(0);
  });
  it('cox x boundary: Breslow log likelihood where the risk sums are rescaled (shift), against 60 digits', () => {
    // 80 deaths in tied pairs at times 1..40, x = (80 - i) / 80, subject 10 just below subject 11.
    // beta is about 85.5: the first term of the risk set is below exp(-30) and later terms exceed
    // exp(30), so the running sums are rescaled. Reference: mpmath 1.3.0 at 60 digits on the same doubles; the Breslow log partial
    // likelihood sum over event times of (sum of beta x over the deaths - d ln sum over the risk
    // set of exp(beta x)), maximised by findroot on its derivative.
    const n = 80;
    const t = Array.from({ length: n }, (_, i) => Math.floor(i / 2) + 1);
    const e = t.map(() => 1);
    const x = t.map((_, i) => (n - i) / n);
    x[9] = x[10]! - 1e-3;
    const c = coxph(t, e, x, { ties: 'breslow' });
    expect(c.status).toBe('ok');
    const beta = 85.5115759296209455408;
    const logLik = -76.9034662335306681445;
    const logLik0 = -276.093053874310415611;
    expect(Math.abs(c.beta! - beta) / beta).toBeLessThan(1e-9);
    expect(Math.abs(c.logLik! - logLik) / -logLik).toBeLessThan(1e-12);
    expect(Math.abs(c.logLik0! - logLik0) / -logLik0).toBeLessThan(1e-12);
  });
  it('cox x boundary: exp(beta) out of the double range -> out-of-range, beta and z still given', () => {
    const c = coxph(
      T50,
      E50,
      X50.map((v) => v * 1e-6),
    );
    expect(c.status).toBe('out-of-range');
    const base = coxph(T50, E50, X50);
    expect(base.status).toBe('ok');
    expect(Math.abs(c.beta! * 1e-6 - base.beta!) / Math.abs(base.beta!)).toBeLessThan(1e-9);
    expect(Math.abs(c.z! - base.z!) / Math.abs(base.z!)).toBeLessThan(1e-9);
    checkFit(
      c,
      T50,
      E50,
      X50.map((v) => v * 1e-6),
    );
  });
  it('cox x property: scale invariance from 1e-300 to 1e300 (beta / c, z, p, score unchanged)', () => {
    const base = coxph(T50, E50, X50);
    for (const c of [1e-300, 1e-170, 1e-160, 1e-100, 1e-6, 3, 1e6, 1e100, 1e154, 1e200, 1e300]) {
      const x = X50.map((v) => v * c);
      const r = coxph(T50, E50, x);
      expect(['ok', 'out-of-range']).toContain(r.status);
      expect(Math.abs(r.beta! * c - base.beta!) / Math.abs(base.beta!), `c = ${c}`).toBeLessThan(
        1e-9,
      );
      expect(Math.abs(r.z! - base.z!) / Math.abs(base.z!)).toBeLessThan(1e-9);
      expect(Math.abs(r.p! - base.p!) / base.p!).toBeLessThan(1e-9);
      expect(
        Math.abs(r.score!.statistic - base.score!.statistic) / base.score!.statistic,
      ).toBeLessThan(1e-9);
      expect(r.iterations).toBe(base.iterations);
      checkFit(r, T50, E50, x);
    }
    // Small scales are where an absolute stopping rule stops too early: 1e100 must not be a
    // one-step fit.
    expect(
      coxph(
        T50,
        E50,
        X50.map((v) => v * 1e100),
      ).iterations,
    ).toBeGreaterThan(1);
  });
  it('cox x boundary: an outlier makes the first full Newton step fall; step halving recovers it', () => {
    // 40 deaths at 1..40, x = 7i mod 5, the first to die has x = -10000, the last x = 0.
    // beta from a 50-digit root of U(beta) = 0: -0.0010830797074761276.
    const t = Array.from({ length: 40 }, (_, i) => i + 1);
    const e = t.map(() => 1);
    const x = t.map((_, i) => (i * 7) % 5);
    x[0] = -10000;
    x[39] = 0;
    const c = coxph(t, e, x);
    expect(c.status).toBe('ok');
    expect(Math.abs(c.beta! - -0.0010830797074761276) / 0.0010830797074761276).toBeLessThan(1e-9);
    checkFit(c, t, e, x);
  });
  it('cox x property: 360 seeded random continuous designs (n 5 to 200, extreme scales, outliers)', () => {
    let s = 20261127;
    const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
    const statuses: Record<string, number> = {};
    for (let k = 0; k < 360; k++) {
      const n = 5 + Math.floor(rnd() * 196);
      const scale = 10 ** Math.floor(rnd() * 601 - 300);
      const t = Array.from({ length: n }, () => 1 + Math.floor(rnd() * (k % 3 === 0 ? 8 : 1000)));
      const e = t.map(() => (rnd() < 0.7 ? 1 : 0));
      const x = t.map((tt) => {
        const v = k % 4 === 0 ? -tt / 100 + (rnd() - 0.5) * 0.01 : rnd() * 2 - 1;
        return v * scale;
      });
      if (k % 5 === 0) x[Math.floor(rnd() * n)] = (rnd() < 0.5 ? -1 : 1) * 1e4 * scale;
      const c = coxph(t, e, x, { ties: k % 2 ? 'efron' : 'breslow' });
      statuses[c.status] = (statuses[c.status] ?? 0) + 1;
      // The independent check is Efron's; the Breslow fits are checked for finiteness only.
      if (k % 2) checkFit(c, t, e, x);
      else for (const v of NUMERIC) if (c[v] !== null) expect(Number.isFinite(c[v])).toBe(true);
    }
    expect(statuses['ok']).toBeGreaterThan(150);
    expect(statuses['out-of-range']).toBeGreaterThan(50);
  });
});
