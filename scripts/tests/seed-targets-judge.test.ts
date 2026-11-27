import { describe, expect, it } from 'vitest';
import {
  decimal,
  float,
  forestQuantities,
  int,
  judge,
  months,
  percent,
  prepare,
  SEED_TARGETS,
  teaeQuantities,
  type Check,
  type ForestResult,
  type ForestRow,
  type Measurement,
  type Num,
  type Quantity,
  type TargetSpec,
} from '../../src/engine/index.ts';

/**
 * The judge on hand-made quantities: the layer "value -> pass" apart from "data -> value", so
 * that every end point is tested exactly. For every check with a bound: a value on the bound,
 * just inside and just outside, in both comparison modes; the strict "greater than" rules, the
 * not-reached medians, the ambiguity flags and the T13 counts on a hand-made forest result.
 */
const SPEC = SEED_TARGETS;

/** A value of the check's kind: exact for counts and ratios, a double for float. */
function valueOf(c: Check, v: number, exact?: [number, number]): Num {
  if (c.kind === 'float') return float(v);
  if (exact) return { value: exact[0] / exact[1], exact };
  return c.kind === 'count' ? int(v) : decimal(v);
}

/** Quantities that all exist (the value of each is the middle of its first check's bounds). */
function base(): Record<string, Quantity> {
  const q: Record<string, Quantity> = {};
  for (const c of SPEC.checks) {
    if (q[c.quantity]) continue;
    const lo = c.lower?.value ?? (c.upper ? c.upper.value - 1 : 1);
    const hi = c.upper?.value ?? lo + 2;
    q[c.quantity] = {
      raw: c.kind === 'count' ? int(Math.round((lo + hi) / 2)) : valueOf(c, (lo + hi) / 2),
    };
  }
  q['pfsMedianSoc'] = { raw: decimal(10) };
  q['rasMutantLeft'] = { raw: decimal(30) };
  q['brafMutantLeft'] = { raw: decimal(4) };
  return q;
}

const CLEAN: Measurement['conformance'] = { errors: 0, warnings: 0, rules: [] };
const m = (quantities: Record<string, Quantity>, conformance = CLEAN): Measurement => ({
  quantities,
  detail: {},
  conformance,
});
function result(id: string, set: Record<string, Quantity>, spec: TargetSpec = SPEC) {
  const r = judge(m({ ...base(), ...set }), spec).checks.find((c) => c.id === id);
  if (!r) throw new Error(id);
  return r;
}

/** Offsets that stay inside the rounding unit: counts move by 1, ratios by 1/1000, doubles by a
 * relative 1e-6 (beyond the ambiguity tolerance). */
function step(c: Check, b: number, dir: 1 | -1): Num {
  if (c.kind === 'count') return int(b + dir);
  if (c.kind === 'ratio') return valueOf(c, 0, [Math.round(b * 1000) + dir, 1000]);
  return float(b + dir * Math.max(Math.abs(b), 1e-3) * 1e-6);
}

describe('judge x every bound: on the bound, just inside, just outside (raw mode)', () => {
  for (const c of SPEC.checks)
    for (const [side, b] of [
      ['lower', c.lower],
      ['upper', c.upper],
    ] as const) {
      if (!b) continue;
      const inward = side === 'lower' ? 1 : -1;
      it(`${c.id} ${side} ${side === 'lower' ? (b.inclusive ? '>=' : '>') : b.inclusive ? '<=' : '<'} ${b.value}`, () => {
        const q = c.quantity;
        const on = result(c.id, { [q]: { raw: valueOf(c, b.value) } });
        expect(on.pass.raw).toBe(b.inclusive);
        // On the bound the literal rule always fires; the default scope only for doubles.
        expect(on.near.raw).toBe(true);
        expect(on.ambiguous.raw).toBe(c.kind === 'float');
        const inside =
          c.lower && c.upper && c.lower.value === c.upper.value ? null : step(c, b.value, inward);
        if (inside) {
          const r = result(c.id, { [q]: { raw: inside } });
          expect(r.pass.raw).toBe(true);
          expect(r.ambiguous.raw).toBe(false);
        }
        const out = result(c.id, { [q]: { raw: step(c, b.value, inward === 1 ? -1 : 1) } });
        expect(out.pass.raw).toBe(false);
        expect(out.ambiguous.raw).toBe(false);
      });
    }
});

describe('judge x rounded mode: half a unit of widening, and strict bounds that it breaks', () => {
  it('T4: HR 0.80049 fails raw and passes rounded (0.800); 0.80051 fails both (0.801)', () => {
    const a = result('T4', { pfsHr: { raw: float(0.80049) } });
    expect([a.pass.raw, a.pass.rounded, a.rounded]).toEqual([false, true, 0.8]);
    const b = result('T4', { pfsHr: { raw: float(0.80051) } });
    expect([b.pass.raw, b.pass.rounded, b.rounded]).toEqual([false, false, 0.801]);
    const c = result('T4', { pfsHr: { raw: float(0.67951) } });
    expect([c.pass.raw, c.pass.rounded]).toEqual([false, true]);
  });
  it('T4: a value on a rounding boundary is ambiguous in the rounded mode only', () => {
    const r = result('T4', { pfsHr: { raw: float(0.8005) } });
    expect(r.ambiguous).toEqual({ raw: false, rounded: true });
  });
  it('T10 (> 0.001): p = 0.00104 passes raw but rounds to 0.0010 and fails rounded', () => {
    const r = result('T10', { osP: { raw: float(0.00104) } });
    expect([r.pass.raw, r.pass.rounded, r.rounded]).toEqual([true, false, 0.001]);
    // 0.00105 is 0.001049999... in binary: it rounds to 0.0010 too.
    expect(result('T10', { osP: { raw: float(0.00105) } }).pass.rounded).toBe(false);
    expect(result('T10', { osP: { raw: float(0.001051) } }).pass.rounded).toBe(true);
  });
  it('percentages: 49.95% rounds to 50.0 (tie away from zero) and passes T12.soc; 49.94% does not', () => {
    const at = (num: number, den: number) =>
      result('T12.soc', { orrSoc: { raw: { value: num / den, exact: [num, den] } } });
    expect([at(4995, 100).pass.raw, at(4995, 100).pass.rounded, at(4995, 100).rounded]).toEqual([
      false,
      true,
      50,
    ]);
    expect(at(4994, 100).pass.rounded).toBe(false);
    // An exact half from counts: 100 * 1 / 8 = 12.5 -> 12.5; 100 * 1 / 16 = 6.25 -> 6.3.
    expect(result('T18.braf', { brafMutant: { raw: percent(1, 16) } }).rounded).toBe(6.3);
  });
  it('a negative difference rounds away from zero: -0.05 points -> -0.1', () => {
    const r = result('T12.difference', {
      orrDifference: { raw: { value: -0.05, exact: [-5, 100] } },
    });
    expect(r.rounded).toBe(-0.1);
  });
  it('months: 16.0 months is exactly 487 days and passes T7; half a day more is 16.02 and fails', () => {
    const at = (d: number) => result('T7.range', { pfsMedianKvr: { raw: months(d, 30.4375) } });
    expect([at(487).pass.raw, at(487).ambiguous.raw, at(487).near.raw]).toEqual([
      true,
      false,
      true,
    ]);
    expect([at(487).rounded, at(487.5).rounded]).toEqual([16, 16.02]);
    expect([at(487.5).pass.raw, at(487.5).pass.rounded]).toEqual([false, false]);
  });
});

describe('judge x "greater than" rules', () => {
  it('T7.order: equal medians fail, half a day more passes, one day less fails', () => {
    const at = (kvr: number, soc: number) =>
      result('T7.order', {
        pfsMedianKvr: { raw: months(kvr, 30.4375) },
        pfsMedianSoc: { raw: months(soc, 30.4375) },
      });
    expect(at(400, 400).pass).toEqual({ raw: false, rounded: false });
    expect(at(400.5, 400).pass).toEqual({ raw: true, rounded: true });
    expect(at(399, 400).pass).toEqual({ raw: false, rounded: false });
    expect(at(400, 400).ambiguous.raw).toBe(false);
  });
  it('T17.order: 70.04% vs 70.00% passes raw, ties at 70.0 when rounded and fails', () => {
    const r = result('T17.order', {
      teaeGrade3Kvr: { raw: { value: 70.04, exact: [7004, 100] } },
      teaeGrade3Soc: { raw: { value: 70, exact: [70, 1] } },
    });
    expect(r.pass).toEqual({ raw: true, rounded: false });
  });
  it('T18.rasBySide: equal shares fail; a missing side fails', () => {
    expect(
      result('T18.rasBySide', {
        rasMutantRight: { raw: percent(1, 3) },
        rasMutantLeft: { raw: percent(2, 6) },
      }).pass.raw,
    ).toBe(false);
    expect(
      result('T18.rasBySide', {
        rasMutantRight: { raw: percent(1, 3) },
        rasMutantLeft: { raw: percent(0, 0) },
      }).pass.raw,
    ).toBe(false);
  });
});

describe('judge x not reached and not estimable', () => {
  const nul = (reason: string): Quantity => ({ raw: { value: null, exact: null }, reason });
  it('T11 passes when the SOC median OS is not reached, but not for another reason', () => {
    expect(result('T11', { osMedianSoc: nul('not-reached') }).pass).toEqual({
      raw: true,
      rounded: true,
    });
    expect(result('T11', { osMedianSoc: nul('levels') }).pass.raw).toBe(false);
    expect(result('T11', { osMedianSoc: { raw: months(22 * 30.4375, 30.4375) } }).pass.raw).toBe(
      true,
    );
    expect(result('T11', { osMedianSoc: { raw: months(669, 30.4375) } }).pass.raw).toBe(false);
  });
  it('T6, T7 and T15 fail when the median is not reached; T7.order fails when either is', () => {
    for (const [id, q] of [
      ['T6', 'pfsMedianSoc'],
      ['T7.range', 'pfsMedianKvr'],
      ['T15', 'medianFollowUp'],
    ] as const)
      expect(result(id, { [q]: nul('not-reached') }).pass).toEqual({ raw: false, rounded: false });
    expect(result('T7.order', { pfsMedianSoc: nul('not-reached') }).pass.raw).toBe(false);
    expect(result('T7.order', { pfsMedianKvr: nul('not-reached') }).pass.raw).toBe(false);
  });
  it('T4 fails when the hazard ratio cannot be estimated', () => {
    expect(result('T4', { pfsHr: nul('cox:monotone-likelihood') }).pass.raw).toBe(false);
  });
});

describe('judge x the conformance condition (no ERROR, no WARNING)', () => {
  const pass = { ...base() };
  const at = (errors: number, warnings: number) =>
    judge(m(pass, { errors, warnings, rules: errors + warnings ? ['CL-X000'] : [] }));
  it('0 / 0 passes; one warning or one error fails the seed, whatever the targets', () => {
    expect(at(0, 0).conformance.pass).toBe(true);
    for (const [e, w] of [
      [0, 1],
      [1, 0],
    ] as const) {
      const j = at(e, w);
      expect(j.conformance).toEqual({ errors: e, warnings: w, rules: ['CL-X000'], pass: false });
      expect(j.pass).toEqual({ raw: false, rounded: false });
      expect(j.decision).toBe('fail');
    }
  });
  it('counts that are missing or not non-negative whole numbers throw, never pass', () => {
    const bad: unknown[] = [
      undefined,
      null,
      { errors: null, warnings: 0, rules: [] },
      { errors: '0', warnings: 0, rules: [] },
      { errors: -1, warnings: 0, rules: [] },
      { errors: 0, warnings: 0.5, rules: [] },
      { errors: 0, warnings: Number.NaN, rules: [] },
      { warnings: 0, rules: [] },
    ];
    for (const c of bad)
      expect(
        () => judge({ quantities: pass, detail: {}, conformance: c } as unknown as Measurement),
        JSON.stringify(c),
      ).toThrow(/conformance/);
  });
  it('it is not one of the targets T1-T18, and it vetoes an otherwise ambiguous seed', () => {
    expect(at(0, 1).targets.map((t) => t.id)).not.toContain('conformance');
    const spec = { ...SPEC, checks: SPEC.checks.filter((c) => c.id === 'T4') };
    const amb = (w: number) =>
      judge(m({ pfsHr: { raw: float(0.8) } }, { errors: 0, warnings: w, rules: [] }), spec);
    expect(amb(0).decision).toBe('ambiguous');
    expect(amb(1).decision).toBe('fail');
  });
});

describe('judge x a value and its exact ratio must agree', () => {
  it('a ratio written with the wrong sign (value 10.4, exact -10.4) throws instead of judging', () => {
    const bad = { value: 10.4, exact: [-104, 10] as [number, number] };
    expect(() => judge(m({ ...base(), orrDifference: { raw: bad } }))).toThrow(/orrDifference/);
    const good = { value: 10.4, exact: [104, 10] as [number, number] };
    expect(() => judge(m({ ...base(), orrDifference: { raw: good } }))).not.toThrow();
    // The tolerance is 1e-12 relative: 1e-11 off throws, 1e-13 off does not.
    const off = (rel: number) => ({
      value: (100 / 3) * (1 + rel),
      exact: [100, 3] as [number, number],
    });
    expect(() => judge(m({ ...base(), orrSoc: { raw: off(1e-11) } }))).toThrow(/orrSoc/);
    expect(() => judge(m({ ...base(), orrSoc: { raw: off(1e-13) } }))).not.toThrow();
    // Absolute below 1: 0.5 + 1e-11 throws, 0.5 + 1e-13 does not.
    const abs = (d: number) => ({ value: 0.5 + d, exact: [1, 2] as [number, number] });
    expect(() => judge(m({ ...base(), orrSoc: { raw: abs(1e-11) } }))).toThrow(/orrSoc/);
    expect(() => judge(m({ ...base(), orrSoc: { raw: abs(1e-13) } }))).not.toThrow();
    // A double one unit in the last place away from its ratio is accepted.
    expect(() =>
      judge(m({ ...base(), orrSoc: { raw: { value: 100 / 3 + 7e-15, exact: [100, 3] } } })),
    ).not.toThrow();
  });
});

describe('judge x the decision of a seed', () => {
  /** A spec of two checks, so that the aggregation is visible. */
  const two = (scope: 'inexact' | 'all' = 'inexact'): TargetSpec => ({
    ...SPEC,
    ambiguity: { ...SPEC.ambiguity, scope },
    checks: SPEC.checks.filter((c) => c.id === 'T1' || c.id === 'T4'),
  });
  const run2 = (n: number, hr: number, spec = two()) =>
    judge(m({ randomized: { raw: int(n) }, pfsHr: { raw: float(hr) } }), spec);
  it('pass, fail, and ambiguous only when the outcome depends on the ambiguous comparison', () => {
    expect(run2(466, 0.75).decision).toBe('pass');
    expect(run2(480, 0.75).decision).toBe('fail');
    expect(run2(466, 0.8).decision).toBe('ambiguous');
    expect(run2(466, 0.8 * (1 + 1e-10)).decision).toBe('ambiguous');
    // T1 fails for sure: the ambiguous HR cannot change the outcome.
    expect(run2(480, 0.8).decision).toBe('fail');
    expect(run2(480, 0.8).ambiguous).toEqual({ raw: false, rounded: false });
  });
  it('a count on its bound is ambiguous only with scope "all" (the literal rule)', () => {
    expect(run2(460, 0.75).decision).toBe('pass');
    expect(run2(460, 0.75).ambiguousLiteral.raw).toBe(true);
    expect(run2(460, 0.75, two('all')).decision).toBe('ambiguous');
  });
  it('the decision uses the selected mode', () => {
    const spec = { ...two(), comparison: 'rounded' as const };
    expect(run2(466, 0.80049).decision).toBe('fail');
    expect(run2(466, 0.80049, spec).decision).toBe('pass');
  });
  it('a check that is not included is reported but does not decide', () => {
    const spec = {
      ...SPEC,
      checks: SPEC.checks.filter((c) => c.id === 'T1' || c.id === 'T18.screenFailRate'),
    };
    const j = judge(
      m({ randomized: { raw: int(466) }, screenFailRate: { raw: percent(30, 100) } }),
      spec,
    );
    expect(j.checks.find((c) => c.id === 'T18.screenFailRate')!.pass.raw).toBe(false);
    expect(j.decision).toBe('pass');
  });
  it('a target passes when all its included checks pass', () => {
    const j = judge(m({ ...base(), orrDifference: { raw: decimal(7.9) } }));
    expect(j.targets.find((t) => t.id === 'T12')!.pass.raw).toBe(false);
    expect(j.targets.find((t) => t.id === 'T1')!.pass.raw).toBe(true);
  });
});

describe('forest counts (T13) on a hand-made forest result', () => {
  const row = (
    field: string,
    key: string,
    n: number,
    hr: number,
    lower: number,
    upper: number,
  ): ForestRow => ({
    field,
    key,
    missing: false,
    n,
    arms: [],
    status: 'ok',
    hr,
    lower,
    upper,
  });
  const forest = (rows: ForestRow[], overall = 0.75): ForestResult => ({
    ok: true,
    type: 'forest',
    group: { population: 'ITT', base: 0, count: 0 },
    param: 'PFS',
    by: 'ADSL.TRT01P',
    reference: 'SOC',
    status: 'ok',
    excluded: { noRecord: 0, invalid: 0, missingBy: 0 },
    overall: { ...row('x', 'x', 0, overall, 0.6, 0.9), field: null },
    rows,
  });
  const counts = (rows: ForestRow[], overall?: number) => {
    const q: Record<string, Quantity> = {};
    forestQuantities(SPEC, forest(rows, overall), q);
    return q;
  };
  const v = (q: Quantity, mode: 'raw' | 'rounded') => (mode === 'raw' ? q.raw : q.rounded!).value;
  it('crossing 1 is strict: a limit equal to 1 does not cross; 0.9996 crosses raw, not rounded (1.000)', () => {
    const q = counts([
      row('A', 'a', 50, 0.8, 0.6, 1),
      row('A', 'b', 50, 0.8, 0.6, 1.2),
      row('A', 'c', 50, 1.2, 1, 1.4),
    ]);
    expect(v(q['forestCrossingOne']!, 'raw')).toBe(1);
    // Two rows sit on 1, but flipping them can only raise the count above 1: not ambiguous.
    expect(q['forestCrossingOne']!.inner!.raw).toEqual({ any: false, inexact: false });
    // Alone, a row on 1 decides the outcome (0 or 1 crossing): ambiguous.
    const alone = counts([row('A', 'a', 50, 0.8, 0.6, 1)]);
    expect(v(alone['forestCrossingOne']!, 'raw')).toBe(0);
    expect(alone['forestCrossingOne']!.inner!.raw).toEqual({ any: true, inexact: true });
    const r = counts([row('A', 'a', 50, 1.2, 0.9996, 1.4)]);
    expect([v(r['forestCrossingOne']!, 'raw'), v(r['forestCrossingOne']!, 'rounded')]).toEqual([
      1, 0,
    ]);
  });
  it('extreme: HR 0.45 and 1.40 are allowed; below / above count only with n >= 40', () => {
    const q = counts([
      row('A', 'a', 40, 0.45, 0.2, 1.1),
      row('A', 'b', 40, 1.4, 0.9, 2),
      row('A', 'c', 40, 0.4499, 0.2, 1.1),
      row('A', 'd', 39, 0.3, 0.1, 1.1),
      row('A', 'e', 40, 1.4001, 0.9, 2),
    ]);
    expect(v(q['forestExtreme']!, 'raw')).toBe(2);
    // Rounded: 0.4499 -> 0.450, 1.4001 -> 1.400: both allowed.
    expect(v(q['forestExtreme']!, 'rounded')).toBe(0);
    // Two rows are outside for sure: the rows on 0.45 and 1.40 cannot change the outcome.
    expect(q['forestExtreme']!.inner!.raw.inexact).toBe(false);
    const edge = counts([row('A', 'a', 40, 0.45, 0.2, 1.1), row('A', 'b', 39, 0.3, 0.1, 1.1)]);
    expect(v(edge['forestExtreme']!, 'raw')).toBe(0);
    expect(edge['forestExtreme']!.inner!.raw).toEqual({ any: true, inexact: true });
    // The rounded mode looks at the rounding boundaries 0.4495 / 0.4505, not at 0.45 itself.
    expect(edge['forestExtreme']!.inner!.rounded.any).toBe(false);
  });
  it('spread: more than 0.03 from the overall HR; exactly 0.03 apart (rounded) does not count', () => {
    const q = counts(
      [row('A', 'a', 50, 0.78, 0.6, 1.1), row('A', 'b', 50, 0.7799, 0.6, 1.1)],
      0.75,
    );
    // raw: |0.78 - 0.75| = 0.030000000000000027 > 0.03 on the doubles, and flagged as ambiguous.
    expect(v(q['forestAwayFromOverall']!, 'raw')).toBe(1);
    expect(q['forestAwayFromOverall']!.inner!.raw.any).toBe(true);
    expect(v(q['forestAwayFromOverall']!, 'rounded')).toBe(0);
    const w = counts([row('A', 'a', 50, 0.7811, 0.6, 1.1)], 0.75);
    expect([
      v(w['forestAwayFromOverall']!, 'raw'),
      v(w['forestAwayFromOverall']!, 'rounded'),
    ]).toEqual([1, 1]);
    const none = counts(
      [row('A', 'a', 50, 0.76, 0.6, 1.1), row('A', 'b', 50, 0.73, 0.6, 1.1)],
      0.75,
    );
    expect(v(none['forestAwayFromOverall']!, 'raw')).toBe(0);
  });
  it('rows that cannot be estimated take part in no condition and are listed', () => {
    const empty = {
      ...row('ADSL.ECOGBL', '2', 0, 0, 0, 0),
      status: 'empty' as const,
      hr: null,
      lower: null,
      upper: null,
    };
    const q: Record<string, Quantity> = {};
    const d = forestQuantities(SPEC, forest([empty, row('A', 'a', 50, 2, 1.5, 3)]), q);
    expect(d.notEstimable).toEqual(['ADSL.ECOGBL=2:empty']);
    expect(v(q['forestCrossingOne']!, 'raw')).toBe(0);
    expect(v(q['forestExtreme']!, 'raw')).toBe(1);
  });
});

describe('TEAE counts (T16, T17) on a hand-made Safety population', () => {
  // 20 SOC subjects and 2 KVR subjects, all dosed; one randomized but never dosed (not SAF).
  const SOC = 'Chemotherapy + Biologic';
  const KVR = 'KVR-3318 + Chemotherapy + Biologic';
  const subj = (i: number, arm: string, saf = 'Y') => ({
    USUBJID: `S${i}`,
    ITTFL: 'Y',
    SAFFL: saf,
    TRT01P: arm,
    TRT01A: saf === 'Y' ? arm : null,
  });
  const ADSL = [
    ...Array.from({ length: 20 }, (_, i) => subj(i, SOC)),
    subj(20, KVR),
    subj(21, KVR),
    subj(22, SOC, 'N'),
  ];
  const ae = (i: number, term: string, grade: number, te: 'Y' | null = 'Y') => ({
    USUBJID: `S${i}`,
    AEDECOD: term,
    ATOXGRN: grade,
    TRTEMFL: te,
  });
  const ADAE = [
    // Nausea 4 of 20 = 20%: not above 20. Vomiting 5 of 20 = 25%: above. Fever 1 of 20 = 5%: not below 5.
    ...[0, 1, 2, 3].map((i) => ae(i, 'Nausea', 1)),
    ...[0, 1, 2, 3, 4].map((i) => ae(i, 'Vomiting', 3)),
    ae(5, 'Fever', 2),
    // Not treatment-emergent: counts for nothing. Never dosed: not in SAF.
    ...[6, 7, 8, 9, 10, 11].map((i) => ae(i, 'Cough', 4, null)),
    ae(22, 'Cough', 4),
    ae(20, 'Diarrhoea', 3),
  ];
  const q: Record<string, Quantity> = {};
  const d = teaeQuantities(SPEC, prepare({ datasets: { ADSL, ADAE } }), q);
  it('incidences per arm with the Safety denominators', () => {
    expect(d.safety).toEqual({ [KVR]: 2, [SOC]: 20, null: 0 });
    expect(q['teaeAnySoc']!.raw.exact).toEqual([600, 20]);
    expect(q['teaeAnyKvr']!.raw.exact).toEqual([100, 2]);
    expect(q['teaeGrade3Soc']!.raw.exact).toEqual([500, 20]);
    expect(q['teaeGrade3Kvr']!.raw.exact).toEqual([100, 2]);
  });
  it('a term at exactly 20% is not "> 20%"; a term at exactly 5% is not "< 5%"', () => {
    expect(q['teaeTermsOver20']!.raw.value).toBe(1);
    // 38 terms, 3 of them at 5% or more.
    expect(q['teaeTermsUnder5Share']!.raw.exact).toEqual([3500, 38]);
    expect(q['teaeTermsOver20']!.inner!.raw.any).toBe(true);
    expect(q['teaeTermsOver20']!.inner!.raw.inexact).toBe(false);
  });
});
