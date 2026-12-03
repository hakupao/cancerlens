import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RUN_TIMEOUT_MS, START_TIMEOUT_MS } from '../data/store';
import { runDemo, runSeed, type DemoMessage, type DemoResult } from './demo';

/**
 * The demonstration's worker lifecycle (demo.ts): a fake Worker class in place of the global one
 * and fake timers. Every way a run ends terminates its worker (it holds a whole copy of the data),
 * and the data layer's start and run limits apply.
 */
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: { data: DemoMessage }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminated = 0;
  sent: unknown[] = [];
  constructor() {
    FakeWorker.all.push(this);
  }
  terminate() {
    this.terminated += 1;
  }
  postMessage(m: unknown) {
    this.sent.push(m);
  }
  post(m: DemoMessage) {
    this.onmessage?.({ data: m });
  }
}

const RESULT: DemoResult = {
  seed: 1,
  injected: [],
  detection: [],
  totals: { ERROR: 24, WARNING: 0, INFO: 6 },
};
/** Settled state of a promise without waiting for it. */
async function state(p: Promise<unknown>) {
  let s = 'pending';
  p.then(
    () => (s = 'resolved'),
    (e: Error) => (s = `rejected: ${e.message}`),
  );
  await Promise.resolve();
  await Promise.resolve();
  return s;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', FakeWorker);
  FakeWorker.all = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('runDemo', () => {
  it('asks its own worker with the seed; done: the result, the worker terminated, no timer left', async () => {
    const run = runDemo(7);
    const w = FakeWorker.all[0]!;
    expect(FakeWorker.all).toHaveLength(1);
    expect(w.sent).toEqual([{ kind: 'inject', seed: 7 }]);
    w.post({ type: 'started' });
    w.post({ type: 'done', result: RESULT });
    await expect(run.promise).resolves.toEqual(RESULT);
    expect(w.terminated).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('a seed run asks for the chain of that seed', async () => {
    const run = runSeed(4242);
    const w = FakeWorker.all[0]!;
    expect(w.sent).toEqual([{ kind: 'seed', seed: 4242 }]);
    run.cancel();
    expect(w.terminated).toBe(1);
  });
  it('an error message: rejected with it, the worker terminated', async () => {
    const run = runDemo();
    const w = FakeWorker.all[0]!;
    w.post({ type: 'started' });
    w.post({ type: 'error', message: 'no place left' });
    expect(await state(run.promise)).toBe('rejected: no place left');
    expect(w.terminated).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('the script fails to load: rejected, terminated', async () => {
    const run = runDemo();
    const w = FakeWorker.all[0]!;
    w.onerror?.({ message: '' });
    expect(await state(run.promise)).toMatch(/could not be loaded/);
    expect(w.terminated).toBe(1);
  });
  it('an unreadable message: rejected, terminated', async () => {
    const run = runDemo();
    const w = FakeWorker.all[0]!;
    w.onmessageerror?.();
    expect(await state(run.promise)).toMatch(/could not be read/);
    expect(w.terminated).toBe(1);
  });
  it('never started: fails at the start limit', async () => {
    const run = runDemo();
    const w = FakeWorker.all[0]!;
    vi.advanceTimersByTime(START_TIMEOUT_MS - 1);
    expect(await state(run.promise)).toBe('pending');
    vi.advanceTimersByTime(1);
    expect(await state(run.promise)).toMatch(/did not start/);
    expect(w.terminated).toBe(1);
  });
  it('started: the run limit replaces the start limit', async () => {
    const run = runDemo();
    const w = FakeWorker.all[0]!;
    vi.advanceTimersByTime(START_TIMEOUT_MS - 1000);
    w.post({ type: 'started' });
    vi.advanceTimersByTime(RUN_TIMEOUT_MS - 1);
    expect(await state(run.promise)).toBe('pending');
    expect(w.terminated).toBe(0);
    vi.advanceTimersByTime(1);
    expect(await state(run.promise)).toMatch(/did not finish/);
    expect(w.terminated).toBe(1);
  });
  it('cancel (the page left): terminated, no timer left', () => {
    const run = runDemo();
    const w = FakeWorker.all[0]!;
    run.cancel();
    expect(w.terminated).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('no Worker in this browser, or a constructor that throws: rejected at once', async () => {
    vi.stubGlobal('Worker', undefined);
    expect(await state(runDemo().promise)).toMatch(/not available/);
    vi.stubGlobal(
      'Worker',
      class {
        constructor() {
          throw new Error('blocked');
        }
      },
    );
    expect(await state(runDemo().promise)).toBe('rejected: blocked');
  });
});
