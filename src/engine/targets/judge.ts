/**
 * The seed-selection judge: every check of spec/seed-targets.json compared with its measured
 * quantity, in both comparison modes (raw and rounded), with the ambiguity flags. The decision
 * uses the mode the spec selects. Kept apart from measure.ts, so that the comparison of a value
 * with its bounds is tested on hand-made quantities.
 */
import { runConformance, type PipelineResult } from '../../pipeline/index.ts';
import { prepare } from '../query/prepare.ts';
import {
  assertConsistent,
  compare,
  decimal,
  decisionPoints,
  near,
  round,
  type Num,
} from './exact.ts';
import { measure, type Detail, type Measurement, type Quantity } from './measure.ts';
import { placesOf, SEED_TARGETS, type Check, type Mode, type TargetSpec } from './spec.ts';

export const MODES = ['raw', 'rounded'] as const;

export interface CheckResult {
  id: string;
  target: string;
  quantity: string;
  include: boolean;
  /** The raw value (a double) and its exact ratio when there is one. */
  value: number | null;
  exact: [number, number] | null;
  /** The value of the rounded mode. */
  rounded: number | null;
  /** Why the value is null (not-reached, or a status). */
  reason?: string;
  pass: Record<Mode, boolean>;
  /** A compared value within the relative tolerance of a decision point (the literal rule). */
  near: Record<Mode, boolean>;
  /** near, restricted to the values the ambiguity scope covers. */
  ambiguous: Record<Mode, boolean>;
}

/** The ERROR and WARNING findings of a seed's conformance report, and the rules that raised them. */
export interface ConformanceCount {
  errors: number;
  warnings: number;
  rules: string[];
}

export interface TargetResult {
  id: string;
  pass: Record<Mode, boolean>;
  ambiguous: Record<Mode, boolean>;
}

export interface Judgement {
  comparison: Mode;
  checks: CheckResult[];
  /** T1..T18: a target passes when all its included checks pass. */
  targets: TargetResult[];
  /** Every included check passes, and the conformance condition holds. */
  pass: Record<Mode, boolean>;
  /** The conformance condition: the findings of the seed's conformance report. */
  conformance: ConformanceCount & { pass: boolean };
  /** The outcome depends on an ambiguous comparison: some included check is ambiguous and
   * every other included check, and the conformance condition, passes. */
  ambiguous: Record<Mode, boolean>;
  /** The same with the literal rule (every compared value can be ambiguous). */
  ambiguousLiteral: Record<Mode, boolean>;
  /** In the selected comparison mode. */
  decision: 'pass' | 'fail' | 'ambiguous';
  detail: Detail;
}

/** The value a check compares in a mode. */
function valueIn(q: Quantity, mode: Mode, places: number | null): Num {
  if (mode === 'raw') return q.raw;
  if (q.rounded) return q.rounded;
  return places === null ? q.raw : round(q.raw, places);
}

function evaluate(spec: TargetSpec, check: Check, qs: Record<string, Quantity>, mode: Mode) {
  const q = qs[check.quantity];
  if (!q) throw new Error(`${check.id}: quantity ${check.quantity} not measured`);
  const places = placesOf(spec, check.round);
  const tol = spec.ambiguity.relative;
  const v = valueIn(q, mode, places);
  // Closeness is judged on the unrounded value (a derived count has no other).
  const probe = (x: Quantity, xv: Num) =>
    mode === 'rounded' && !x.rounded ? x.raw.value : xv.value;
  let pass = false;
  let close = false;
  if (v.value === null) pass = check.notReached === 'pass' && q.reason === 'not-reached';
  else {
    pass = true;
    if (check.greaterThan !== undefined) {
      const other = qs[check.greaterThan];
      if (!other) throw new Error(`${check.id}: quantity ${check.greaterThan} not measured`);
      const o = valueIn(other, mode, places);
      if (o.value === null) pass = false;
      else {
        pass = compare(v, o) > 0;
        close = near(probe(q, v) as number, probe(other, o) as number, tol);
      }
    }
    for (const [b, below] of [
      [check.lower, true],
      [check.upper, false],
    ] as const) {
      if (!b) continue;
      const c = compare(v, decimal(b.value));
      if (below ? c < 0 || (c === 0 && !b.inclusive) : c > 0 || (c === 0 && !b.inclusive))
        pass = false;
      const at = decisionPoints(b.value, mode === 'raw' ? null : places);
      if (at.some((x) => near(probe(q, v) as number, x, tol))) close = true;
    }
  }
  const inner = q.inner?.[mode];
  const anyNear = close || (inner?.any ?? false);
  const inexactNear = (close && check.kind === 'float') || (inner?.inexact ?? false);
  return {
    value: v,
    pass,
    near: anyNear,
    ambiguous: spec.ambiguity.scope === 'all' ? anyNear : inexactNear,
  };
}

const both = <T>(f: (m: Mode) => T): Record<Mode, T> => ({ raw: f('raw'), rounded: f('rounded') });

/** Judge measured quantities against the spec. */
export function judge(m: Measurement, spec: TargetSpec = SEED_TARGETS): Judgement {
  for (const [name, q] of Object.entries(m.quantities)) {
    assertConsistent(q.raw, name);
    if (q.rounded) assertConsistent(q.rounded, `${name} (rounded)`);
  }
  const checks: CheckResult[] = spec.checks.map((c) => {
    const r = both((mode) => evaluate(spec, c, m.quantities, mode));
    const q = m.quantities[c.quantity]!;
    return {
      id: c.id,
      target: c.target,
      quantity: c.quantity,
      include: c.include !== false,
      value: q.raw.value,
      exact: q.raw.exact,
      rounded: r.rounded.value.value,
      ...(q.reason ? { reason: q.reason } : {}),
      pass: both((mode) => r[mode].pass),
      near: both((mode) => r[mode].near),
      ambiguous: both((mode) => r[mode].ambiguous),
    };
  });
  const used = checks.filter((c) => c.include);
  const cf = m.conformance;
  // The counts come from the caller (judgeSeed, or a test): anything but two non-negative whole
  // numbers is a programming error, never a clean report.
  if (typeof cf !== 'object' || cf === null) throw new Error('conformance counts missing');
  for (const k of ['errors', 'warnings'] as const) {
    const v: unknown = cf[k];
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0)
      throw new Error(`conformance ${k} must be a non-negative whole number, got ${String(v)}`);
  }
  const conformance = {
    ...cf,
    pass: cf.errors <= spec.conformance.errors && cf.warnings <= spec.conformance.warnings,
  };
  const depends = (flagOf: (c: CheckResult, mode: Mode) => boolean) =>
    both(
      (mode) =>
        conformance.pass &&
        used.some((c) => flagOf(c, mode)) &&
        used.every((c) => c.pass[mode] || flagOf(c, mode)),
    );
  const ids = [...new Set(spec.checks.map((c) => c.target))];
  const targets = ids.map((id) => {
    const of = used.filter((c) => c.target === id);
    return {
      id,
      pass: both((mode) => of.every((c) => c.pass[mode])),
      ambiguous: both((mode) => of.some((c) => c.ambiguous[mode])),
    };
  });
  const pass = both((mode) => conformance.pass && used.every((c) => c.pass[mode]));
  const ambiguous = depends((c, mode) => c.ambiguous[mode]);
  const mode = spec.comparison;
  return {
    comparison: mode,
    checks,
    targets,
    conformance,
    pass,
    ambiguous,
    ambiguousLiteral: depends((c, md) => c.near[md]),
    decision: ambiguous[mode] ? 'ambiguous' : pass[mode] ? 'pass' : 'fail',
    detail: m.detail,
  };
}

/** The conformance report of a seed, counted for the conformance condition. */
export function conformanceCount(data: PipelineResult): ConformanceCount {
  const r = runConformance(data);
  return {
    errors: r.totals.ERROR,
    warnings: r.totals.WARNING,
    rules: r.rules.filter((x) => x.issues > 0 && x.severity !== 'INFO').map((x) => x.id),
  };
}

/**
 * Measure and judge one seed: the pipeline's output (CDASH, SDTM, ADaM). The conformance
 * rules run here, on the same data, so that no caller (the scan, the data-pipeline page) can
 * leave the conformance condition out.
 */
export function judgeSeed(data: PipelineResult, spec: TargetSpec = SEED_TARGETS): Judgement {
  return judge({ ...measure(prepare(data.adam), spec), conformance: conformanceCount(data) }, spec);
}
