import type { PipelineResult } from '../../pipeline/index.ts';

/** The three layers whose fingerprints are compared with spec/golden/. */
export const LAYERS = ['cdash', 'sdtm', 'adam'] as const;
export type Layer = (typeof LAYERS)[number];
export type Hashes = Record<Layer, string>;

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
      hashes: Hashes;
      timing: WorkerTiming;
    }
  | { type: 'error'; message: string };
