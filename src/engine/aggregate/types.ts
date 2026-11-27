/**
 * Requests and results (docs/request-protocol.md §2, §3). A request is plain JSON
 * `{ v: 1, type, group, ... }`; these types say what a valid one looks like, validation says
 * what is wrong with anything else.
 */
import type { Kind, Value } from '../fields.ts';
import type { AnalysisResult } from '../analysis/types.ts';
import type { ErrorCode, Group, GroupSize } from '../query/types.ts';

export type { GroupSize };

/** Codes added by requests; the group's own codes (§1.8) keep their meaning. */
export type RequestErrorCode =
  | ErrorCode
  | 'REQUEST_TYPE'
  | 'SOURCE'
  | 'WHERE_SOURCE'
  | 'DIM_COUNT'
  | 'DIM_KIND'
  | 'BINS'
  | 'INTERVAL'
  | 'METRIC'
  | 'OPTION'
  | 'TOO_MANY_BUCKETS'
  | 'BUCKET_KEY'
  | 'PARAM'
  | 'REFERENCE';

export interface RequestError {
  code: RequestErrorCode;
  /** Where in the request, e.g. `by[1].bins.width` or `group.where.and[0]`; `` for the request. */
  path: string;
  /** English, for developers and the Inspector; the UI translates `code`. */
  message: string;
}

export type Interval = 'week' | 'month' | 'quarter' | 'year';

export type Bins = { width: number; origin?: number } | { breaks: number[] };

export interface Dimension {
  field: string;
  /** number fields: required. */
  bins?: Bins;
  /** date fields: required. */
  interval?: Interval;
  /** Return buckets that no unit falls in (default true). */
  empty?: boolean;
  /** Return the missing bucket (default true). */
  missing?: boolean;
}

export type Metric = { count: 'subjects' | 'records' } | { summary: string };

export interface AggregateRequest {
  v: 1;
  type: 'aggregate';
  group: Group;
  /** The subject dataset (ADSL) or a record-level dataset. */
  source: string;
  /** Record-level sources only: a condition on the source's records (§1.6 grammar). */
  where?: unknown;
  by: Dimension[];
  metric: Metric;
}

export interface FlowRequest {
  v: 1;
  type: 'flow';
  group: Group;
  steps: string[];
  missing?: 'bucket' | 'drop';
}

/** A bucket key: a value, a bin number, a period start, `"below"` / `"above"`, or null (missing). */
export type Key = Value;

export interface Summary {
  n: number;
  missing: number;
  mean: number | null;
  sd: number | null;
  median: number | null;
  q1: number | null;
  q3: number | null;
  min: number | null;
  max: number | null;
}

export type MetricValue = number | Summary;

export interface Bucket {
  key: Key;
  /** Distinct subjects of the units in this bucket. */
  subjects: number;
  /** The metric over this bucket (the margin). */
  value: MetricValue;
  /** Subject-level dimensions: group subjects in this bucket, with or without records. */
  total?: number;
  /** number buckets. */
  min?: number | null;
  max?: number | null;
  minIncluded?: boolean;
  maxIncluded?: boolean;
  /** date buckets: first and last day, ISO. */
  from?: string;
  to?: string;
}

export interface DimensionResult {
  field: string;
  kind: Kind;
  level: 'subject' | 'record';
  buckets: Bucket[];
}

export interface Cell {
  key: Key[];
  subjects: number;
  value: MetricValue;
}

export interface AggregateResult {
  ok: true;
  type: 'aggregate';
  group: GroupSize;
  source: string;
  metric: Metric;
  dims: DimensionResult[];
  /** Every combination of the returned buckets, the first dimension outermost. */
  cells: Cell[];
  /** The metric over every unit. */
  total: { subjects: number; value: MetricValue };
}

export interface FlowResult {
  ok: true;
  type: 'flow';
  group: GroupSize;
  missing: 'bucket' | 'drop';
  steps: { field: string; subjects: number }[];
  nodes: { step: number; key: Key; subjects: number }[];
  links: { step: number; from: Key; to: Key; subjects: number }[];
}

export type RunResult =
  AggregateResult | FlowResult | AnalysisResult | { ok: false; errors: RequestError[] };

export type RequestKeyResult = { ok: true; key: string } | { ok: false; errors: RequestError[] };

/** Limits that keep any request finite and cheap. */
export const REQUEST_LIMITS = {
  /** Dimensions of an aggregate. */
  dims: 2,
  /** Buckets of one dimension (missing and overflow buckets included). */
  buckets: 1000,
  /** Cells of one aggregate (the product of the bucket counts). */
  cells: 10000,
  /** Entries of a breaks list: n breaks give n + 2 buckets (below, n - 1 intervals, above,
   * missing), so 998 is the most that fits `buckets` whatever the data. */
  breaks: 998,
  /** Steps of a flow (at least 2). */
  steps: 5,
} as const;
