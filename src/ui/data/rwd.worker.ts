/**
 * Web Worker for the OSKELAN-RW cohort: generates the published cohort seed (SRC -> CDM -> ANL)
 * and posts the analysis datasets and the visit dates at once (`ready`); then, on the same data,
 * runs the cohort conformance rules, fingerprints the three layers with the same hash as
 * spec/golden/rwd-*.json and posts that (`checked`; rwd-protocol.ts). The checks read `data`
 * only (SRC, CDM, ANL), never the visits' arrays, which have moved to the page.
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
// once the data is out, a failure is the checks' (`checkFailed`): the page keeps the data
let sent = false;
try {
  const t0 = performance.now();
  const data: RwdData = runRwd(RWD_PUBLISHED_SEED);
  const t1 = performance.now();
  const visits = visitIndex(data.cdm);
  scope.postMessage(
    {
      type: 'ready',
      seed: RWD_PUBLISHED_SEED,
      anl: data.anl,
      visits,
      timing: { generate: t1 - t0 },
    },
    // the visits' arrays are moved, not copied
    [visits.offsets.buffer, visits.days.buffer, visits.kinds.buffer],
  );
  sent = true;
  const t2 = performance.now();
  const conformance = runRwdConformance(data);
  const t3 = performance.now();
  const hashes = rwdFingerprints(data);
  const t4 = performance.now();
  const shown = new Map<string, number>();
  const issues = conformance.issues.filter((i) => {
    const n = shown.get(i.rule) ?? 0;
    shown.set(i.rule, n + 1);
    return n < RWD_ISSUE_CAP;
  });
  scope.postMessage({
    type: 'checked',
    conformance: conformance.totals,
    rules: conformance.rules,
    issues,
    hashes,
    timing: { conformance: t3 - t2, hash: t4 - t3 },
  });
} catch (e) {
  const message = e instanceof Error ? e.message : String(e);
  scope.postMessage(sent ? { type: 'checkFailed', message } : { type: 'error', message });
}
