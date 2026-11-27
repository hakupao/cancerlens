// Requests on groups: aggregate and flow (docs/request-protocol.md §2, §3).
export { bucketCondition, type BucketConditionResult } from './condition.ts';
export { canonicalizeRequest, REQUEST_TYPES, run, validateRequest } from './run.ts';
export {
  REQUEST_LIMITS,
  type AggregateRequest,
  type AggregateResult,
  type Bins,
  type Bucket,
  type Cell,
  type Dimension,
  type DimensionResult,
  type FlowRequest,
  type FlowResult,
  type GroupSize,
  type Interval,
  type Key,
  type Metric,
  type MetricValue,
  type RequestError,
  type RequestErrorCode,
  type RequestKeyResult,
  type RunResult,
  type Summary,
} from './types.ts';
