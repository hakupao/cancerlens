import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerMessage } from './protocol';
import type { RwdWorkerMessage } from './rwd-protocol';

/**
 * The data workers' watchdog and their two messages (store.ts, rwd-start.ts): a fake Worker class
 * is put in place of the global one and the timers are fake, so the 20 s start limit and the
 * 120 s run limit can be stepped through. Since Step 55a each worker posts its data (`ready`),
 * then the checks of the same data (`checked`): the page shows the data at once, and a failure
 * of the checks keeps the data and marks the check failed, never the data error.
 */
vi.mock('../../engine/query/index.ts', () => ({ prepare: () => ({ fake: true }) }));

class FakeWorker {
  static last: FakeWorker | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminated = 0;
  constructor() {
    FakeWorker.last = this;
  }
  terminate() {
    this.terminated += 1;
  }
  post(m: WorkerMessage | RwdWorkerMessage | Record<string, unknown>) {
    this.onmessage?.({ data: m });
  }
}

const HASHES = { cdash: 'a'.repeat(64), sdtm: 'b'.repeat(64), adam: 'c'.repeat(64) };
const READY: WorkerMessage = {
  type: 'ready',
  seed: 1016,
  data: { adam: {} } as never,
  timing: { pipeline: 1 },
};
const CHECKED: WorkerMessage = {
  type: 'checked',
  conformance: { ERROR: 0, WARNING: 0, INFO: 6 },
  rules: [],
  issues: [],
  hashes: HASHES,
  specs: { sdtm: 's', adam: 'a' },
  timing: { conformance: 2, hash: 3 },
};

async function boot() {
  vi.resetModules();
  const store = await import('./store');
  store.startData(HASHES);
  const w = FakeWorker.last;
  if (!w) throw new Error('no worker was created');
  return { store, w, get: () => store.useData.getState() };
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

  it('`checked` clears the timer: the page stays ready long after the run limit', async () => {
    const { store, w } = await boot();
    w.post({ type: 'started' });
    vi.advanceTimersByTime(1000);
    w.post(READY);
    w.post(CHECKED);
    expect(store.useData.getState().status).toBe('ready');
    expect(w.terminated).toBe(1);
    vi.advanceTimersByTime(store.RUN_TIMEOUT_MS * 3);
    expect(store.useData.getState().status).toBe('ready');
    expect(store.useData.getState().verify).toBe('done');
    expect(store.useData.getState().error).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('an error message before the data fails at once and clears the timer', async () => {
    const { store, w } = await boot();
    w.post({ type: 'started' });
    w.post({ type: 'error', message: 'boom' });
    expect(store.useData.getState()).toMatchObject({ status: 'error', detail: 'boom' });
    expect(vi.getTimerCount()).toBe(0);
    expect(w.terminated).toBe(1);
  });
});

describe('startData: the data first, the checks after (Step 55a)', () => {
  it('`ready` shows the data and keeps the worker; `checked` brings the checks and ends it', async () => {
    const { w, get } = await boot();
    w.post({ type: 'started' });
    w.post(READY);
    expect(get()).toMatchObject({
      status: 'ready',
      verify: 'pending',
      checks: null,
      conformance: null,
      specs: null,
    });
    expect(get().prepared).toEqual({ fake: true });
    expect(get().timing).toMatchObject({ pipeline: 1, conformance: null, hash: null });
    expect(w.terminated).toBe(0);
    expect(vi.getTimerCount()).toBe(1);
    w.post(CHECKED);
    expect(get()).toMatchObject({
      status: 'ready',
      verify: 'done',
      verifyDetail: null,
      specs: { sdtm: 's', adam: 'a' },
    });
    expect(get().checks?.every((c) => c.match)).toBe(true);
    expect(get().conformance).toMatchObject({ errors: 0, warnings: 0, info: 6 });
    expect(get().timing).toMatchObject({ pipeline: 1, conformance: 2, hash: 3 });
    expect(w.terminated).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  const failedAfterData = (
    get: () => ReturnType<typeof import('./store').useData.getState>,
    w: FakeWorker,
    detail: RegExp,
  ) => {
    expect(get()).toMatchObject({
      status: 'ready',
      error: null,
      detail: null,
      verify: 'failed',
      checks: null,
      conformance: null,
    });
    expect(get().verifyDetail).toMatch(detail);
    expect(get().prepared).toEqual({ fake: true });
    expect(w.terminated).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  };

  it('a `checkFailed` after the data: the data stays, the check is failed', async () => {
    const { w, get } = await boot();
    w.post({ type: 'started' });
    w.post(READY);
    w.post({ type: 'checkFailed', message: 'rule crashed' });
    failedAfterData(get, w, /rule crashed/);
  });

  it('an error event after the data: the data stays, the check is failed', async () => {
    const { w, get } = await boot();
    w.post({ type: 'started' });
    w.post(READY);
    w.onerror?.({ message: 'worker died' });
    failedAfterData(get, w, /worker died/);
  });

  it('an unreadable message after the data: the data stays, the check is failed', async () => {
    const { w, get } = await boot();
    w.post({ type: 'started' });
    w.post(READY);
    w.onmessageerror?.();
    failedAfterData(get, w, /could not be read/);
  });

  it('no `checked` after the data: the run limit starts again, then the check fails', async () => {
    const { store, w, get } = await boot();
    w.post({ type: 'started' });
    vi.advanceTimersByTime(store.RUN_TIMEOUT_MS - 1000);
    w.post(READY);
    // the checks get a run limit of their own, from the data's arrival
    vi.advanceTimersByTime(store.RUN_TIMEOUT_MS - 1);
    expect(get()).toMatchObject({ status: 'ready', verify: 'pending' });
    expect(w.terminated).toBe(0);
    vi.advanceTimersByTime(1);
    failedAfterData(get, w, /did not finish its checks/);
  });

  it('fingerprints that differ arrive as a mismatch, not a pass', async () => {
    const { w, get } = await boot();
    w.post({ type: 'started' });
    w.post(READY);
    w.post({ ...CHECKED, hashes: { ...HASHES, sdtm: 'd'.repeat(64) } });
    expect(get().verify).toBe('done');
    expect(get().checks?.map((c) => c.match)).toEqual([true, false, true]);
  });

  it('conformance errors arrive as they are', async () => {
    const { w, get } = await boot();
    w.post({ type: 'started' });
    w.post(READY);
    w.post({ ...CHECKED, conformance: { ERROR: 2, WARNING: 1, INFO: 0 } });
    expect(get().conformance).toMatchObject({ errors: 2, warnings: 1 });
  });

  it('an empty fingerprint is a mismatch; a `checked` without fingerprints or counts is a failed check', async () => {
    const a = await boot();
    a.w.post({ type: 'started' });
    a.w.post(READY);
    a.w.post({ ...CHECKED, hashes: { ...HASHES, adam: '' } });
    expect(a.get().checks?.map((c) => c.match)).toEqual([true, true, false]);
    for (const broken of [
      { ...CHECKED, hashes: undefined },
      { ...CHECKED, conformance: undefined },
      { ...CHECKED, rules: undefined },
    ]) {
      const b = await boot();
      b.w.post({ type: 'started' });
      b.w.post(READY);
      b.w.post(broken as never);
      expect(b.get()).toMatchObject({ status: 'ready', verify: 'failed', checks: null });
      expect(b.w.terminated).toBe(1);
    }
  });

  it('nothing arrives after a failed check', async () => {
    const { w, get } = await boot();
    w.post({ type: 'started' });
    w.post(READY);
    w.post({ type: 'checkFailed', message: 'x' });
    w.post(CHECKED);
    expect(get()).toMatchObject({ verify: 'failed', checks: null });
  });
});

// ---------------------------------------------------------------- the cohort worker
const RWD_HASHES = { src: '1'.repeat(64), cdm: '2'.repeat(64), anl: '3'.repeat(64) };
const VISITS = {
  persons: [],
  offsets: new Int32Array(1),
  days: new Int32Array(0),
  kinds: new Uint8Array(0),
};
const RWD_READY: RwdWorkerMessage = {
  type: 'ready',
  seed: 7,
  anl: { datasets: {} } as never,
  visits: VISITS,
  timing: { generate: 1 },
};
const RWD_CHECKED: RwdWorkerMessage = {
  type: 'checked',
  conformance: { ERROR: 0, WARNING: 0, INFO: 9 },
  rules: [{} as never, {} as never],
  issues: [],
  hashes: RWD_HASHES,
  timing: { conformance: 2, hash: 3 },
};

async function bootRwd() {
  vi.resetModules();
  const start = await import('./rwd-start');
  const { useRwd } = await import('./rwd-state');
  const { RUN_TIMEOUT_MS } = await import('./store');
  start.startRwd(RWD_HASHES);
  const w = FakeWorker.last;
  if (!w) throw new Error('no worker was created');
  return { w, get: () => useRwd.getState(), RUN_TIMEOUT_MS };
}

describe('startRwd: the data first, the checks after (Step 55a)', () => {
  it('`ready` shows the data and keeps the worker; `checked` brings the checks and ends it', async () => {
    const { w, get } = await bootRwd();
    w.post({ type: 'started' });
    w.post(RWD_READY);
    expect(get()).toMatchObject({
      status: 'ready',
      verify: 'pending',
      checks: null,
      conformance: null,
    });
    expect(get().visits).toBe(VISITS);
    expect(w.terminated).toBe(0);
    expect(vi.getTimerCount()).toBe(1);
    w.post(RWD_CHECKED);
    expect(get()).toMatchObject({
      status: 'ready',
      verify: 'done',
      conformance: { errors: 0, warnings: 0, info: 9, rules: 2 },
    });
    expect(get().checks?.every((c) => c.match)).toBe(true);
    expect(get().timing).toMatchObject({ generate: 1, conformance: 2, hash: 3 });
    expect(w.terminated).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  const failedAfterData = (
    get: () => ReturnType<typeof import('./rwd-state').useRwd.getState>,
    w: FakeWorker,
    detail: RegExp,
  ) => {
    expect(get()).toMatchObject({
      status: 'ready',
      error: null,
      verify: 'failed',
      checks: null,
      conformance: null,
    });
    expect(get().verifyDetail).toMatch(detail);
    expect(get().anl).not.toBeNull();
    expect(w.terminated).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  };

  it('a `checkFailed`, an error event or an unreadable message after the data: data kept, check failed', async () => {
    for (const [fail, detail] of [
      [(w: FakeWorker) => w.post({ type: 'checkFailed', message: 'rule crashed' }), /rule crashed/],
      [(w: FakeWorker) => w.onerror?.({ message: 'worker died' }), /worker died/],
      [(w: FakeWorker) => w.onmessageerror?.(), /could not be read/],
    ] as const) {
      const { w, get } = await bootRwd();
      w.post({ type: 'started' });
      w.post(RWD_READY);
      fail(w);
      failedAfterData(get, w, detail);
    }
  });

  it('no `checked` after the data: the check fails at the run limit', async () => {
    const { w, get, RUN_TIMEOUT_MS } = await bootRwd();
    w.post({ type: 'started' });
    w.post(RWD_READY);
    vi.advanceTimersByTime(RUN_TIMEOUT_MS - 1);
    expect(get().verify).toBe('pending');
    vi.advanceTimersByTime(1);
    failedAfterData(get, w, /did not finish its checks/);
  });

  it('a mismatch and conformance errors arrive as they are; an incomplete `checked` fails', async () => {
    const a = await bootRwd();
    a.w.post({ type: 'started' });
    a.w.post(RWD_READY);
    a.w.post({
      ...RWD_CHECKED,
      hashes: { ...RWD_HASHES, cdm: '' },
      conformance: { ERROR: 3, WARNING: 0, INFO: 0 },
    });
    expect(a.get().checks?.map((c) => c.match)).toEqual([true, false, true]);
    expect(a.get().conformance).toMatchObject({ errors: 3 });
    const b = await bootRwd();
    b.w.post({ type: 'started' });
    b.w.post(RWD_READY);
    b.w.post({ ...RWD_CHECKED, hashes: undefined } as never);
    expect(b.get()).toMatchObject({ status: 'ready', verify: 'failed', checks: null });
  });

  it('an error before the data is still the data error', async () => {
    const { w, get } = await bootRwd();
    w.post({ type: 'started' });
    w.post({ type: 'error', message: 'boom' });
    expect(get()).toMatchObject({ status: 'error', detail: 'boom' });
    expect(w.terminated).toBe(1);
  });
});

// ---------------------------------------------------------------- the workers' own order
describe('the workers post `started`, the data, then the checks', () => {
  const run = async (worker: 'trial' | 'rwd', mocks: Record<string, unknown>, path: string) => {
    vi.resetModules();
    const calls: string[] = [];
    vi.doMock(path, () => mocks);
    const posted: { type: string }[] = [];
    vi.stubGlobal('self', {
      postMessage: (m: { type: string }) => {
        calls.push(m.type);
        posted.push(m);
      },
    });
    await (worker === 'trial' ? import('./pipeline.worker') : import('./rwd.worker'));
    vi.doUnmock(path);
    return { calls, posted };
  };
  const trial = (
    conformance: () => unknown,
    pipeline: () => unknown = () => ({ cdash: {}, sdtm: {}, adam: {} }),
  ) => ({
    PUBLISHED_SEED: 1016,
    runPipeline: pipeline,
    runConformance: conformance,
    hashOf: () => 'h',
    SDTM_SPEC: {},
    ADAM_SPEC: {},
  });
  const clean = () => ({ totals: { ERROR: 0, WARNING: 0, INFO: 0 }, rules: [], issues: [] });

  it('trial: started, ready (data only), checked', async () => {
    const { calls, posted } = await run('trial', trial(clean), '../../pipeline/index.ts');
    expect(calls).toEqual(['started', 'ready', 'checked']);
    expect(Object.keys(posted[1]!).sort()).toEqual(['data', 'seed', 'timing', 'type']);
  });
  it('trial: a failure after the data is `checkFailed`, not `error`', async () => {
    const { calls } = await run(
      'trial',
      trial(() => {
        throw new Error('x');
      }),
      '../../pipeline/index.ts',
    );
    expect(calls).toEqual(['started', 'ready', 'checkFailed']);
  });
  it('trial: a failure before the data is `error`', async () => {
    const { calls } = await run(
      'trial',
      trial(clean, () => {
        throw new Error('x');
      }),
      '../../pipeline/index.ts',
    );
    expect(calls).toEqual(['started', 'error']);
  });

  const rwd = (conformance: () => unknown) => ({
    RWD_PUBLISHED_SEED: 7,
    runRwd: () => ({ src: {}, cdm: {}, anl: {} }),
    runRwdConformance: conformance,
    rwdFingerprints: () => RWD_HASHES,
    visitIndex: () => VISITS,
  });
  it('cohort: started, ready (data and visits), checked; a failure after the data is `checkFailed`', async () => {
    const ok = await run('rwd', rwd(clean), '../../pipeline/rwd/index.ts');
    expect(ok.calls).toEqual(['started', 'ready', 'checked']);
    expect(Object.keys(ok.posted[1]!).sort()).toEqual(['anl', 'seed', 'timing', 'type', 'visits']);
    const bad = await run(
      'rwd',
      rwd(() => {
        throw new Error('x');
      }),
      '../../pipeline/rwd/index.ts',
    );
    expect(bad.calls).toEqual(['started', 'ready', 'checkFailed']);
  });
});
