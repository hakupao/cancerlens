/** The seed-selection targets, spec/seed-targets.json (shape: spec/seed-targets.schema.json). */
import SPEC_JSON from '../../../spec/seed-targets.json' with { type: 'json' };

export type Mode = 'raw' | 'rounded';
export type RoundKey = 'none' | 'hr' | 'p' | 'months' | 'percent';

export interface Bound {
  value: number;
  inclusive: boolean;
}

export interface Threshold {
  op: '' | '<' | '>' | '≤' | '≥' | '±';
  value: number;
}

export interface Check {
  id: string;
  target: string;
  quantity: string;
  description: string;
  kind: 'count' | 'ratio' | 'float';
  round: RoundKey;
  unit: string;
  include?: boolean;
  lower?: Bound;
  upper?: Bound;
  greaterThan?: string;
  notReached?: 'pass' | 'fail';
  params?: Record<string, unknown>;
  doc: { section: '5.1' | '6'; column?: 'basis'; row: string; span: string; tokens: string[] };
}

export interface TargetSpec {
  title: string;
  description: string;
  version: number;
  studyDesignRevision: number;
  comparison: Mode;
  comparisonModes: Record<Mode, string>;
  rounding: { hr: number; p: number; months: number; percent: number; ties: string };
  ambiguity: {
    relative: number;
    scope: 'inexact' | 'all';
    scopes: Record<'inexact' | 'all', string>;
    description: string;
  };
  daysPerMonth: number;
  scan: { start: number; description: string };
  conformance: { errors: number; warnings: number; description: string };
  checks: Check[];
  notChecked: { section: string; row: string; span: string; reason: string }[];
}

export const SEED_TARGETS = SPEC_JSON as unknown as TargetSpec;

/** Decimal places of a check's rounding in the rounded mode (null: not rounded). */
export const placesOf = (spec: TargetSpec, round: RoundKey): number | null =>
  round === 'none' ? null : spec.rounding[round];

/** A threshold of a check's params. */
export function threshold(check: Check, name: string): Threshold {
  const t = check.params?.[name] as Threshold | undefined;
  if (!t || typeof t.value !== 'number') throw new Error(`${check.id}: params.${name} missing`);
  return t;
}

/** The check that measures a quantity (the first, when several share it). */
export function checkOf(spec: TargetSpec, quantity: string): Check {
  const c = spec.checks.find((x) => x.quantity === quantity);
  if (!c) throw new Error(`no check measures ${quantity}`);
  return c;
}
