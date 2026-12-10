'use client';

/**
 * The OSKELAN-RW cohort's data as the shell sees it: state only. The tool strip, the footer and
 * the data status read it on the cohort's pages; only those pages fill it (`rwd-start.ts`, which
 * starts the cohort worker and is imported by them alone), so the trial's pages never load the
 * cohort's code and never pay for its generation (F1).
 */
import { create } from 'zustand';
import type { RwdAnl } from '../../pipeline/rwd/analysis.ts';
import type { RwdVisits } from '../../pipeline/rwd/visits.ts';
import type { RwdLayer } from './rwd-protocol.ts';
import type { DataError } from './store.ts';

export interface RwdLayerCheck {
  layer: RwdLayer;
  actual: string;
  expected: string;
  match: boolean;
}

export interface RwdState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: DataError | null;
  /** Technical detail of a failure, shown under the readable message. */
  detail: string | null;
  seed: number | null;
  /** The analysis datasets (the worker sends this layer only; Step 44a, review m7). */
  anl: RwdAnl | null;
  /** Every patient's visit dates (the patient timeline; Step 44c). */
  visits: RwdVisits | null;
  /** Patients of the cohort's current group, once its pages have counted it (`rwd-select.ts`);
   * the strip shows it. */
  groupCount: number | null;
  /** Totals by severity and the number of rules run. */
  conformance: { errors: number; warnings: number; info: number; rules: number } | null;
  checks: RwdLayerCheck[] | null;
  /** Worker stages and the whole wait as the page saw it, in ms. */
  timing: { generate: number; conformance: number; hash: number; total: number } | null;
}

export const useRwd = create<RwdState>()(() => ({
  status: 'idle',
  error: null,
  detail: null,
  seed: null,
  anl: null,
  visits: null,
  groupCount: null,
  conformance: null,
  checks: null,
  timing: null,
}));
