'use client';

/**
 * Starts the OSKELAN-RW cohort worker (`rwd.worker.ts`) once per page load and fills the cohort's
 * state (`rwd-state.ts`). Imported by the cohort's pages only: the first one shown starts it,
 * whether it was opened directly or reached from a trial page; every later cohort page in the
 * same page load reads the same result. The watchdog is the trial worker's (`store.ts`).
 */
import { RUN_TIMEOUT_MS, START_TIMEOUT_MS, startWaiting, type DataError } from './store.ts';
import { RWD_LAYERS, type RwdHashes, type RwdWorkerMessage } from './rwd-protocol.ts';
import { useRwd, type RwdLayerCheck } from './rwd-state.ts';

/** Each layer's fingerprint against the committed one; a missing or different value is a
 * mismatch, never a pass. */
export function compareRwdHashes(actual: RwdHashes, expected: Partial<RwdHashes>): RwdLayerCheck[] {
  return RWD_LAYERS.map((layer) => {
    const want = expected[layer] ?? '';
    return {
      layer,
      actual: actual[layer],
      expected: want,
      match: /^[0-9a-f]{64}$/.test(want) && actual[layer] === want,
    };
  });
}

let started = false;

/** The cohort's data failed: no chart will be drawn, so the trial's worker does not wait for one
 * (store.ts `startWaiting`). */
const fail = (error: DataError, detail: string) => {
  useRwd.setState({ status: 'error', error, detail });
  startWaiting();
};

/** Start the cohort worker unless it was already started in this page load. `expected` are the
 * committed golden fingerprints (spec/golden/rwd-*.json). */
export function startRwd(expected: RwdHashes): void {
  if (started) return;
  started = true;
  useRwd.setState({ status: 'loading' });
  if (typeof Worker === 'undefined') {
    fail('unsupported', 'Web Workers are not available in this browser.');
    return;
  }
  const t0 = performance.now();
  let worker: Worker;
  try {
    worker = new Worker(new URL('./rwd.worker.ts', import.meta.url), { type: 'module' });
  } catch (e) {
    fail('unsupported', e instanceof Error ? e.message : String(e));
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  // as in store.ts: after the data (`shown`) a failure is the checks' and keeps the data
  let shown = false;
  let over = false;
  const stop = (error: DataError, detail: string) => {
    clearTimeout(timer);
    worker.terminate();
    over = true;
    if (shown) useRwd.setState({ verify: 'failed', verifyDetail: detail });
    else fail(error, detail);
  };
  const watch = (ms: number, what: string) => {
    clearTimeout(timer);
    timer = setTimeout(
      () => stop('failed', `The cohort worker ${what} within ${ms / 1000} s.`),
      ms,
    );
  };
  watch(START_TIMEOUT_MS, 'did not start');
  worker.onerror = (e) => stop('failed', e.message || 'The cohort worker could not be loaded.');
  worker.onmessageerror = () =>
    stop('failed', 'The cohort worker sent a message that could not be read.');
  worker.onmessage = (e: MessageEvent<RwdWorkerMessage>) => {
    const m = e.data;
    if (over) return;
    if (m.type === 'started') {
      watch(RUN_TIMEOUT_MS, 'did not finish');
    } else if (m.type === 'error' || m.type === 'checkFailed') {
      stop('failed', m.message);
    } else if (m.type === 'ready') {
      useRwd.setState({
        status: 'ready',
        error: null,
        detail: null,
        seed: m.seed,
        anl: m.anl,
        visits: m.visits,
        timing: { ...m.timing, total: performance.now() - t0, conformance: null, hash: null },
      });
      shown = true;
      // the worker checks the same data now: a time limit of their own for the checks
      watch(RUN_TIMEOUT_MS, 'did not finish its checks');
    } else if (shown) {
      clearTimeout(timer);
      worker.terminate();
      over = true;
      try {
        const c = m.conformance;
        const checks = compareRwdHashes(m.hashes, expected);
        if (![c.ERROR, c.WARNING, c.INFO].every(Number.isInteger) || !Array.isArray(m.rules))
          throw new Error('The cohort worker sent incomplete checks.');
        useRwd.setState((s) => ({
          verify: 'done',
          conformance: {
            errors: c.ERROR,
            warnings: c.WARNING,
            info: c.INFO,
            rules: m.rules.length,
          },
          checks,
          timing: s.timing && { ...s.timing, ...m.timing },
        }));
      } catch (err) {
        useRwd.setState({
          verify: 'failed',
          verifyDetail: err instanceof Error ? err.message : String(err),
        });
      }
    }
  };
}
