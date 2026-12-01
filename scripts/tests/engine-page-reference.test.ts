/* eslint-disable @typescript-eslint/no-explicit-any -- the reference JSON is read untyped */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AggregateResult, FlowResult } from '../../src/engine/aggregate/index.ts';
import {
  prepare,
  run,
  type ForestResult,
  type KmResult,
  type Prepared,
  type Table1CategoryRow,
  type Table1NumberRow,
  type Table1Result,
  type TteResult,
} from '../../src/engine/index.ts';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import { readAt } from '../../src/ui/analysis/crosshairReading.ts';
import {
  AUX_KEYS,
  CONSORT_AUX,
  CONSORT_FLOW,
  consortModel,
  STUDY,
  type AuxKey,
} from '../../src/ui/analysis/consortModel.ts';
import { forestBody, kmBody, TABLE1, tteBody } from '../../src/ui/pages/requests.ts';
import { buildPageInputs } from '../lib/page-reference-inputs.ts';

/**
 * The analysis page's numbers against established libraries (scripts/reference/page_reference.py:
 * lifelines, statsmodels, scipy) on the published seed: the page's own requests run by the engine,
 * compared item by item. Tolerances as docs/statistical-methods.md §7: Kaplan-Meier, test
 * statistics and p values 1e-9 relative; hazard ratios and their intervals 1e-6 (the Cox fitters
 * stop at different points). Where the libraries follow another convention (the median's midpoint
 * rule, the interval where S = 1, a median interval the band never reaches), the item is asserted
 * as that difference and counted apart.
 */
const DIR = new URL('../reference/', import.meta.url);
const RAW = readFileSync(new URL('page-inputs.json', DIR));

const EX = JSON.parse(readFileSync(new URL('page-expected.json', DIR), 'utf8')) as any;
const ITT = { v: 1, population: 'ITT', where: { and: [] } };
const ARM = 'ADSL.TRT01P';
const X = 'KVR-3318 + Chemotherapy + Biologic';

/** Items compared and items asserted as a documented difference of convention (the interval
 * where S = 1, written [1, 1] by lifelines and undefined by the engine). */
const COMPARED = 1892;
const CONVENTIONS = 18;
const rel = (a: number, b: number) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-300);
let compared = 0;
let conventions = 0;
/** The largest relative difference of any item compared: within the largest tolerance (1e-6),
 * whatever tolerance a single comparison was given. */
let worst = 0;
function close(
  a: number | null | undefined,
  b: number | null | undefined,
  tol: number,
  what: string,
) {
  if (a == null || b == null) throw new Error(`${what}: ${a} vs ${b}`);
  if (!(rel(a, b) <= tol)) throw new Error(`${what}: ${a} vs ${b} (relative ${rel(a, b)})`);
  worst = Math.max(worst, rel(a, b));
  compared++;
}
function same(a: unknown, b: unknown, what: string) {
  expect(a, what).toEqual(b);
  compared++;
}
const keyOf = (v: unknown) => JSON.stringify(v ?? null);

let P: Prepared;
const ok = <T>(body: Record<string, unknown>, group: unknown = ITT): T => {
  const r = run(P, { ...body, group });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r as T;
};
beforeAll(() => {
  P = prepare(runPipeline(PUBLISHED_SEED).adam);
});

describe('page reference files', () => {
  it('page-inputs.json is what the pipeline produces now (rerun make-page-inputs.ts and page_reference.py if not)', () => {
    expect(JSON.parse(JSON.stringify(buildPageInputs()))).toEqual(JSON.parse(RAW.toString()));
  });
  it('page-expected.json was computed from this page-inputs.json with the pinned versions', () => {
    expect(EX.inputsSha256).toBe(createHash('sha256').update(RAW).digest('hex'));
    expect(EX.versions).toMatchObject({
      lifelines: '0.30.3',
      statsmodels: '0.15.0',
      scipy: '1.18.1',
      mpmath: '1.3.0',
    });
  });
});

describe('the page = the reference', () => {
  it('Kaplan-Meier: PFS, OS, DoR by arm, sex and ECOG', () => {
    for (const [k, want] of Object.entries(EX.km) as [string, any][]) {
      const [ep, by] = k.split('|') as ['PFS' | 'OS' | 'DOR', string];
      const r = ok<KmResult>(kmBody(ep, `ADSL.${by}`));
      expect(r.riskTimes.length, k).toBe(want.riskTimes.length);
      r.riskTimes.forEach((t, i) => close(t, want.riskTimes[i], 1e-12, `${k} riskTimes[${i}]`));
      same(r.excluded.noRecord, want.excludedNoRecord, `${k} noRecord`);
      same(
        r.curves.map((c) => keyOf(c.missing ? null : c.key)),
        want.curves.map((c: any) => keyOf(c.key)),
        `${k} levels`,
      );
      r.curves.forEach((c, i) => {
        const w = want.curves[i];
        const what = `${k} ${keyOf(c.key)}`;
        same(c.n, w.n, `${what} n`);
        same(c.events, w.events, `${what} events`);
        same(
          c.atRisk.map((a) => a.n),
          w.atRisk,
          `${what} atRisk`,
        );
        if (c.n === 0) return;
        // the median: lifelines and statsmodels agree, or the curve is flat at 0.5 there and the
        // engine takes the midpoint (statistical-methods §1)
        const l = w.median_lifelines;
        const s = w.median_statsmodels;
        if (c.median.t === null) same(l, null, `${what} median NR`);
        else if (l === s) close(c.median.t, l, 1e-9, `${what} median`);
        else {
          close(c.median.t, (l + s) / 2, 1e-9, `${what} median midpoint`);
          conventions++;
        }
        if (w.median_ci_statsmodels) {
          const [lo, hi] = w.median_ci_statsmodels as [number | null, number | null];
          for (const [mine, theirs, end] of [
            [c.median.lower, lo, 'lower'],
            [c.median.upper, hi, 'upper'],
          ] as const) {
            if (mine === null && theirs === null) {
              // neither reaches it: the same answer
              same(mine, theirs, `${what} median ${end} not reached`);
              continue;
            }
            if (mine === null) {
              // the band never reaches 0.5 before the curve drops to 0: statsmodels reports a
              // time there, the engine null (statistical-methods §1)
              expect(theirs, `${what} median ${end}`).not.toBeNull();
              conventions++;
              continue;
            }
            close(mine, theirs, 1e-9, `${what} median ${end}`);
          }
        }
        // S(t) and its interval at every risk time, read as the crosshair reads it
        (w.survAt as any[]).forEach((x) => {
          const got = readAt(c, x.t);
          close(got.surv, x.surv, 1e-9, `${what} S(${x.t})`);
          if (got.lower === null) {
            // undefined where S = 1 (lifelines writes [1, 1]) or S = 0
            expect(x.surv === 1 || x.surv === 0, `${what} CI(${x.t})`).toBe(true);
            conventions++;
          } else {
            close(got.lower, x.lower, 1e-9, `${what} lower(${x.t})`);
            close(got.upper, x.upper, 1e-9, `${what} upper(${x.t})`);
          }
        });
      });
    }
  });

  it('the comparison: stratified (the page) and unstratified (a subgroup), three endpoints', () => {
    for (const ep of ['PFS', 'OS', 'DOR'] as const) {
      const want = EX.tte[ep];
      for (const strat of [true, false]) {
        const r = ok<TteResult>(tteBody(ep, strat));
        const w = strat ? want.stratified : want.unstratified;
        same(r.status, 'ok', `${ep} status`);
        close(r.hr!.estimate, w.hr, 1e-6, `${ep} ${strat} HR`);
        close(r.hr!.lower, w.lower, 1e-6, `${ep} ${strat} lower`);
        close(r.hr!.upper, w.upper, 1e-6, `${ep} ${strat} upper`);
        close(r.logRank!.statistic, w.logrank, 1e-9, `${ep} ${strat} log-rank`);
        close(r.logRank!.p, w.p, 1e-9, `${ep} ${strat} p`);
        if (strat) same(r.strata, want.strata, `${ep} strata`);
      }
      const r = ok<TteResult>(tteBody(ep));
      r.arms.forEach((a, i) => {
        const w = want.arms[i];
        same(a.key === X ? 1 : 0, w.arm, `${ep} arm order`);
        same(a.n, w.n, `${ep} arm n`);
        same(a.events, w.events, `${ep} arm events`);
        if (a.median.t === null) same(w.median_lifelines, null, `${ep} median NR`);
        else close(a.median.t, w.median_statsmodels, 1e-9, `${ep} median`);
      });
    }
  });

  it('the forest plot: every row of PFS, OS and DoR', () => {
    for (const ep of ['PFS', 'OS', 'DOR'] as const) {
      const r = ok<ForestResult>(forestBody(ep));
      const rows = [r.overall!, ...r.rows];
      const want = EX.forest[ep] as any[];
      expect(rows.length, ep).toBe(want.length);
      rows.forEach((row, i) => {
        const w = want[i];
        const what = `${ep} ${row.field}=${keyOf(row.key)}`;
        same(row.field, w.field === null ? null : `ADSL.${w.field}`, `${what} field`);
        same(keyOf(row.missing ? null : row.key), keyOf(w.key), `${what} key`);
        same(row.n, w.n, `${what} n`);
        const arm = (k: string) => row.arms.find((a) => (a.key === X ? '1' : '0') === k)!;
        for (const k of ['1', '0']) {
          same(arm(k).n, w.arms[k][0], `${what} arm ${k} n`);
          same(arm(k).events, w.arms[k][1], `${what} arm ${k} events`);
        }
        same(row.status, w.status, `${what} status`);
        if (w.status === 'ok') {
          close(row.hr, w.hr, 1e-6, `${what} HR`);
          close(row.lower, w.lower, 1e-6, `${what} lower`);
          close(row.upper, w.upper, 1e-6, `${what} upper`);
        }
      });
    }
  });

  it('Table 1: counts, summaries and tests', () => {
    const r = ok<Table1Result>(TABLE1);
    same([...r.columns.map((c) => c.n), r.total], EX.table1.n, 'columns n');
    same(
      r.columns.map((c) => c.key),
      EX.table1.arms,
      'columns',
    );
    r.rows.forEach((row, i) => {
      const w = EX.table1.rows[i];
      same(row.field, `ADSL.${w.field}`, `row ${i}`);
      if (row.kind === 'number') {
        const sums = [...(row as Table1NumberRow).summaries, (row as Table1NumberRow).total];
        sums.forEach((s, j) => {
          for (const k of ['n', 'missing', 'median', 'q1', 'q3', 'min', 'max'] as const)
            same(s[k], w.summaries[j][k], `${w.field} ${j} ${k}`);
          close(s.mean, w.summaries[j].mean, 1e-12, `${w.field} ${j} mean`);
          close(s.sd, w.summaries[j].sd, 1e-12, `${w.field} ${j} sd`);
        });
        same(row.test.name, 'wilcoxon', `${w.field} test`);
        close(row.test.statistic, w.test.statistic, 1e-9, `${w.field} W`);
        close(row.test.p, w.test.p, 1e-9, `${w.field} p`);
        return;
      }
      const c = row as Table1CategoryRow;
      same(
        c.levels.map((l) => [keyOf(l.key), [...l.counts, l.total]]),
        w.levels.map((l: any) => [keyOf(l.key), l.counts]),
        `${w.field} counts`,
      );
      same([...c.missing.counts, c.missing.total], w.missing, `${w.field} missing`);
      same(c.test.name, w.test.name, `${w.field} test`);
      same(c.test.status, w.test.status, `${w.field} status`);
      if (w.test.status === 'ok') {
        close(c.test.p, w.test.p, 1e-9, `${w.field} p`);
        close(c.test.minExpected, w.test.minExpected, 1e-9, `${w.field} minExpected`);
        if (w.test.name === 'chisq') {
          close(c.test.statistic, w.test.statistic, 1e-9, `${w.field} X2`);
          same(c.test.df, w.test.df, `${w.field} df`);
        }
      }
    });
  });

  it('CONSORT: every box and reason', () => {
    const flow = run(P, { ...CONSORT_FLOW, group: STUDY }) as FlowResult;
    const aux = Object.fromEntries(
      AUX_KEYS.map((k) => [k, run(P, { ...CONSORT_AUX[k], group: STUDY })]),
    ) as Record<AuxKey, AggregateResult>;
    const m = consortModel(flow, aux)!;
    const w = EX.consort;
    same(m.screened.n, w.screened, 'screened');
    same(m.excluded!.n, w.excluded, 'excluded');
    same(m.randomized.n, w.randomized, 'randomized');
    const tally = (xs: { key: unknown; n: number }[]) =>
      Object.fromEntries(xs.map((x) => [keyOf(x.key), x.n]));
    same(tally(m.excludedReasons), w.excludedReasons, 'screen reasons');
    same(
      m.arms.map((a) => a.key),
      w.arms.map((a: any) => a.arm),
      'arms',
    );
    m.arms.forEach((a, i) => {
      const x = w.arms[i];
      same(a.allocated.n, x.allocated, `${a.key} allocated`);
      same(
        tally(a.received.map((b) => ({ key: b.value, n: b.n }))),
        x.received,
        `${a.key} received`,
      );
      same(
        tally(a.treatment.map((b) => ({ key: b.value, n: b.n }))),
        x.treatment,
        `${a.key} treatment`,
      );
      same(tally(a.treatmentReasons), x.treatmentReasons, `${a.key} treatment reasons`);
      same(tally(a.study.map((b) => ({ key: b.value, n: b.n }))), x.study, `${a.key} study`);
      same(tally(a.studyReasons), x.studyReasons, `${a.key} study reasons`);
      same(
        a.analysed.map((b) => b.n),
        [x.itt, x.saf, x.rseval],
        `${a.key} analysed`,
      );
    });
  });

  it('report', () => {
    console.log(
      `PAGE REFERENCE: ${compared} items compared, ${conventions} convention differences, largest relative difference ${worst}`,
    );
    // the exact numbers: a comparison dropped (or a difference no longer asserted) shows here
    expect(compared).toBe(COMPARED);
    expect(conventions).toBe(CONVENTIONS);
    expect(worst).toBeLessThanOrEqual(1e-6);
  });
});

describe('the page uses the numbers of the Step 10 reference (scripts/reference/expected.json)', () => {
  const OLD = JSON.parse(readFileSync(new URL('expected.json', DIR), 'utf8')) as any;
  it('PFS and OS of seed 1016: stratified HR, log-rank, medians', () => {
    for (const ep of ['PFS', 'OS'] as const) {
      const old = OLD.survival.find((s: { id: string }) => s.id === `seed1016-${ep}`);
      const r = ok<TteResult>(tteBody(ep));
      expect(rel(Math.log(r.hr!.estimate!), old.cox.efron_strata.beta)).toBeLessThanOrEqual(1e-6);
      expect(
        rel(r.logRank!.statistic!, old.logrank_stratified_statsmodels.statistic),
      ).toBeLessThanOrEqual(1e-9);
      expect(rel(r.logRank!.p!, old.logrank_stratified_statsmodels.p)).toBeLessThanOrEqual(1e-9);
      // km group "1" is the KVR-3318 arm, "0" control
      for (const a of r.arms) {
        const k = old.km[a.key === X ? '1' : '0'];
        if (a.median.t === null) expect(k.median_lifelines).toBeNull();
        else expect(rel(a.median.t, k.median_statsmodels)).toBeLessThanOrEqual(1e-9);
        expect(a.n).toBe(
          k.rows.reduce(
            (s: number, x: { nEvent: number; nCensor: number }) => s + x.nEvent + x.nCensor,
            0,
          ),
        );
      }
      // and the page's KM curves by arm are those of the same reference
      const km = ok<KmResult>(kmBody(ep, ARM));
      for (const c of km.curves) {
        const rows = old.km[c.key === X ? '1' : '0'].rows as { t: number; surv: number }[];
        expect(c.rows.length).toBe(rows.length);
        c.rows.forEach((x, i) => expect(rel(x.surv, rows[i]!.surv)).toBeLessThanOrEqual(1e-9));
      }
    }
  });
});
