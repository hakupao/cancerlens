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

/** Milliseconds spent in the worker per stage: generating the data (`ready`), then checking it
 * (`checked`). */
export interface WorkerTiming {
  pipeline: number;
}
export interface CheckTiming {
  conformance: number;
  hash: number;
}

/** What the pages need of SDTM and CDASH before those layers themselves (Step 56b): computed in
 * the worker, sent with ADaM. The data page builds its tables' metadata and its address checks
 * from them, the pipeline page its record counts. */
export interface LayerSummary {
  /** DM's USUBJID, in dataset order. */
  subjects: string[];
  /** Each visit name's VISITNUM (SV), in the order first met. */
  visits: [string, number][];
  /** Each table's columns, as the keys of its first row (none for a table with no row). */
  columns: { cdash: Record<string, string[]>; sdtm: Record<string, string[]> };
  /** Each table's number of records. */
  records: { cdash: Record<string, number>; sdtm: Record<string, number> };
  cdashMeta: PipelineResult['cdash']['meta'];
}

/** The data sent at once: ADaM and the summary of the other two layers. */
export interface TrialData {
  adam: PipelineResult['adam'];
  summary: LayerSummary;
}

/** SDTM and CDASH, sent when a page asks for them (`layers`). */
export type TrialLayers = Pick<PipelineResult, 'sdtm' | 'cdash'>;

/** What the page asks the data worker for: SDTM and CDASH. */
export type PageMessage = { type: 'layers' };

/** What the data worker posts back: `started` once its code has loaded, then the data (`ready`)
 * or the reason it failed (`error`). After the data (Step 55a: shown first, checked after), the
 * checks of the same data (`checked`) or the reason they could not finish (`checkFailed`). The
 * data is ADaM and a summary of SDTM and CDASH; those two layers come when the page asks
 * (`layers` or `layersFailed`, Step 56b). */
export type WorkerMessage =
  | { type: 'started' }
  | { type: 'ready'; seed: number; data: TrialData; timing: WorkerTiming }
  | {
      type: 'checked';
      conformance: { ERROR: number; WARNING: number; INFO: number };
      /** Every rule's result, in catalog order, and its first ISSUE_CAP findings (the pipeline
       * page lists them). */
      rules: RuleResult[];
      issues: Issue[];
      hashes: Hashes;
      /** Fingerprints of the mapping and derivation specifications the worker ran. */
      specs: SpecHashes;
      timing: CheckTiming;
    }
  | { type: 'checkFailed'; message: string }
  | { type: 'error'; message: string }
  // on request, any time after the checks: SDTM and CDASH, or why they could not be sent
  | ({ type: 'layers' } & TrialLayers)
  | { type: 'layersFailed'; message: string };
