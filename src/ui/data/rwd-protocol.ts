import type { RwdConformanceResult, RwdData } from '../../pipeline/rwd/index.ts';

/** The three cohort layers whose fingerprints are compared with spec/golden/rwd-*.json. */
export const RWD_LAYERS = ['src', 'cdm', 'anl'] as const;
export type RwdLayer = (typeof RWD_LAYERS)[number];
export type RwdHashes = Record<RwdLayer, string>;

/** Milliseconds spent in the cohort worker per stage. */
export interface RwdWorkerTiming {
  generate: number;
  conformance: number;
  hash: number;
}

/**
 * What the cohort worker (rwd.worker.ts) posts back: `started` once its code has loaded, then the
 * data with its fingerprints and conformance results, or the reason it failed. The worker is
 * started only by pages that show the cohort (lazy: other pages never pay for it).
 */
export type RwdWorkerMessage =
  | { type: 'started' }
  | {
      type: 'ready';
      seed: number;
      data: RwdData;
      conformance: RwdConformanceResult['totals'];
      rules: RwdConformanceResult['rules'];
      /** At most this many findings per rule (RwdConformanceResult.rules counts them all). */
      issues: RwdConformanceResult['issues'];
      hashes: RwdHashes;
      timing: RwdWorkerTiming;
    }
  | { type: 'error'; message: string };

export const RWD_ISSUE_CAP = 50;
