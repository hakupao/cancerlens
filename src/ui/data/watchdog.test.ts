import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerMessage } from './protocol';

/**
 * The data worker's watchdog (store.ts): a fake Worker class is put in place of the global one
 * and the timers are fake, so the 20 s start limit and the 120 s run limit can be stepped through.
 */
vi.mock('../../engine/query/index.ts', () => ({ prepare: () => ({ fake: true }) }));

class FakeWorker {
  static last: FakeWorker | null = null;
  onmessage: ((e: { data: WorkerMessage }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminated = 0;
  constructor() {
    FakeWorker.last = this;
  }
  terminate() {
    this.terminated += 1;
  }
  post(m: WorkerMessage) {
    this.onmessage?.({ data: m });
  }
}

const HASHES = { cdash: 'a'.repeat(64), sdtm: 'b'.repeat(64), adam: 'c'.repeat(64) };
const READY: WorkerMessage = {
  type: 'ready',
  seed: 1016,
  data: { adam: {} } as never,
  conformance: { ERROR: 0, WARNING: 0, INFO: 0 },
  rules: [],
  issues: [],
  hashes: HASHES,
  specs: { sdtm: 's', adam: 'a' },
  timing: { pipeline: 1, conformance: 1, hash: 1 },
};

async function boot() {
  vi.resetModules();
  const store = await import('./store');
  store.startData(HASHES);
  const w = FakeWorker.last;
  if (!w) throw new Error('no worker was created');
  return { store, w };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', FakeWorker);
  FakeWorker.last = null;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('startData watchdog', () => {
  it('without `started`, fails after the start limit and terminates the worker', async () => {
    const { store, w } = await boot();
    vi.advanceTimersByTime(store.START_TIMEOUT_MS - 1);
    expect(store.useData.getState().status).toBe('loading');
    vi.advanceTimersByTime(1);
    expect(store.useData.getState().status).toBe('error');
    expect(store.useData.getState().detail).toMatch(/did not start/);
    expect(w.terminated).toBe(1);
  });

  it('`started` replaces the start limit with the run limit', async () => {
    const { store, w } = await boot();
    vi.advanceTimersByTime(store.START_TIMEOUT_MS - 1000);
    w.post({ type: 'started' });
    // past the original start limit: still loading, because the run limit now applies
    vi.advanceTimersByTime(store.START_TIMEOUT_MS);
    expect(store.useData.getState().status).toBe('loading');
    expect(w.terminated).toBe(0);
    vi.advanceTimersByTime(store.RUN_TIMEOUT_MS - store.START_TIMEOUT_MS - 1);
    expect(store.useData.getState().status).toBe('loading');
    vi.advanceTimersByTime(1);
    expect(store.useData.getState().status).toBe('error');
    expect(store.useData.getState().detail).toMatch(/did not finish/);
    expect(w.terminated).toBe(1);
  });

  it('`ready` clears the timer: the page stays ready long after the run limit', async () => {
    const { store, w } = await boot();
    w.post({ type: 'started' });
    vi.advanceTimersByTime(1000);
    w.post(READY);
    expect(store.useData.getState().status).toBe('ready');
    expect(w.terminated).toBe(1);
    vi.advanceTimersByTime(store.RUN_TIMEOUT_MS * 3);
    expect(store.useData.getState().status).toBe('ready');
    expect(store.useData.getState().error).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('an error message fails at once and clears the timer', async () => {
    const { store, w } = await boot();
    w.post({ type: 'started' });
    w.post({ type: 'error', message: 'boom' });
    expect(store.useData.getState()).toMatchObject({ status: 'error', detail: 'boom' });
    expect(vi.getTimerCount()).toBe(0);
    expect(w.terminated).toBe(1);
  });
});

describe('pipeline.worker posts `started` before it runs anything', () => {
  it('the first message is started, then ready', async () => {
    vi.resetModules();
    const calls: string[] = [];
    vi.doMock('../../pipeline/index.ts', () => ({
      PUBLISHED_SEED: 1016,
      runPipeline: () => {
        calls.push('run');
        return { cdash: {}, sdtm: {}, adam: {} };
      },
      runConformance: () => ({ totals: { ERROR: 0, WARNING: 0, INFO: 0 }, rules: [], issues: [] }),
      hashOf: () => 'h',
      SDTM_SPEC: {},
      ADAM_SPEC: {},
    }));
    const posted: WorkerMessage[] = [];
    vi.stubGlobal('self', {
      postMessage: (m: WorkerMessage) => {
        calls.push(m.type);
        posted.push(m);
      },
    });
    await import('./pipeline.worker');
    expect(calls).toEqual(['started', 'run', 'ready']);
    expect(posted[0]).toEqual({ type: 'started' });
    vi.doUnmock('../../pipeline/index.ts');
  });
});
