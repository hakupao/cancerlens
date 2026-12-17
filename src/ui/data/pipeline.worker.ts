/**
 * Web Worker: runs the whole chain for the published seed (generate -> SDTM -> ADaM) and posts
 * the data to the page at once (`ready`); then, on the same data, runs the conformance rules and
 * fingerprints the three layers with the same hash as spec/golden/, and posts that (`checked`).
 * The page draws while the worker checks (Step 55a: shown first, checked after). Started by
 * ./store.ts; it starts working as soon as it loads.
 */
import {
  ADAM_SPEC,
  hashOf,
  PUBLISHED_SEED,
  runConformance,
  runPipeline,
  SDTM_SPEC,
  type PipelineResult,
} from '../../pipeline/index.ts';
import { capIssues, type WorkerMessage } from './protocol.ts';

const scope = self as unknown as { postMessage(message: WorkerMessage): void };

scope.postMessage({ type: 'started' });
// once the data is out, a failure is the checks' (`checkFailed`): the page keeps the data
let sent = false;
try {
  const t0 = performance.now();
  const data: PipelineResult = runPipeline(PUBLISHED_SEED);
  scope.postMessage({
    type: 'ready',
    seed: PUBLISHED_SEED,
    data,
    timing: { pipeline: performance.now() - t0 },
  });
  sent = true;
  const t1 = performance.now();
  const conformance = runConformance(data);
  const t2 = performance.now();
  const hashes = { cdash: hashOf(data.cdash), sdtm: hashOf(data.sdtm), adam: hashOf(data.adam) };
  const t3 = performance.now();
  scope.postMessage({
    type: 'checked',
    conformance: conformance.totals,
    rules: conformance.rules,
    issues: capIssues(conformance.issues),
    hashes,
    // the specifications this realm ran, for the pipeline page to compare with its own
    specs: { sdtm: hashOf(SDTM_SPEC), adam: hashOf(ADAM_SPEC) },
    timing: { conformance: t2 - t1, hash: t3 - t2 },
  });
} catch (e) {
  const message = e instanceof Error ? e.message : String(e);
  scope.postMessage(sent ? { type: 'checkFailed', message } : { type: 'error', message });
}
