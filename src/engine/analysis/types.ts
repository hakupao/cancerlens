/**
 * Analysis requests and results (docs/request-protocol.md §4): Kaplan-Meier curves (`km`), a
 * two-arm time-to-event comparison (`tte`), the subgroup forest plot (`forest`) and response
 * rates (`response`). Times are in days (ADaM AVAL); DAYS_PER_MONTH converts for display.
 */
import type { Value } from '../fields.ts';
import type { Group, GroupSize } from '../query/types.ts';
import type { Cox, CoxStatus } from '../stats/cox.ts';
import type { KmQuantile, KmRow } from '../stats/km.ts';
import type { LogRankStatus } from '../stats/logrank.ts';
import type { Proportion } from '../stats/proportions.ts';

/** Days per month for display (365.25 / 12). The engine itself only uses days. */
export const DAYS_PER_MONTH = 30.4375;

export type TteParam = 'PFS' | 'OS' | 'DOR';
export type ResponseParam = 'BOR' | 'CBOR';

export interface KmRequest {
  v: 1;
  type: 'km';
  group: Group;
  param: TteParam;
  /** A subject-level category, ordinal or flag: one curve per level. */
  by?: string;
  /** Reverse Kaplan-Meier (censoring is the event): median follow-up. */
  reverse?: boolean;
  /** Times (days) of the risk table; default every 3 months from 0 to the last time. */
  riskTimes?: number[];
}

export interface TteRequest {
  v: 1;
  type: 'tte';
  group: Group;
  param: TteParam;
  by: string;
  /** The level the hazard ratio is relative to: HR = other / reference. */
  reference: Value;
  /** Stratify the log-rank test and the Cox model by STRAT1R x STRAT2R x STRAT3R. */
  stratified: boolean;
}

export interface ForestRequest {
  v: 1;
  type: 'forest';
  group: Group;
  param: TteParam;
  by: string;
  reference: Value;
  /** Subject-level categories, ordinals or flags: one row per level of each. */
  subgroups: string[];
}

export interface ResponseRequest {
  v: 1;
  type: 'response';
  group: Group;
  param: ResponseParam;
  by?: string;
  /** With two levels of `by`: the rate difference is other - reference. */
  reference?: Value;
}

/** Group subjects left out of an analysis. */
export interface Excluded {
  /** No record of the parameter (e.g. DOR for a non-responder). */
  noRecord: number;
  /** A record without a usable AVAL (finite, >= 0) or CNSR (0 / 1). */
  invalid: number;
}

export interface SurvivalSummary {
  key: Value;
  /** The `by` value is missing (key null). Without `by`: one curve, key null, missing false. */
  missing: boolean;
  n: number;
  events: number;
  /** Median and its Brookmeyer-Crowley interval (days); nulls when not reached. */
  median: KmQuantile;
}

export interface KmCurve extends SurvivalSummary {
  rows: KmRow[];
  atRisk: { t: number; n: number }[];
}

export interface KmResult {
  ok: true;
  type: 'km';
  group: GroupSize;
  param: TteParam;
  by: string | null;
  reverse: boolean;
  excluded: Excluded;
  riskTimes: number[];
  curves: KmCurve[];
}

/** ok; levels: `by` does not have exactly two non-missing levels among the analysed subjects;
 * reference: the reference is not one of them. */
export type ComparisonStatus = 'ok' | 'levels' | 'reference';

export interface HazardRatio {
  estimate: number | null;
  lower: number | null;
  upper: number | null;
}

export interface TteResult {
  ok: true;
  type: 'tte';
  group: GroupSize;
  param: TteParam;
  by: string;
  reference: Value;
  stratified: boolean;
  status: ComparisonStatus;
  excluded: Excluded & { missingBy: number };
  /** The non-missing levels present, in registry order. */
  arms: SurvivalSummary[];
  /** Number of strata used (1 when not stratified); null unless status is ok. */
  strata: number | null;
  hr: HazardRatio | null;
  cox: Cox | null;
  logRank: { status: LogRankStatus; statistic: number | null; df: number; p: number | null } | null;
}

export interface ForestRow {
  /** The subgroup field; null for the overall row. */
  field: string | null;
  key: Value;
  missing: boolean;
  n: number;
  /** Per level of `by`, the two arms in registry order. */
  arms: { key: Value; n: number; events: number }[];
  status: CoxStatus;
  hr: number | null;
  lower: number | null;
  upper: number | null;
}

export interface ForestResult {
  ok: true;
  type: 'forest';
  group: GroupSize;
  param: TteParam;
  by: string;
  reference: Value;
  status: ComparisonStatus;
  excluded: Excluded & { missingBy: number };
  overall: ForestRow | null;
  rows: ForestRow[];
}

export interface ResponseRow {
  key: Value;
  missing: boolean;
  /** Subjects of the group at this level: the denominator. */
  n: number;
  counts: { CR: number; PR: number; SD: number; PD: number; NE: number; missing: number };
  /** Objective response (CR or PR) with its Clopper-Pearson interval. */
  orr: Proportion;
}

export interface ResponseResult {
  ok: true;
  type: 'response';
  group: GroupSize;
  param: ResponseParam;
  by: string | null;
  reference: Value | null;
  rows: ResponseRow[];
  /** Only with a reference: other - reference and its Wald interval. */
  difference: {
    status: ComparisonStatus;
    other: Value | null;
    estimate: number | null;
    lower: number | null;
    upper: number | null;
  } | null;
}

export type AnalysisResult = KmResult | TteResult | ForestResult | ResponseResult;

/** Limits of the analysis requests. Data-dependent ones are run-time errors (TOO_MANY_BUCKETS). */
export const ANALYSIS_LIMITS = {
  /** Curves of a km request (levels of `by`). */
  curves: 50,
  /** Fields of a forest request. */
  subgroups: 20,
  /** Rows of a forest request. */
  forestRows: 500,
  /** Entries of riskTimes (and of the default list). */
  riskTimes: 100,
} as const;
