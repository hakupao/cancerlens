/**
 * Web Worker: runs the whole chain for the published seed (generate -> SDTM -> ADaM ->
 * conformance), fingerprints the three layers with the same hash as spec/golden/, and posts the
 * result to the page once. Started by ./store.ts; it starts working as soon as it loads.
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
try {
  const t0 = performance.now();
  const data: PipelineResult = runPipeline(PUBLISHED_SEED);
  const t1 = performance.now();
  const conformance = runConformance(data);
  const t2 = performance.now();
  const hashes = { cdash: hashOf(data.cdash), sdtm: hashOf(data.sdtm), adam: hashOf(data.adam) };
  const t3 = performance.now();
  scope.postMessage({
    type: 'ready',
    seed: PUBLISHED_SEED,
    data,
    conformance: conformance.totals,
    rules: conformance.rules,
    issues: capIssues(conformance.issues),
    hashes,
    // the specifications this realm ran, for the pipeline page to compare with its own
    specs: { sdtm: hashOf(SDTM_SPEC), adam: hashOf(ADAM_SPEC) },
    timing: { pipeline: t1 - t0, conformance: t2 - t1, hash: t3 - t2 },
  });
} catch (e) {
  scope.postMessage({ type: 'error', message: e instanceof Error ? e.message : String(e) });
}
