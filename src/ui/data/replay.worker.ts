/**
 * Web Worker of the data-maturity replay: answers each request for a cut-off with that frame
 * (ADSL of the randomized subjects and ADTTE), computed on demand and cached (replay-protocol.ts).
 * A page creates it with `new Worker(new URL('./replay.worker.ts', import.meta.url))` and posts a
 * `ReplayRequest` per frame it needs.
 */
import { replayHandler, type ReplayMessage, type ReplayRequest } from './replay-protocol.ts';

const scope = self as unknown as {
  postMessage(message: ReplayMessage): void;
  onmessage: ((e: MessageEvent<ReplayRequest>) => void) | null;
};

const handle = replayHandler(() => performance.now());
scope.onmessage = (e) => scope.postMessage(handle(e.data));
