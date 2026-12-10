import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  cumulativeIncidence,
  cutpointAnalysis,
  grayTest,
  type CutSide,
} from '../../src/engine/index.ts';
import { buildCifInputs, type CifReferenceInputs } from '../lib/cif-reference-inputs.ts';

/**
 * The competing-risk and cut-point functions against reference values computed by established
 * libraries (scripts/reference/cif_reference.py: statsmodels, lifelines, numpy) on synthetic inputs
 * (scripts/reference/cif-inputs.json). Tolerances (relative), docs/statistical-methods.md §7:
 * cumulative incidence, its standard error and interval, log-rank 1e-9; Cox beta and se 1e-6.
 * Gray's test against R cmprsk (scripts/reference/cif_gray_reference.R, cif-gray-expected.json):
 * statistic and p within 1e-9 relative or 1e-12 absolute, whichever is wider. The statistics agree
 * to about 1e-14; the p-values differ more where p is small because R's chi-square tail (pchisq)
 * keeps only about 8-9 significant digits there (hand-negative-tie-factor: p = 7.05e-9, the
 * engine's value is the one that agrees with a 40-digit computation).
 */
const DIR = new URL('../reference/', import.meta.url);
const RAW = readFileSync(new URL('cif-inputs.json', DIR));
const IN = JSON.parse(RAW.toString()) as CifReferenceInputs;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const EX = JSON.parse(readFileSync(new URL('cif-expected.json', DIR), 'utf8')) as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const GRAY = JSON.parse(readFileSync(new URL('cif-gray-expected.json', DIR), 'utf8')) as any;

const TOL = 1e-9;
const COX_TOL = 1e-6;
const rel = (a: number, b: number) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-300);
function close(a: number | null, b: number | null, tol: number, what: string): number {
  if (a === null || b === null) throw new Error(`${what}: ${a} vs ${b}`);
  const r = rel(a, b);
  if (!(r <= tol)) throw new Error(`${what}: ${a} vs ${b} (relative ${r})`);
  return r;
}
const sub = <T>(a: readonly T[], idx: readonly number[]) => idx.map((i) => a[i]!);
/** Within TOL relative or 1e-12 absolute, whichever is wider; returns the relative error counted
 * against TOL (0 when the absolute bound is the one met). */
function near(a: number | null, b: number | null, what: string): number {
  if (a === null || b === null) throw new Error(`${what}: ${a} vs ${b}`);
  if (Math.abs(a - b) <= 1e-12) return Math.min(rel(a, b), TOL);
  return close(a, b, TOL, what);
}

describe('reference files', () => {
  it('cif-inputs.json is what the pipeline produces now (rerun make-cif-inputs.ts and cif_reference.py if not)', () => {
    expect(JSON.parse(JSON.stringify(buildCifInputs()))).toEqual(IN);
  });
  it('cif-expected.json was computed from this cif-inputs.json with the pinned library versions', () => {
    expect(EX.inputsSha256).toBe(createHash('sha256').update(RAW).digest('hex'));
    expect(EX.versions).toMatchObject({
      lifelines: '0.30.3',
      statsmodels: '0.15.0',
      scipy: '1.18.1',
      mpmath: '1.3.0',
      numpy: '2.5.5',
      pandas: '2.3.3',
    });
    expect(EX.cif.length).toBe(IN.cif.length);
    expect(EX.cutpoint.length).toBe(IN.cutpoint.length);
  });
});

describe('cumulative incidence against statsmodels (estimate, delta-method se) and lifelines (estimate, interval)', () => {
  it('every curve of every dataset, per group and pooled', () => {
    let worst = 0;
    let rows = 0;
    let lifelinesCurves = 0;
    IN.cif.forEach((d, k) => {
      const ex = EX.cif[k];
      expect(ex.id).toBe(d.id);
      for (const g of Object.keys(ex.curves)) {
        const idx = d.time.map((_, i) => i).filter((i) => g === 'all' || d.group[i] === +g);
        const cif = cumulativeIncidence(sub(d.time, idx), sub(d.status, idx), { cause: d.cause });
        const ref = ex.curves[g];
        expect([cif.n, cif.events, cif.competing]).toEqual([ref.n, ref.events, ref.competing]);
        if (ref.events === 0) {
          // No event of the cause: the estimate is 0 everywhere, with no interval.
          for (const r of cif.rows) expect([r.cif, r.lower, r.upper]).toEqual([0, null, null]);
          continue;
        }
        expect(cif.rows.map((r) => r.t)).toEqual(ref.statsmodels.map((r: { t: number }) => r.t));
        cif.rows.forEach((r, i) => {
          const s = ref.statsmodels[i];
          rows++;
          if (s.cif === 0) expect(r.cif).toBe(0);
          else worst = Math.max(worst, close(r.cif, s.cif, TOL, `${d.id}/${g} F(${r.t})`));
          if (s.se === null) expect(r.se, `${d.id}/${g} se(${r.t})`).toBeNull();
          else if (s.se === 0) expect(r.se).toBe(0);
          else worst = Math.max(worst, close(r.se, s.se, TOL, `${d.id}/${g} se(${r.t})`));
        });
        if (ref.lifelines) {
          lifelinesCurves++;
          cif.rows.forEach((r, i) => {
            const l = ref.lifelines[i];
            expect(l.t).toBe(r.t);
            if (l.cif === 0) expect(r.cif).toBe(0);
            else close(r.cif, l.cif, TOL, `${d.id}/${g} lifelines F(${r.t})`);
            // lifelines writes an interval where F = 1 or the variance is 0 * inf (NaN there);
            // the engine leaves it null (docs/statistical-methods.md §8.1).
            if (r.lower === null) return;
            worst = Math.max(worst, close(r.lower, l.lower, TOL, `${d.id}/${g} lower(${r.t})`));
            worst = Math.max(worst, close(r.upper, l.upper, TOL, `${d.id}/${g} upper(${r.t})`));
          });
        }
      }
    });
    expect(rows).toBeGreaterThan(5000);
    expect(lifelinesCurves).toBeGreaterThan(10);
    expect(worst).toBeLessThanOrEqual(TOL);
  });

  it('the interval is null exactly where F is 0 or 1 or the se is null', () => {
    for (const d of IN.cif) {
      for (const r of cumulativeIncidence(d.time, d.status, { cause: d.cause }).rows) {
        const defined = r.se !== null && r.cif > 0 && r.cif < 1;
        expect(r.lower === null, `${d.id} t=${r.t}`).toBe(!defined);
      }
    }
  });
});

describe("Gray's test against R cmprsk (cuminc)", () => {
  it('cif-gray-expected.json was computed from this cif-inputs.json with the pinned versions', () => {
    expect(GRAY.inputsSha256).toBe(createHash('sha256').update(RAW).digest('hex'));
    expect(GRAY.versions).toEqual({ R: '4.6.2', cmprsk: '2.2.12', jsonlite: '2.0.0' });
    expect(GRAY.gray.map((g: { id: string }) => g.id)).toEqual(IN.cif.map((d) => d.id));
  });
  it('every dataset, unstratified and stratified: statistic, df and p', () => {
    let worst = 0;
    let tests = 0;
    IN.cif.forEach((d, k) => {
      for (const kind of ['unstratified', 'stratified'] as const) {
        const ref = GRAY.gray[k][kind];
        const r = grayTest(d.time, d.status, d.group, {
          cause: d.cause,
          ...(kind === 'stratified' ? { strata: d.strata } : {}),
        });
        if (ref === null) {
          // no event of the cause: cmprsk gives no test
          expect(r.status, `${d.id} ${kind}`).toBe('no-events');
          continue;
        }
        tests++;
        expect(r.status, `${d.id} ${kind}`).toBe(ref.status);
        expect(r.df).toBe(ref.df);
        if (ref.status === 'singular') {
          expect([r.statistic, r.p]).toEqual([null, null]);
          continue;
        }
        worst = Math.max(worst, near(r.statistic, ref.statistic, `${d.id} ${kind} statistic`));
        worst = Math.max(worst, near(r.p, ref.p, `${d.id} ${kind} p`));
      }
    });
    expect(tests).toBe(54);
    expect(worst).toBeLessThanOrEqual(TOL);
  });
});

describe('cut-point analysis against numpy (the cut), lifelines and statsmodels (Cox, log-rank)', () => {
  it('every cut of every seed: the cut, the sides, HR, interval, log-rank and interaction', () => {
    let worstCox = 0;
    let worst = 0;
    IN.cutpoint.forEach((d, k) => {
      const ex = EX.cutpoint[k];
      const rows = cutpointAnalysis(d.value, d.time, d.event, d.arm, d.percents);
      expect(rows.map((r) => [r.percent, r.cut])).toEqual(
        ex.rows.map((r: { percent: number; cut: number }) => [r.percent, r.cut]),
      );
      rows.forEach((r, i) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const check = (s: CutSide, ref: any, what: string) => {
          expect([s.n, s.events, s.n1, s.n0]).toEqual([ref.n, ref.events, ref.n1, ref.n0]);
          expect(s.cox.status).toBe('ok');
          const sm = ref.cox_statsmodels;
          worstCox = Math.max(
            worstCox,
            close(s.cox.beta, sm.beta, COX_TOL, `${what} statsmodels beta`),
          );
          worstCox = Math.max(worstCox, close(s.cox.se, sm.se, COX_TOL, `${what} statsmodels se`));
          // lifelines stops earlier when beta is close to 0 (seed 1016, P30 low: beta 0.0029, off
          // by 7e-6): its beta is compared in units of the standard error.
          const ll = ref.cox_lifelines;
          expect(Math.abs(s.cox.beta! - ll.beta) / ll.se, `${what} lifelines beta`).toBeLessThan(
            1e-4,
          );
          close(s.cox.se, ll.se, COX_TOL, `${what} lifelines se`);
          for (const lib of ['logrank_lifelines', 'logrank_statsmodels']) {
            worst = Math.max(
              worst,
              close(s.logRank.statistic, ref[lib].statistic, TOL, `${what} ${lib}`),
            );
            worst = Math.max(worst, close(s.logRank.p, ref[lib].p, TOL, `${what} ${lib} p`));
          }
        };
        const ref = ex.rows[i];
        check(r.high, ref.high, `${d.id} P${r.percent} high`);
        check(r.low, ref.low, `${d.id} P${r.percent} low`);
        worstCox = Math.max(worstCox, close(r.interaction!.z, ref.interaction.z, COX_TOL, 'z'));
        worstCox = Math.max(worstCox, close(r.interaction!.p, ref.interaction.p, COX_TOL, 'p'));
        // the interval is exp(beta +- z se), on both sides of the cut
        const z = EX.z as number;
        for (const side of ['high', 'low'] as const) {
          const sm = ref[side].cox_statsmodels;
          const what = `${d.id} P${r.percent} ${side}`;
          close(r[side].cox.lower, Math.exp(sm.beta - z * sm.se), COX_TOL, `${what} lower`);
          close(r[side].cox.upper, Math.exp(sm.beta + z * sm.se), COX_TOL, `${what} upper`);
          expect(r[side].status).toBe('ok');
        }
      });
    });
    expect(worst).toBeLessThanOrEqual(TOL);
    expect(worstCox).toBeLessThanOrEqual(COX_TOL);
  });
});
