import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  betaInc,
  betaIncInv,
  chiSquareSf,
  chiSquareTest,
  clopperPearson,
  coxph,
  fisherExact,
  kaplanMeier,
  kmMedian,
  logRank,
  normalCdf,
  normalQuantile,
  normalSf,
  riskDifference,
  tCdf,
  tSf,
  welchT,
  wilcoxonRankSum,
  type Ties,
} from '../../src/engine/index.ts';
import { buildInputs, type ReferenceInputs } from '../lib/reference-inputs.ts';

/**
 * The statistics core against reference values computed by established libraries
 * (scripts/reference/reference.py: lifelines, statsmodels, scipy, mpmath) on synthetic inputs
 * (scripts/reference/inputs.json). Tolerances (relative): KM, test statistics, p-values and the
 * distribution functions 1e-9; Cox beta and se 1e-6 (the fitters stop at different points).
 * Where the libraries follow another convention than the engine, the test says which and why.
 */
const DIR = new URL('../reference/', import.meta.url);
const RAW = readFileSync(new URL('inputs.json', DIR));
const IN = JSON.parse(RAW.toString()) as ReferenceInputs;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const EX = JSON.parse(readFileSync(new URL('expected.json', DIR), 'utf8')) as any;

const TOL = 1e-9;
const COX_TOL = 1e-6;
const rel = (a: number, b: number) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-300);
/** Relative error, asserted under `tol`; returned so each block can report its maximum. */
function close(a: number | null, b: number | null, tol: number, what: string): number {
  if (a === null || b === null) throw new Error(`${what}: ${a} vs ${b}`);
  const r = rel(a, b);
  if (!(r <= tol)) throw new Error(`${what}: ${a} vs ${b} (relative ${r})`);
  return r;
}
const sub = <T>(a: readonly T[], idx: readonly number[]) => idx.map((i) => a[i]!);

describe('reference files', () => {
  it('inputs.json is what the pipeline produces now (rerun make-inputs.ts and reference.py if not)', () => {
    expect(JSON.parse(JSON.stringify(buildInputs()))).toEqual(IN);
  });
  it('expected.json was computed from this inputs.json with the pinned library versions', () => {
    expect(EX.inputsSha256).toBe(createHash('sha256').update(RAW).digest('hex'));
    expect(EX.versions).toMatchObject({
      lifelines: '0.30.3',
      statsmodels: '0.15.0',
      scipy: '1.18.1',
      mpmath: '1.3.0',
    });
    expect(EX.survival.length).toBe(IN.survival.length);
  });
});

describe('Kaplan-Meier against lifelines (S, counts, log-log interval) and statsmodels (Greenwood se)', () => {
  it('every curve of every dataset, per group and pooled', () => {
    let worst = 0;
    let curves = 0;
    IN.survival.forEach((d, k) => {
      const ex = EX.survival[k];
      for (const g of Object.keys(ex.km)) {
        const idx = d.time.map((_, i) => i).filter((i) => g === 'all' || d.group[i] === +g);
        const km = kaplanMeier(sub(d.time, idx), sub(d.event, idx));
        const ref = ex.km[g];
        curves++;
        expect(km.rows.map((r) => [r.t, r.nRisk, r.nEvent, r.nCensor])).toEqual(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ref.rows.map((r: any) => [r.t, r.nRisk, r.nEvent, r.nCensor]),
        );
        km.rows.forEach((r, j) => {
          const q = ref.rows[j];
          worst = Math.max(worst, close(r.surv, q.surv, TOL, `${d.id}/${g} S(${r.t})`));
          if (r.lower === null) {
            // The engine leaves the interval undefined at S = 1 and S = 0; lifelines writes the
            // degenerate [S, S] there.
            expect(r.surv === 1 || r.surv === 0).toBe(true);
            expect([q.lower, q.upper]).toEqual([r.surv, r.surv]);
          } else {
            worst = Math.max(worst, close(r.lower, q.lower, TOL, `${d.id}/${g} lower(${r.t})`));
            worst = Math.max(worst, close(r.upper, q.upper, TOL, `${d.id}/${g} upper(${r.t})`));
          }
        });
        for (const q of ref.greenwood_statsmodels ?? []) {
          const r = km.rows.find((x) => x.t === q.t)!;
          if (q.se === null) expect(r.se).toBeNull();
          else if (q.se === 0) expect(r.se).toBe(0);
          else worst = Math.max(worst, close(r.se, q.se, TOL, `${d.id}/${g} se(${q.t})`));
        }
      }
    });
    expect(curves).toBeGreaterThan(40);
    expect(worst).toBeLessThan(TOL);
  });

  it('medians: equal to lifelines and statsmodels except where S(t) is exactly 1/2 (midpoint rule)', () => {
    // Where S(t) = 0.5 exactly the engine takes the midpoint to the next event time (the rule
    // described for R survival and SAS); lifelines takes the first time with S < 0.5 or <= 0.5 depending on rounding, and
    // statsmodels the first with S < 0.5. Those cases are listed here and checked by hand in
    // engine-stats-hand.test.ts.
    const midpoint = new Set(['hand-n2/all', 'hand-event-censor-tie/0']);
    let checked = 0;
    IN.survival.forEach((d, k) => {
      const ex = EX.survival[k];
      for (const g of Object.keys(ex.km)) {
        const idx = d.time.map((_, i) => i).filter((i) => g === 'all' || d.group[i] === +g);
        const m = kmMedian(kaplanMeier(sub(d.time, idx), sub(d.event, idx)));
        const ref = ex.km[g];
        if (midpoint.has(`${d.id}/${g}`)) {
          expect(m.t).not.toBe(ref.median_lifelines);
          continue;
        }
        expect(m.t, `${d.id}/${g}`).toBe(ref.median_lifelines);
        if (ref.median_statsmodels !== undefined) expect(m.t).toBe(ref.median_statsmodels);
        checked++;
      }
    });
    expect(checked).toBeGreaterThanOrEqual(39);
  });

  it('Brookmeyer-Crowley interval: equal to both libraries where the band is defined', () => {
    // Difference in convention: where the curve drops to 0 the band is undefined; the engine
    // reports that limit as not reached (null), lifelines and statsmodels report
    // the time where S reaches 0 (statsmodels: nothing when no earlier time qualifies).
    let same = 0;
    let differ = 0;
    IN.survival.forEach((d, k) => {
      const ex = EX.survival[k];
      for (const g of Object.keys(ex.km)) {
        const ref = ex.km[g];
        if (!ref.median_ci_lifelines) continue;
        const idx = d.time.map((_, i) => i).filter((i) => g === 'all' || d.group[i] === +g);
        const km = kaplanMeier(sub(d.time, idx), sub(d.event, idx));
        const m = kmMedian(km);
        const zeroAt = km.rows.find((r) => r.surv === 0)?.t ?? null;
        for (const [j, mine] of [m.lower, m.upper].entries()) {
          const lib = ref.median_ci_lifelines[j];
          const sm = ref.median_ci_statsmodels[j];
          if (mine === lib) {
            same++;
            if (sm !== null) expect(mine).toBe(sm);
          } else {
            differ++;
            expect(mine).toBeNull();
            expect(lib).toBe(zeroAt);
          }
        }
      }
    });
    expect(same).toBeGreaterThanOrEqual(59);
    expect(differ).toBeLessThan(20);
  });
});

describe('log-rank against statsmodels survdiff (unstratified, stratified) and lifelines', () => {
  it('statistic and p, K = 2 and K = 3', () => {
    let worst = 0;
    let n = 0;
    IN.survival.forEach((d, k) => {
      const ex = EX.survival[k];
      if (!ex.logrank_statsmodels) return;
      const a = logRank(d.time, d.event, d.group);
      const s = logRank(d.time, d.event, d.group, d.strata);
      worst = Math.max(
        worst,
        close(a.statistic, ex.logrank_statsmodels.statistic, TOL, `${d.id} chi2`),
        close(a.p, ex.logrank_statsmodels.p, TOL, `${d.id} p`),
        close(a.statistic, ex.logrank_lifelines.statistic, TOL, `${d.id} chi2 lifelines`),
        close(a.p, ex.logrank_lifelines.p, TOL, `${d.id} p lifelines`),
        close(s.statistic, ex.logrank_stratified_statsmodels.statistic, TOL, `${d.id} strat`),
        close(s.p, ex.logrank_stratified_statsmodels.p, TOL, `${d.id} strat p`),
      );
      expect(a.df).toBe(new Set(d.group).size - 1);
      n++;
    });
    expect(n).toBeGreaterThanOrEqual(13);
    expect(worst).toBeLessThan(TOL);
  });
});

describe('Cox against statsmodels PHReg (Efron, Breslow, strata) and lifelines (Efron)', () => {
  const CASES: [string, Ties, boolean][] = [
    ['efron', 'efron', false],
    ['breslow', 'breslow', false],
    ['efron_strata', 'efron', true],
    ['breslow_strata', 'breslow', true],
  ];
  it('beta, se (1e-6), log likelihoods and the score test (1e-9)', () => {
    let worst = 0;
    let n = 0;
    IN.survival.forEach((d, k) => {
      const ex = EX.survival[k];
      if (!ex.cox) return;
      for (const [key, ties, strat] of CASES) {
        const c = coxph(d.time, d.event, d.group, { ties, strata: strat ? d.strata : undefined });
        const r = ex.cox[key];
        expect(c.status).toBe('ok');
        worst = Math.max(
          worst,
          close(c.beta, r.beta, COX_TOL, `${d.id} ${key} beta`),
          close(c.se, r.se, COX_TOL, `${d.id} ${key} se`),
        );
        close(c.logLik, r.logLik, TOL, `${d.id} ${key} loglik`);
        close(c.logLik0, r.logLik0, TOL, `${d.id} ${key} loglik0`);
        close(c.score!.statistic, r.score, TOL, `${d.id} ${key} score`);
        n++;
      }
      for (const [key, strat] of [
        ['efron_lifelines', false],
        ['efron_strata_lifelines', true],
      ] as const) {
        const c = coxph(d.time, d.event, d.group, { strata: strat ? d.strata : undefined });
        const r = ex.cox[key];
        close(c.beta, r.beta, COX_TOL, `${d.id} ${key} beta`);
        close(c.se, r.se, COX_TOL, `${d.id} ${key} se`);
        close(c.logLik, r.logLik, TOL, `${d.id} ${key} loglik`);
      }
    });
    expect(n).toBeGreaterThanOrEqual(40);
    expect(worst).toBeLessThan(COX_TOL);
  });
});

describe('proportions and Table 1 tests against statsmodels and scipy', () => {
  it('Clopper-Pearson (statsmodels beta, scipy exact)', () => {
    for (const q of EX.proportions) {
      const c = clopperPearson(q.x, q.n);
      for (const lib of [q.statsmodels, q.scipy])
        for (const [j, v] of [c.lower, c.upper].entries())
          if (lib[j] === 0 || lib[j] === 1) expect(v).toBe(lib[j]);
          else close(v, lib[j], TOL, `${q.x}/${q.n} ${j}`);
    }
  });
  it('risk difference, Wald interval (statsmodels confint_proportions_2indep)', () => {
    for (const q of EX.differences) {
      const r = riskDifference(q.x1, q.n1, q.x2, q.n2);
      close(r.estimate, q.estimate, TOL, 'estimate');
      close(r.lower, q.ci[0], TOL, 'lower');
      close(r.upper, q.ci[1], TOL, 'upper');
    }
  });
  it('Pearson chi-square without continuity correction (scipy chi2_contingency(correction=False))', () => {
    for (const q of EX.chisq) {
      const r = chiSquareTest(q.table);
      close(r.statistic, q.statistic, TOL, 'statistic');
      close(r.p, q.p, TOL, 'p');
      close(r.minExpected, q.minExpected, TOL, 'min expected');
      expect(r.df).toBe(q.df);
    }
  });
  it('Fisher two-sided (scipy fisher_exact)', () => {
    for (const q of EX.fisher) close(fisherExact(q.table).p, q.p, TOL, JSON.stringify(q.table));
  });
  it('Welch t (scipy ttest_ind(equal_var=False)) and Wilcoxon (scipy mannwhitneyu, asymptotic, continuity)', () => {
    IN.samples.forEach((s, k) => {
      const q = EX.samples[k];
      const w = welchT(s.a, s.b);
      close(w.t, q.welch.t, TOL, `${s.id} t`);
      close(w.df, q.welch.df, TOL, `${s.id} df`);
      close(w.p, q.welch.p, TOL, `${s.id} p`);
      const r = wilcoxonRankSum(s.a, s.b);
      close(r.w, q.ranksum.w, TOL, `${s.id} W`);
      close(r.p, q.ranksum.p, TOL, `${s.id} rank-sum p`);
    });
  });
});

describe('distribution functions against mpmath (50 digits)', () => {
  it('normal, chi-square, t, incomplete beta and its inverse; tails to 1e-300', () => {
    const D = EX.dist;
    const worst: Record<string, number> = {};
    const at = (k: string, a: number, b: number) => {
      worst[k] = Math.max(worst[k] ?? 0, b === 0 ? Math.abs(a) : close(a, b, TOL, k));
    };
    for (const q of D.normal) {
      at('normal sf', normalSf(q.z), q.sf);
      at('normal cdf', normalCdf(q.z), q.cdf);
    }
    for (const q of D.normalQuantile) at('normal quantile', normalQuantile(q.p), q.z);
    for (const q of D.chisq) at('chi-square sf', chiSquareSf(q.x, q.df), q.sf);
    for (const q of D.t) {
      at('t sf', tSf(q.t, q.df), q.sf);
      at('t cdf', tCdf(q.t, q.df), q.cdf);
    }
    for (const q of D.beta) {
      const [i, c] = betaInc(q.x, q.a, q.b);
      at('beta', i, q.i);
      at('beta complement', c, q.c);
    }
    for (const q of D.betaInv) at('beta inverse', betaIncInv(q.p, q.a, q.b), q.x);
    for (const v of Object.values(worst)) expect(v).toBeLessThan(TOL);
    // The brief's tail requirement: p near 1e-12 to 1e-6 relative, met with margin.
    expect(D.normal.some((q: { sf: number }) => q.sf < 1e-12)).toBe(true);
  });
});
