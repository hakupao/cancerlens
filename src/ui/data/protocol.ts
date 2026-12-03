import type { Issue, RuleResult } from '../../pipeline/conformance/index.ts';
import type { PipelineResult } from '../../pipeline/index.ts';

/** The three layers whose fingerprints are compared with spec/golden/. */
export const LAYERS = ['cdash', 'sdtm', 'adam'] as const;
export type Layer = (typeof LAYERS)[number];
export type Hashes = Record<Layer, string>;
export type SpecHashes = { sdtm: string; adam: string };

/** The findings of one rule the worker sends at most; `RuleResult.issues` counts them all. */
export const ISSUE_CAP = 50;

/** The first ISSUE_CAP findings of each rule, in order: a message stays small whatever the data. */
export function capIssues(issues: readonly Issue[]): Issue[] {
  const shown = new Map<string, number>();
  return issues.filter((i) => {
    const n = shown.get(i.rule) ?? 0;
    shown.set(i.rule, n + 1);
    return n < ISSUE_CAP;
  });
}

/** Milliseconds spent in the worker per stage. */
export interface WorkerTiming {
  pipeline: number;
  conformance: number;
  hash: number;
}

/** What the data worker posts back: `started` once its code has loaded, then either the data or
 * the reason it failed. */
export type WorkerMessage =
  | { type: 'started' }
  | {
      type: 'ready';
      seed: number;
      data: PipelineResult;
      conformance: { ERROR: number; WARNING: number; INFO: number };
      /** Every rule's result, in catalog order, and its first ISSUE_CAP findings (the pipeline
       * page lists them). */
      rules: RuleResult[];
      issues: Issue[];
      hashes: Hashes;
      /** Fingerprints of the mapping and derivation specifications the worker ran. */
      specs: SpecHashes;
      timing: WorkerTiming;
    }
  | { type: 'error'; message: string };
