/**
 * Groups and conditions (docs/request-protocol.md §1). A group is plain JSON:
 * `{ v: 1, population, where }`. The engine reads any input defensively: these types say what a
 * valid group looks like, `validate()` says what is wrong with anything else.
 */
import type { Kind, Value } from '../fields.ts';

export type Population = 'SCREENED' | 'ITT' | 'SAF' | 'RSEVAL';
export const POPULATIONS: readonly Population[] = ['SCREENED', 'ITT', 'SAF', 'RSEVAL'];

export type Op = 'in' | 'notIn' | 'between' | 'lt' | 'gt' | 'is' | 'isMissing' | 'notMissing';

/** The operators of each kind. Small and orthogonal: a one-ended `between` is >= or <=. */
export const OPS: Readonly<Record<Kind, readonly Op[]>> = {
  category: ['in', 'notIn', 'isMissing', 'notMissing'],
  ordinal: ['in', 'between', 'isMissing', 'notMissing'],
  flag: ['is', 'isMissing', 'notMissing'],
  number: ['between', 'lt', 'gt', 'isMissing', 'notMissing'],
  date: ['between', 'isMissing', 'notMissing'],
};

export interface Range<T> {
  min?: T;
  max?: T;
}

export type Leaf =
  | { field: string; op: 'in' | 'notIn'; value: Value[] }
  | { field: string; op: 'between'; value: Range<Value> }
  | { field: string; op: 'lt' | 'gt'; value: number }
  | { field: string; op: 'is'; value: 'Y' | 'N' }
  | { field: string; op: 'isMissing' | 'notMissing' };

export type Condition =
  | { and: Condition[] }
  | { or: Condition[] }
  | { not: Condition }
  | { exists: string; where: Condition; atLeast?: number }
  | Leaf;

export interface Group {
  v: 1;
  population: Population;
  where: Condition;
}

export type ErrorCode =
  | 'UNREADABLE'
  | 'VERSION'
  | 'POPULATION'
  | 'UNKNOWN_KEY'
  | 'MISSING_KEY'
  | 'NODE_SHAPE'
  | 'UNKNOWN_FIELD'
  | 'UNKNOWN_OP'
  | 'OP_KIND'
  | 'VALUE_TYPE'
  | 'VALUE_NOT_ALLOWED'
  | 'EMPTY'
  | 'DATE_INVALID'
  | 'RANGE_REVERSED'
  | 'EXISTS_DATASET'
  | 'EXISTS_NESTED'
  | 'FIELD_DATASET'
  | 'RECORD_FIELD'
  | 'AT_LEAST'
  | 'TOO_DEEP'
  | 'TOO_LARGE';

export interface QueryError {
  code: ErrorCode;
  /** Where in the group, e.g. `where.and[1].value.min`; `` for the group itself. */
  path: string;
  /** English, for developers and the Inspector; the UI translates `code`. */
  message: string;
}

/** Subjects of one node, evaluated on its own and intersected with the population. */
export interface NodeCount {
  path: string;
  subjects: number;
  /** Record-level nodes (inside `exists`, and `exists` itself): the matching records of the
   * subjects counted here. */
  records?: number;
}

/** The size of a request's group: its population and the subjects in it. */
export interface GroupSize {
  population: Population;
  /** Subjects in the population. */
  base: number;
  /** Subjects in the group. */
  count: number;
}

export type EvaluateResult =
  | {
      ok: true;
      population: Population;
      /** Subjects in the population. */
      base: number;
      count: number;
      /** USUBJIDs of population ∩ condition, in subject-table (ADSL) row order. */
      subjects: string[];
      /** One entry per node, in document order (pre-order). */
      nodes: NodeCount[];
    }
  | { ok: false; errors: QueryError[] };

export type CanonicalResult = { ok: true; key: string } | { ok: false; errors: QueryError[] };

/** Limits that keep any input finite and cheap. */
export const LIMITS = {
  /** Nesting of and / or / not / exists; the root condition is depth 1. */
  depth: 12,
  /** Nodes in one group. */
  nodes: 500,
  /** Entries of one `in` / `notIn` list. */
  list: 1000,
  /** Largest `atLeast`. */
  atLeast: 10000,
  /** Errors reported for one group (the rest are dropped). */
  errors: 50,
} as const;
