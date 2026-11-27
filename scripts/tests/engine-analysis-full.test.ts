import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  clopperPearson,
  coxph,
  kaplanMeier,
  kmMedian,
  logRank,
  prepare,
  riskDifference,
  run,
  type ForestResult,
  type KmResult,
  type ResponseResult,
  type TteResult,
} from '../../src/engine/index.ts';
import type { Row } from '../../src/pipeline/adam/types.ts';
import { runPipeline } from '../../src/pipeline/index.ts';

/**
 * The four analysis requests on the full output of seed 1, each recomputed with plain code
 * (arrays read straight from ADSL / ADTTE / ADRS, the core functions called directly), and
 * compared with the library reference (scripts/reference/expected.json) for the same data.
 */
const { adam } = runPipeline(1);
const P = prepare(adam);
const D = adam.datasets as Record<string, Row[]>;
const X = 'KVR-3318 + Chemotherapy + Biologic';
const C = 'Chemotherapy + Biologic';
const ITT = { v: 1, population: 'ITT', where: { and: [] } };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const EX = JSON.parse(
  readFileSync(new URL('../reference/expected.json', import.meta.url), 'utf8'),
) as Json;
const refOf = (id: string) => EX.survival.find((s: { id: string }) => s.id === id);

const ok = <T>(r: ReturnType<typeof run>): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r as T;
};

/** ITT subjects in ADSL order with their record of `param`. */
function plain(param: string) {
  const adsl = D['ADSL']!.filter((r) => r['ITTFL'] === 'Y');
  const rec = new Map<unknown, Row>();
  for (const r of D['ADTTE']!)
    if (r['PARAMCD'] === param && !rec.has(r['USUBJID'])) rec.set(r['USUBJID'], r);
  const subj = adsl.filter((s) => rec.has(s['USUBJID']));
  const t = subj.map((s) => rec.get(s['USUBJID'])!['AVAL'] as number);
  const e = subj.map((s) => (rec.get(s['USUBJID'])!['CNSR'] === 0 ? 1 : 0));
  const arm = subj.map((s) => (s['TRT01P'] === X ? 1 : 0));
  const strata = subj.map((s) => JSON.stringify([s['STRAT1R'], s['STRAT2R'], s['STRAT3R']]));
  return { subj, t, e, arm, strata, missing: adsl.length - subj.length };
}
const pick = <T>(a: T[], keep: (i: number) => boolean) => a.filter((_, i) => keep(i));

describe('tte on seed 1 (ITT, stratified and not)', () => {
  for (const param of ['PFS', 'OS'])
    for (const stratified of [true, false])
      it(`${param} stratified ${stratified}: equal to plain code; HR, log-rank equal to the reference`, () => {
        const r = ok<TteResult>(
          run(P, {
            v: 1,
            type: 'tte',
            group: ITT,
            param,
            by: 'ADSL.TRT01P',
            reference: C,
            stratified,
          }),
        );
        const p = plain(param);
        const strata = stratified ? p.strata : undefined;
        expect(r.cox).toEqual(coxph(p.t, p.e, p.arm, { strata }));
        const lr = logRank(p.t, p.e, p.arm, strata);
        expect(r.logRank).toEqual({ status: lr.status, statistic: lr.statistic, df: 1, p: lr.p });
        for (const [k, key] of [
          [1, X],
          [0, C],
        ] as const) {
          const km = kaplanMeier(
            pick(p.t, (i) => p.arm[i] === k),
            pick(p.e, (i) => p.arm[i] === k),
          );
          expect(r.arms.find((a) => a.key === key)).toEqual({
            key,
            missing: false,
            n: km.n,
            events: km.events,
            median: kmMedian(km),
          });
        }
        const ref = refOf(`seed1-${param}`);
        const cox = ref.cox[stratified ? 'efron_strata' : 'efron'];
        expect(Math.abs(r.cox!.beta! - cox.beta) / Math.abs(cox.beta)).toBeLessThan(1e-6);
        expect(Math.abs(r.cox!.se! - cox.se) / cox.se).toBeLessThan(1e-6);
        const l = ref[stratified ? 'logrank_stratified_statsmodels' : 'logrank_statsmodels'];
        expect(Math.abs(r.logRank!.statistic! - l.statistic) / l.statistic).toBeLessThan(1e-9);
        expect(Math.abs(r.logRank!.p! - l.p) / l.p).toBeLessThan(1e-9);
        // Direction: HR < 1 exactly when the experimental arm's curve is the higher one here.
        const [mx, mc] = [r.arms[0]!.median.t, r.arms[1]!.median.t];
        if (mx !== null && mc !== null) expect(r.hr!.estimate! < 1).toBe(mx > mc);
        expect(r.strata).toBe(stratified ? new Set(p.strata).size : 1);
      });
});

describe('km on seed 1', () => {
  it('OS by arm, and reverse KM (median follow-up): equal to plain code', () => {
    const p = plain('OS');
    const r = ok<KmResult>(
      run(P, { v: 1, type: 'km', group: ITT, param: 'OS', by: 'ADSL.TRT01P' }),
    );
    expect(r.curves.map((c) => c.key)).toEqual([X, C]);
    const km = kaplanMeier(
      pick(p.t, (i) => p.arm[i] === 1),
      pick(p.e, (i) => p.arm[i] === 1),
    );
    expect(r.curves[0]!.rows).toEqual(km.rows);
    const rev = ok<KmResult>(run(P, { v: 1, type: 'km', group: ITT, param: 'OS', reverse: true }));
    const back = kaplanMeier(
      p.t,
      p.e.map((e) => 1 - e),
    );
    expect(rev.curves[0]!.rows).toEqual(back.rows);
    expect(rev.curves[0]!.median).toEqual(kmMedian(back));
    // Reverse twice: the events of the forward curve.
    const fwd = ok<KmResult>(run(P, { v: 1, type: 'km', group: ITT, param: 'OS' }));
    expect(fwd.curves[0]!.events + rev.curves[0]!.events).toBe(fwd.curves[0]!.n);
  });
  it('PFS by arm: every row equal to the library reference for seed 1 (lifelines, 1e-9)', () => {
    const r = ok<KmResult>(
      run(P, { v: 1, type: 'km', group: ITT, param: 'PFS', by: 'ADSL.TRT01P' }),
    );
    const ref = refOf('seed1-PFS').km;
    for (const [curve, g] of [
      [r.curves[0]!, '1'],
      [r.curves[1]!, '0'],
    ] as const) {
      const rows = ref[g].rows as { t: number; nRisk: number; surv: number; lower: number }[];
      expect(curve.rows.map((x) => [x.t, x.nRisk])).toEqual(rows.map((x) => [x.t, x.nRisk]));
      curve.rows.forEach((x, i) => {
        expect(Math.abs(x.surv - rows[i]!.surv)).toBeLessThan(1e-9 * rows[i]!.surv + 1e-300);
        if (x.lower !== null)
          expect(Math.abs(x.lower - rows[i]!.lower) / rows[i]!.lower).toBeLessThan(1e-9);
      });
      expect(curve.median.t).toBe(ref[g].median_lifelines);
    }
  });
  it('DOR: only responders have a record; the others are counted as noRecord', () => {
    const r = ok<KmResult>(run(P, { v: 1, type: 'km', group: ITT, param: 'DOR' }));
    const dor = new Set(D['ADTTE']!.filter((x) => x['PARAMCD'] === 'DOR').map((x) => x['USUBJID']));
    expect(r.curves[0]!.n).toBe(dor.size);
    expect(r.excluded.noRecord).toBe(466 - dor.size);
  });
  it('a by with missing values (SUBL2C): the missing level is its own curve, flagged', () => {
    const r = ok<KmResult>(
      run(P, { v: 1, type: 'km', group: ITT, param: 'PFS', by: 'ADSL.SUBL2C' }),
    );
    const itt = D['ADSL']!.filter((x) => x['ITTFL'] === 'Y');
    const miss = itt.filter((x) => x['SUBL2C'] === null).length;
    expect(miss).toBeGreaterThan(0);
    expect(r.curves.at(-1)).toMatchObject({ key: null, missing: true, n: miss });
    expect(r.curves.filter((c) => c.missing)).toHaveLength(1);
    expect(r.curves.reduce((a, c) => a + c.n, 0)).toBe(466);
  });
});

const SUBGROUPS = [
  'ADSL.AGEGR1',
  'ADSL.SEX',
  'ADSL.REGION1',
  'ADSL.ECOGBL',
  'ADSL.RASSTAT',
  'ADSL.BRAFSTAT',
  'ADSL.PRIMSIDE',
  'ADSL.LIVMETFL',
  'ADSL.METORGGR',
  'ADSL.CHEMOBB',
  'ADSL.BIOLCAT',
  'ADSL.PRADJFL',
];
const FOREST = {
  v: 1,
  type: 'forest',
  group: ITT,
  param: 'PFS',
  by: 'ADSL.TRT01P',
  reference: C,
  subgroups: SUBGROUPS,
};

describe('forest on seed 1 (the 12 subgroup variables of study-design §3)', () => {
  it('every row equals an unstratified Efron Cox on the subjects of that level', () => {
    const r = ok<ForestResult>(run(P, FOREST));
    const p = plain('PFS');
    expect(r.overall).toMatchObject({ n: 466, hr: coxph(p.t, p.e, p.arm).hr });
    let checked = 0;
    for (const row of r.rows) {
      const v = row.field!.slice('ADSL.'.length);
      const keep = (i: number) => (p.subj[i]![v] ?? null) === row.key;
      const c = coxph(pick(p.t, keep), pick(p.e, keep), pick(p.arm, keep));
      expect(row).toMatchObject({
        n: pick(p.t, keep).length,
        status: c.status,
        hr: c.hr,
        lower: c.lower,
        upper: c.upper,
      });
      expect(row.arms.map((a) => a.key)).toEqual([X, C]);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(24);
    // Each subgroup's rows cover the analysed subjects once.
    for (const f of SUBGROUPS)
      expect(r.rows.filter((x) => x.field === f).reduce((a, x) => a + x.n, 0)).toBe(466);
  });
});

describe('response on seed 1 (RSEVAL)', () => {
  it('BOR counts, ORR with Clopper-Pearson, the difference; equal to plain code and the reference', () => {
    const r = ok<ResponseResult>(
      run(P, {
        v: 1,
        type: 'response',
        group: { v: 1, population: 'RSEVAL', where: { and: [] } },
        param: 'BOR',
        by: 'ADSL.TRT01P',
        reference: C,
      }),
    );
    const bor = new Map(
      D['ADRS']!.filter((x) => x['PARAMCD'] === 'BOR').map((x) => [x['USUBJID'], x['AVALC']]),
    );
    const rs = D['ADSL']!.filter((x) => x['RSEVALFL'] === 'Y');
    for (const row of r.rows) {
      const s = rs.filter((x) => x['TRT01P'] === row.key);
      expect(row.n).toBe(s.length);
      for (const k of ['CR', 'PR', 'SD', 'PD', 'NE'] as const)
        expect(row.counts[k]).toBe(s.filter((x) => bor.get(x['USUBJID']) === k).length);
      const x = row.counts.CR + row.counts.PR;
      expect(row.orr).toEqual(clopperPearson(x, s.length));
    }
    const [a, b] = r.rows;
    expect(r.difference).toMatchObject({
      status: 'ok',
      other: X,
      ...pickDiff(riskDifference(a!.orr.x, a!.n, b!.orr.x, b!.n)),
    });
    // The same counts are in the reference inputs (seed 1): x / n of each arm.
    const refs = EX.proportions.slice(0, 2);
    expect([a!.orr.x, a!.n, b!.orr.x, b!.n]).toEqual([refs[0].x, refs[0].n, refs[1].x, refs[1].n]);
    expect(Math.abs(a!.orr.lower! - refs[0].statsmodels[0]) / refs[0].statsmodels[0]).toBeLessThan(
      1e-9,
    );
  });
});
const pickDiff = (d: { estimate: number | null; lower: number | null; upper: number | null }) => ({
  estimate: d.estimate,
  lower: d.lower,
  upper: d.upper,
});

describe('time (loose bounds; medians are measured for the evidence)', () => {
  const median = (f: () => void, n = 31) => {
    const ts: number[] = [];
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      f();
      ts.push(performance.now() - t0);
    }
    return ts.sort((a, b) => a - b)[n >> 1]!;
  };
  it('tte stratified and forest with 12 subgroups on seed 1', () => {
    const tte = {
      v: 1,
      type: 'tte',
      group: ITT,
      param: 'PFS',
      by: 'ADSL.TRT01P',
      reference: C,
      stratified: true,
    };
    for (let i = 0; i < 5; i++) run(P, FOREST);
    expect(median(() => run(P, tte))).toBeLessThan(50);
    expect(median(() => run(P, FOREST), 11)).toBeLessThan(300);
  });
});

describe('the examples of docs/request-protocol.md §4.6 (seed 1)', () => {
  const tte = (param: string, stratified: boolean) =>
    ok<TteResult>(
      run(P, { v: 1, type: 'tte', group: ITT, param, by: 'ADSL.TRT01P', reference: C, stratified }),
    );
  const r3 = (x: number | null) => (x === null ? null : Math.round(x * 1000) / 1000);
  it('9. PFS stratified and unstratified', () => {
    const s = tte('PFS', true);
    expect(s.arms.map((a) => [a.events, a.n, a.median.t, a.median.lower, a.median.upper])).toEqual([
      [124, 233, 418, 340, 421],
      [150, 233, 335, 285, 346],
    ]);
    expect(s.strata).toBe(8);
    expect([s.hr!.estimate, s.hr!.lower, s.hr!.upper].map(r3)).toEqual([0.79, 0.62, 1.007]);
    expect(r3(s.logRank!.statistic)).toBe(3.573);
    expect(Math.round(s.logRank!.p! * 1e4) / 1e4).toBe(0.0587);
    const u = tte('PFS', false);
    expect([u.hr!.estimate, u.hr!.lower, u.hr!.upper].map(r3)).toEqual([0.773, 0.609, 0.981]);
    expect(Math.round(u.logRank!.p! * 1e4) / 1e4).toBe(0.0337);
  });
  it('10. OS and median follow-up', () => {
    const o = tte('OS', true);
    expect(o.arms.map((a) => [a.events, a.median.t])).toEqual([
      [50, 747],
      [45, null],
    ]);
    expect([o.hr!.estimate, o.hr!.lower, o.hr!.upper].map(r3)).toEqual([1.114, 0.74, 1.676]);
    expect(r3(o.logRank!.p)).toBe(0.605);
    const f = ok<KmResult>(run(P, { v: 1, type: 'km', group: ITT, param: 'OS', reverse: true }));
    expect(f.curves[0]!.median).toEqual({ t: 462, lower: 437, upper: 490 });
  });
  it('11. forest: 28 rows; women and men; empty ECOG levels', () => {
    const f = ok<ForestResult>(run(P, FOREST));
    expect(f.rows).toHaveLength(28);
    const row = (field: string, key: unknown) =>
      f.rows.find((x) => x.field === field && x.key === key)!;
    expect(
      [row('ADSL.SEX', 'F').hr, row('ADSL.SEX', 'F').lower, row('ADSL.SEX', 'F').upper].map(r3),
    ).toEqual([0.622, 0.433, 0.895]);
    expect(
      [row('ADSL.SEX', 'M').hr, row('ADSL.SEX', 'M').lower, row('ADSL.SEX', 'M').upper].map(r3),
    ).toEqual([0.892, 0.649, 1.224]);
    expect([2, 3, 4].map((k) => row('ADSL.ECOGBL', k).status)).toEqual(['empty', 'empty', 'empty']);
  });
  it('12. response', () => {
    const r = ok<ResponseResult>(
      run(P, {
        v: 1,
        type: 'response',
        group: { v: 1, population: 'RSEVAL', where: { and: [] } },
        param: 'BOR',
        by: 'ADSL.TRT01P',
        reference: C,
      }),
    );
    const pct = (x: number | null) => Math.round(x! * 1000) / 10;
    expect(
      r.rows.map((x) => [x.orr.x, x.n, pct(x.orr.estimate), pct(x.orr.lower), pct(x.orr.upper)]),
    ).toEqual([
      [148, 233, 63.5, 57, 69.7],
      [132, 233, 56.7, 50, 63.1],
    ]);
    expect([r.difference!.estimate, r.difference!.lower, r.difference!.upper].map(pct)).toEqual([
      6.9, -2, 15.7,
    ]);
  });
});
