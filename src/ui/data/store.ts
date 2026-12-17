'use client';

/**
 * The site's one copy of the data. The shell calls `startDataFor()` on the first page and again
 * whenever the visitor moves between the trial's and the cohort's pages; it creates the Web Worker
 * once per page load (on a cohort page, after that page's first chart), and every page, language
 * and group reads the same result from this store. Navigating between pages or languages keeps
 * the JavaScript context, so nothing is generated again.
 */
import { create } from 'zustand';
import { prepare, type Prepared } from '../../engine/query/index.ts';
import type { Issue, RuleResult } from '../../pipeline/conformance/index.ts';
import type { PipelineResult } from '../../pipeline/index.ts';
import type { Section } from '../shell/pages.ts';
import {
  LAYERS,
  type Hashes,
  type Layer,
  type SpecHashes,
  type WorkerMessage,
} from './protocol.ts';

export interface LayerCheck {
  layer: Layer;
  actual: string;
  expected: string;
  match: boolean;
}

/** Each layer's fingerprint against the committed one. A missing or different value is a
 * mismatch, never a pass. */
export function compareHashes(actual: Hashes, expected: Partial<Hashes>): LayerCheck[] {
  return LAYERS.map((layer) => {
    const want = expected[layer] ?? '';
    return {
      layer,
      actual: actual[layer],
      expected: want,
      match: /^[0-9a-f]{64}$/.test(want) && actual[layer] === want,
    };
  });
}

export type DataError = 'unsupported' | 'failed';

/** The checks of the data shown (conformance and fingerprints), which the worker finishes after
 * the data has arrived (Step 55a): `pending` until then, `failed` when they could not finish
 * (the data stays shown; `verifyDetail` says why). */
export type Verify = 'pending' | 'done' | 'failed';

export interface DataState {
  status: 'loading' | 'ready' | 'error';
  error: DataError | null;
  /** Technical detail of a failure, shown under the readable message. */
  detail: string | null;
  seed: number | null;
  data: PipelineResult | null;
  prepared: Prepared | null;
  /** The conformance check of this data: totals by severity, every rule's result and the first
   * findings of each rule (protocol.ts ISSUE_CAP). */
  conformance: {
    errors: number;
    warnings: number;
    info: number;
    rules: RuleResult[];
    issues: Issue[];
  } | null;
  checks: LayerCheck[] | null;
  /** Fingerprints of the specifications the worker ran (protocol.ts). */
  specs: SpecHashes | null;
  /** `conformance`, `checks` and `specs` arrive with `done`; null before and after `failed`. */
  verify: Verify;
  verifyDetail: string | null;
  /** In ms: the worker's generation, the indexing and the whole wait for the data (`total`);
   * the worker's conformance and hash stages once the checks are done (null before). */
  timing: {
    pipeline: number;
    prepare: number;
    total: number;
    conformance: number | null;
    hash: number | null;
  } | null;
}

export const useData = create<DataState>()(() => ({
  status: 'loading',
  error: null,
  detail: null,
  seed: null,
  data: null,
  prepared: null,
  conformance: null,
  checks: null,
  specs: null,
  verify: 'pending',
  verifyDetail: null,
  timing: null,
}));

let started = false;

/**
 * Watchdog limits. The worker says `started` as soon as its code has loaded; a script that never
 * says it (an empty or wrong response, a hung download) fails after START_TIMEOUT_MS. Once
 * started, the data gets RUN_TIMEOUT_MS, and so do the checks after it: about 1 s on a desktop,
 * so this leaves room for a slow phone a hundred times slower before the page gives up and says
 * so.
 */
export const START_TIMEOUT_MS = 20_000;
export const RUN_TIMEOUT_MS = 120_000;

const fail = (error: DataError, detail: string) =>
  useData.setState({ status: 'error', error, detail });

/**
 * On the cohort's pages the trial's worker waits (Step 55b): those pages draw the cohort first,
 * so the trial's generation and its data message do not compete with the cohort's first chart.
 * It starts when a chart has been drawn (`startWaiting`, called by every chart), when the
 * cohort's data fails, when a trial page is opened, or at the latest after LATER_LIMIT_MS, which
 * does not need animation frames (a hidden tab draws none). The limit is well above the cohort's
 * first chart on a phone-like load (about 1.2 s at most on a 4x slower main thread, Step 55a), so
 * normally the chart comes first. Either way the trial's data is ready by the time a visitor
 * opens a trial page, or is started then.
 */
export const LATER_LIMIT_MS = 3_000;
let waiting: Hashes | null = null;

/** Start the worker at once on a trial page, or later on a cohort page (above). */
export function startDataFor(section: Section, expected: Hashes): void {
  if (section === 'trial') startData(expected);
  else if (!started && !waiting) {
    waiting = expected;
    setTimeout(startWaiting, LATER_LIMIT_MS);
  }
}

/** A start that waits happens now (nothing when none waits or the worker has started). */
export function startWaiting(): void {
  if (waiting) startData(waiting);
}

/** Start the worker unless it was already started in this page load. `expected` are the
 * committed golden fingerprints, compared with what the worker computes. */
export function startData(expected: Hashes): void {
  if (started) return;
  started = true;
  if (typeof Worker === 'undefined') {
    fail('unsupported', 'Web Workers are not available in this browser.');
    return;
  }
  const t0 = performance.now();
  let worker: Worker;
  try {
    worker = new Worker(new URL('./pipeline.worker.ts', import.meta.url));
  } catch (e) {
    fail('unsupported', e instanceof Error ? e.message : String(e));
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  // `shown`: the data is on screen, so a failure from now on is the checks' and keeps the data;
  // `over`: the worker is done (checked, or failed), later messages are ignored
  let shown = false;
  let over = false;
  const stop = (error: DataError, detail: string) => {
    clearTimeout(timer);
    worker.terminate();
    over = true;
    if (shown) useData.setState({ verify: 'failed', verifyDetail: detail });
    else fail(error, detail);
  };
  const watch = (ms: number, what: string) => {
    clearTimeout(timer);
    timer = setTimeout(() => stop('failed', `The data worker ${what} within ${ms / 1000} s.`), ms);
  };
  const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));
  watch(START_TIMEOUT_MS, 'did not start');
  worker.onerror = (e) => stop('failed', e.message || 'The data worker could not be loaded.');
  worker.onmessageerror = () =>
    stop('failed', 'The data worker sent a message that could not be read.');
  worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
    const m = e.data;
    if (over) return;
    if (m.type === 'started') {
      watch(RUN_TIMEOUT_MS, 'did not finish');
    } else if (m.type === 'error' || m.type === 'checkFailed') {
      stop('failed', m.message);
    } else if (m.type === 'ready') {
      try {
        const t1 = performance.now();
        const prepared = prepare(m.data.adam);
        const t2 = performance.now();
        useData.setState({
          status: 'ready',
          error: null,
          detail: null,
          seed: m.seed,
          data: m.data,
          prepared,
          timing: { ...m.timing, prepare: t2 - t1, total: t2 - t0, conformance: null, hash: null },
        });
        shown = true;
        // the worker checks the same data now: a time limit of their own for the checks
        watch(RUN_TIMEOUT_MS, 'did not finish its checks');
      } catch (err) {
        stop('failed', reason(err));
      }
    } else if (shown) {
      clearTimeout(timer);
      worker.terminate();
      over = true;
      try {
        const c = m.conformance;
        const checks = compareHashes(m.hashes, expected);
        if (
          ![c.ERROR, c.WARNING, c.INFO].every(Number.isInteger) ||
          !Array.isArray(m.rules) ||
          !Array.isArray(m.issues)
        )
          throw new Error('The data worker sent incomplete checks.');
        useData.setState((s) => ({
          verify: 'done',
          conformance: {
            errors: c.ERROR,
            warnings: c.WARNING,
            info: c.INFO,
            rules: m.rules,
            issues: m.issues,
          },
          checks,
          specs: m.specs,
          timing: s.timing && { ...s.timing, ...m.timing },
        }));
      } catch (err) {
        useData.setState({ verify: 'failed', verifyDetail: reason(err) });
      }
    }
  };
}
