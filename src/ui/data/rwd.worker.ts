/**
 * Web Worker for the OSKELAN-RW cohort: generates the published cohort seed (SRC -> CDM -> ANL),
 * runs the cohort conformance rules, fingerprints the three layers with the same hash as
 * spec/golden/rwd-*.json and posts the result once: the analysis datasets and the visit dates
 * (rwd-protocol.ts).
 * Separate from pipeline.worker.ts, so that only the pages that show the cohort start it
 * (`rwd-start.ts`).
 */
import {
  RWD_PUBLISHED_SEED,
  runRwd,
  runRwdConformance,
  rwdFingerprints,
  visitIndex,
  type RwdData,
} from '../../pipeline/rwd/index.ts';
import { RWD_ISSUE_CAP, type RwdWorkerMessage } from './rwd-protocol.ts';

const scope = self as unknown as {
  postMessage(message: RwdWorkerMessage, transfer?: Transferable[]): void;
};

scope.postMessage({ type: 'started' });
try {
  const t0 = performance.now();
  const data: RwdData = runRwd(RWD_PUBLISHED_SEED);
  const t1 = performance.now();
  const conformance = runRwdConformance(data);
  const t2 = performance.now();
  const hashes = rwdFingerprints(data);
  const t3 = performance.now();
  const visits = visitIndex(data.cdm);
  const shown = new Map<string, number>();
  const issues = conformance.issues.filter((i) => {
    const n = shown.get(i.rule) ?? 0;
    shown.set(i.rule, n + 1);
    return n < RWD_ISSUE_CAP;
  });
  scope.postMessage(
    {
      type: 'ready',
      seed: RWD_PUBLISHED_SEED,
      anl: data.anl,
      visits,
      conformance: conformance.totals,
      rules: conformance.rules,
      issues,
      hashes,
      timing: { generate: t1 - t0, conformance: t2 - t1, hash: t3 - t2 },
    },
    // the visits' arrays are moved, not copied
    [visits.offsets.buffer, visits.days.buffer, visits.kinds.buffer],
  );
} catch (e) {
  scope.postMessage({ type: 'error', message: e instanceof Error ? e.message : String(e) });
}
