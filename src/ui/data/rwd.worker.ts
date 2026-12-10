/**
 * Web Worker for the OSKELAN-RW cohort: generates the published cohort seed (SRC -> CDM -> ANL),
 * runs the cohort conformance rules, fingerprints the three layers with the same hash as
 * spec/golden/rwd-*.json and posts the result once. Separate from pipeline.worker.ts, so that
 * only the pages that show the cohort start it (they create it with
 * `new Worker(new URL('./rwd.worker.ts', import.meta.url), { type: 'module' })`).
 */
import {
  RWD_PUBLISHED_SEED,
  runRwd,
  runRwdConformance,
  rwdFingerprints,
  type RwdData,
} from '../../pipeline/rwd/index.ts';
import { RWD_ISSUE_CAP, type RwdWorkerMessage } from './rwd-protocol.ts';

const scope = self as unknown as { postMessage(message: RwdWorkerMessage): void };

scope.postMessage({ type: 'started' });
try {
  const t0 = performance.now();
  const data: RwdData = runRwd(RWD_PUBLISHED_SEED);
  const t1 = performance.now();
  const conformance = runRwdConformance(data);
  const t2 = performance.now();
  const hashes = rwdFingerprints(data);
  const t3 = performance.now();
  const shown = new Map<string, number>();
  const issues = conformance.issues.filter((i) => {
    const n = shown.get(i.rule) ?? 0;
    shown.set(i.rule, n + 1);
    return n < RWD_ISSUE_CAP;
  });
  scope.postMessage({
    type: 'ready',
    seed: RWD_PUBLISHED_SEED,
    data,
    conformance: conformance.totals,
    rules: conformance.rules,
    issues,
    hashes,
    timing: { generate: t1 - t0, conformance: t2 - t1, hash: t3 - t2 },
  });
} catch (e) {
  scope.postMessage({ type: 'error', message: e instanceof Error ? e.message : String(e) });
}
