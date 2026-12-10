'use client';

/**
 * The data-maturity replay's frames in the browser. The analysis page asks for a cut-off with
 * `needFrame` (the one the reader looks at) and `prefetch` (the others); a Web Worker of its own
 * (`replay.worker.ts`) computes each frame once, and this module keeps every frame received for
 * the rest of the page load. The worker is created on the first request only, so a page that
 * never shows the replay never starts it; it is terminated once all frames are here, or when the
 * page goes away (`stopReplay`). A failure (`failed`) keeps the frames received; `retryReplay`
 * lets the next request start a new worker. It is not
 * the data worker of `store.ts` (that one is closed when the published data arrive) and never
 * touches it.
 *
 * One request is in flight at a time (the worker answers in order): a frame the reader asks for
 * goes first; the prefetched ones follow one by one when the main thread is idle. Timings are
 * performance measures: `cl-replay-first` (from the worker's start to its first frame: it also
 * generates the published data), `cl-replay-frame` (each request), `cl-replay-all` (from the
 * start to the last frame).
 */
import { create } from 'zustand';
import type { ReplayFrame } from '../../pipeline/replay.ts';
import type { ReplayMessage, ReplayRequest } from './replay-protocol.ts';

export interface ReplayEntry {
  frame: ReplayFrame;
  /** The worker's time for this frame (ms; the first includes generating the data). */
  ms: number;
}

export interface ReplayState {
  frames: Readonly<Record<string, ReplayEntry>>;
  /** Why the replay cannot be shown (the worker failed), or null. */
  failed: string | null;
}

export const useReplay = create<ReplayState>()(() => ({ frames: {}, failed: null }));

/** A request the worker has not answered within this time fails the replay (a frame takes a
 * fraction of a second on a desktop). */
const FRAME_TIMEOUT_MS = 60_000;

let all: readonly string[] = [];
let worker: Worker | null = null;
let started = 0;
let inFlight: { cutoff: string; at: number } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Asked for by the reader: sent before any prefetched one. */
const wanted: string[] = [];
const later: string[] = [];
let idle = false;

const have = (c: string) => c in useReplay.getState().frames;
const queued = (c: string) => inFlight?.cutoff === c || wanted.includes(c) || later.includes(c);

/** Close the worker and forget what is queued; the frames received are kept. */
function close() {
  clearTimeout(timer);
  worker?.terminate();
  worker = null;
  inFlight = null;
  wanted.length = 0;
  later.length = 0;
}

function fail(message: string) {
  close();
  useReplay.setState({ failed: message });
}

function open(): Worker | null {
  if (worker) return worker;
  if (useReplay.getState().failed !== null) return null;
  if (typeof Worker === 'undefined') {
    fail('Web Workers are not available in this browser.');
    return null;
  }
  try {
    worker = new Worker(new URL('./replay.worker.ts', import.meta.url));
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
    return null;
  }
  started = performance.now();
  worker.onerror = (e) => fail(e.message || 'The replay worker could not be loaded.');
  worker.onmessageerror = () => fail('The replay worker sent a message that could not be read.');
  worker.onmessage = (e: MessageEvent<ReplayMessage>) => receive(e.data);
  return worker;
}

function receive(m: ReplayMessage) {
  clearTimeout(timer);
  const sent = inFlight;
  inFlight = null;
  if (m.type === 'error') {
    fail(m.message);
    return;
  }
  const end = performance.now();
  if (sent) performance.measure('cl-replay-frame', { start: sent.at, end });
  const first = Object.keys(useReplay.getState().frames).length === 0;
  if (first) performance.measure('cl-replay-first', { start: started, end });
  useReplay.setState((s) => ({
    frames: { ...s.frames, [m.frame.cutoff]: { frame: m.frame, ms: m.ms } },
  }));
  if (all.length > 0 && all.every(have)) {
    performance.measure('cl-replay-all', { start: started, end });
    worker?.terminate();
    worker = null;
    return;
  }
  pump();
}

function send(cutoff: string) {
  const w = open();
  if (!w) return;
  inFlight = { cutoff, at: performance.now() };
  timer = setTimeout(
    () => fail(`The replay worker did not answer within ${FRAME_TIMEOUT_MS / 1000} s.`),
    FRAME_TIMEOUT_MS,
  );
  w.postMessage({ cutoff } satisfies ReplayRequest);
}

/** Send the next request: a wanted frame at once, a prefetched one when the page is idle. */
function pump() {
  if (inFlight || useReplay.getState().failed !== null) return;
  const next = wanted.shift();
  if (next !== undefined) {
    if (have(next)) pump();
    else send(next);
    return;
  }
  if (later.length === 0 || idle) return;
  idle = true;
  const go = () => {
    idle = false;
    if (inFlight) return;
    const c = later.shift();
    if (c === undefined) return;
    if (have(c)) pump();
    else send(c);
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 1000 });
  else setTimeout(go, 50);
}

/** After a failure: forget it, so the next request starts a new worker (the frames received are
 * kept). */
export function retryReplay(): void {
  useReplay.setState({ failed: null });
}

/** The page that shows the replay goes away: the worker is closed at once (not left to finish the
 * frames nobody will look at); the frames received are kept for a later visit. */
export function stopReplay(): void {
  close();
}

/** Every cut-off of the replay (once, before the first request). */
export function replayDates(dates: readonly string[]): void {
  if (all.length === 0) all = dates;
}

/** The frame the reader looks at: computed next (after the one in flight). */
export function needFrame(cutoff: string): void {
  if (have(cutoff) || inFlight?.cutoff === cutoff) return;
  const at = later.indexOf(cutoff);
  if (at >= 0) later.splice(at, 1);
  if (!wanted.includes(cutoff)) wanted.unshift(cutoff);
  pump();
}

/** Frames the reader may step to: computed one by one when the page is idle. */
export function prefetch(cutoffs: readonly string[]): void {
  for (const c of cutoffs) if (!have(c) && !queued(c)) later.push(c);
  pump();
}
