// Groups and conditions: validate, canonicalize, prepare, evaluate (docs/request-protocol.md §1).
export { canonicalize } from './canonical.ts';
export { catalogOf, type Catalog, type FieldInfo } from './catalog.ts';
export { evaluate } from './evaluate.ts';
/** The value order of every bucket list and of the data table: numbers, then strings by code point. */
export { compareValues } from './order.ts';
export { prepare, type Prepared, type TableSet } from './prepare.ts';
export { matchRecords, type MatchResult } from './records.ts';
export { validate } from './validate.ts';
export {
  LIMITS,
  OPS,
  POPULATIONS,
  type CanonicalResult,
  type Condition,
  type ErrorCode,
  type EvaluateResult,
  type Group,
  type Leaf,
  type NodeCount,
  type Op,
  type Population,
  type QueryError,
  type Range,
} from './types.ts';
