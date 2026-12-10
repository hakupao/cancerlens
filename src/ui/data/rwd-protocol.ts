import type { RwdAnl, RwdConformanceResult, RwdVisits } from '../../pipeline/rwd/index.ts';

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
 * analysis datasets with the three layers' fingerprints and the conformance results, or the
 * reason it failed. Only the analysis layer travels: the source and CDM layers (about 52 MB of
 * the 56 MB as JSON) stay in the worker, which fingerprints them there (Step 44a measured the
 * main thread's cost of receiving the whole data). The one exception is the visit dates of the
 * CDM, for the patient timeline (Step 44c): three typed arrays (`visits`, about 270 kB),
 * transferred, not copied, and each person's source identifier (to find a patient's visits). The worker is started only by the cohort's pages (lazy: other pages
 * never pay for it).
 */
export type RwdWorkerMessage =
  | { type: 'started' }
  | {
      type: 'ready';
      seed: number;
      anl: RwdAnl;
      /** Every patient's visit dates and kinds, by ADSL row (`pipeline/rwd/visits.ts`). */
      visits: RwdVisits;
      conformance: RwdConformanceResult['totals'];
      rules: RwdConformanceResult['rules'];
      /** At most this many findings per rule (RwdConformanceResult.rules counts them all). */
      issues: RwdConformanceResult['issues'];
      hashes: RwdHashes;
      timing: RwdWorkerTiming;
    }
  | { type: 'error'; message: string };

export const RWD_ISSUE_CAP = 50;
