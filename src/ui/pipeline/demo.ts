/**
 * The pipeline page's two demonstrations, main-thread side: the dirty data, and the chain run
 * with another seed. One Web Worker per run (`demo.worker.ts`), with the data layer's watchdog
 * limits. A result lives only in the caller's state: it never reaches the site's data store,
 * the strip's badge, the current group or localStorage.
 */
import type { detection, InjectedDefect, Severity } from '../../pipeline/conformance/index.ts';
import type { Hashes, Layer } from '../data/protocol.ts';
import { RUN_TIMEOUT_MS, START_TIMEOUT_MS } from '../data/store.ts';

import { INJECT_SEED } from './demoConfig.ts';

export { INJECT_PER_KIND, INJECT_SEED } from './demoConfig.ts';

/** What a run asks the worker: the dirty-data demonstration, or the whole chain for a seed. */
export type DemoRequest = { kind: 'inject'; seed: number } | { kind: 'seed'; seed: number };

export interface DemoResult {
  seed: number;
  injected: InjectedDefect[];
  detection: ReturnType<typeof detection>;
  totals: Record<Severity, number>;
}

/** One check of the seed-selection targets, as the page shows it (comparison mode of the spec). */
export interface SeedCheck {
  id: string;
  target: string;
  include: boolean;
  value: number | null;
  rounded: number | null;
  reason: string | null;
  pass: boolean;
  ambiguous: boolean;
}

/** The chain run for one seed: fingerprints, conformance and the target judgement. */
export interface SeedResult {
  seed: number;
  hashes: Hashes;
  records: Record<Layer, number>;
  totals: Record<Severity, number>;
  judgement: {
    decision: 'pass' | 'fail' | 'ambiguous';
    /** The conformance condition (no ERROR, no WARNING) and the rules that broke it. */
    conformance: { pass: boolean; rules: string[] };
    targets: { id: string; pass: boolean; ambiguous: boolean }[];
    checks: SeedCheck[];
  };
  /** Milliseconds in the worker. */
  timing: { pipeline: number; hash: number; conformance: number; judge: number };
}

export type DemoMessage =
  | { type: 'started' }
  | { type: 'done'; result: DemoResult | SeedResult }
  | { type: 'error'; message: string };

export interface Run<T> {
  promise: Promise<T>;
  /** Stops the worker; the promise then never settles. */
  cancel: () => void;
}

/** The dirty-data demonstration. */
export const runDemo = (seed = INJECT_SEED): Run<DemoResult> =>
  start<DemoResult>({ kind: 'inject', seed });

/** The whole chain for another seed. */
export const runSeed = (seed: number): Run<SeedResult> => start<SeedResult>({ kind: 'seed', seed });

/** One worker for one request, with the data layer's watchdog limits. */
function start<T>(request: DemoRequest): Run<T> {
  let worker: Worker | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  };
  const promise = new Promise<T>((resolve, reject) => {
    const fail = (message: string) => {
      stop();
      reject(new Error(message));
    };
    if (typeof Worker === 'undefined') {
      fail('Web Workers are not available in this browser.');
      return;
    }
    try {
      worker = new Worker(new URL('./demo.worker.ts', import.meta.url));
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
      return;
    }
    const watch = (ms: number, what: string) => {
      clearTimeout(timer);
      timer = setTimeout(() => fail(`The demonstration ${what} within ${ms / 1000} s.`), ms);
    };
    watch(START_TIMEOUT_MS, 'did not start');
    worker.onerror = (e) => fail(e.message || 'The demonstration worker could not be loaded.');
    worker.onmessageerror = () => fail('The demonstration sent a message that could not be read.');
    worker.onmessage = (e: MessageEvent<DemoMessage>) => {
      const m = e.data;
      if (m.type === 'started') {
        watch(RUN_TIMEOUT_MS, 'did not finish');
        return;
      }
      if (m.type === 'error') {
        fail(m.message);
        return;
      }
      stop();
      resolve(m.result as T);
    };
    worker.postMessage(request);
  });
  return { promise, cancel: stop };
}
