// Conformance rules on the pipeline output, and the dirty-data demonstration. See ../README.md.
export { ASSERTIONS, coverage, NOT_A_RULE, RULES } from './catalog.ts';
export { runConformance } from './run.ts';
export {
  DEFECT_KINDS,
  DEFECTS,
  detection,
  injectDefects,
  type DefectKind,
  type InjectedDefect,
  type InjectOptions,
} from './inject.ts';
export { bestOverallResponse, recist } from './recist.ts';
export type {
  ConformanceInput,
  ConformanceResult,
  Issue,
  Layer,
  RuleDef,
  RuleResult,
  Severity,
} from './types.ts';
