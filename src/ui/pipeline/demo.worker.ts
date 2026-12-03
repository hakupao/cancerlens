/**
 * Web Worker of the pipeline page's demonstrations. It generates the data on its own (the page's
 * copy is never sent here, nor changed) and posts back only what the page shows:
 *
 * - `inject`: the published dataset with the known defects of `injectDefects` written into a
 *   copy, checked by the conformance rules: where each defect went, which rules reported it, and
 *   the totals;
 * - `seed`: the whole chain for the seed asked for: the three layer fingerprints (the hash of
 *   `spec/golden/`), the record counts, the conformance totals and the judgement against the
 *   seed-selection targets (`judgeSeed`, the function of the scan that chose the published seed).
 *
 * Created by `./demo.ts` for one run and terminated after it.
 */
import type { DemoMessage, DemoRequest } from './demo.ts';
import { chain, inject } from './demoRun.ts';

const scope = self as unknown as {
  postMessage(message: DemoMessage): void;
  onmessage: ((e: MessageEvent<DemoRequest>) => void) | null;
};

scope.onmessage = (e) => {
  scope.postMessage({ type: 'started' });
  try {
    const r = e.data;
    scope.postMessage({ type: 'done', result: r.kind === 'seed' ? chain(r.seed) : inject(r.seed) });
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
