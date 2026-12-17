import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * When the trial's worker starts (store.ts `startDataFor`, Step 55b): at once on a trial page; on
 * a cohort page once a chart has been drawn (`startWaiting`), when the cohort's data fails, when
 * a trial page is opened, or after `LATER_LIMIT_MS`, and never twice. A fake Worker counts the
 * two workers apart by their script; the timers are fake, so no test reaches the time limit
 * unless it steps the clock there.
 */
vi.mock('../../engine/query/index.ts', () => ({ prepare: () => ({ fake: true }) }));

class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  url: string;
  constructor(url: string | URL) {
    this.url = String(url);
    FakeWorker.all.push(this);
  }
  terminate() {}
  post(m: Record<string, unknown>) {
    this.onmessage?.({ data: m });
  }
}
const of = (name: string) => FakeWorker.all.filter((w) => String(w.url).includes(name));
const trial = () => of('pipeline.worker').length;

const HASHES = { cdash: 'a'.repeat(64), sdtm: 'b'.repeat(64), adam: 'c'.repeat(64) };
const RWD_HASHES = { src: 'd'.repeat(64), cdm: 'e'.repeat(64), anl: 'f'.repeat(64) };

async function boot() {
  vi.resetModules();
  const store = await import('./store');
  const rwd = await import('./rwd-start');
  return { store, rwd };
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

describe('the trial worker on a cohort page starts after the cohort (Step 55b)', () => {
  it('a trial page starts it at once; a cohort page keeps it waiting', async () => {
    const a = await boot();
    a.store.startDataFor('trial', HASHES);
    expect(trial()).toBe(1);
    FakeWorker.all = [];
    const b = await boot();
    b.store.startDataFor('rwd', HASHES);
    vi.advanceTimersByTime(b.store.LATER_LIMIT_MS - 1);
    expect(trial()).toBe(0);
  });

  it('a chart drawn starts it, once', async () => {
    const { store } = await boot();
    store.startDataFor('rwd', HASHES);
    expect(trial()).toBe(0);
    store.startWaiting();
    expect(trial()).toBe(1);
    store.startWaiting();
    vi.advanceTimersByTime(store.LATER_LIMIT_MS);
    expect(trial()).toBe(1);
  });

  it('without a chart, the time limit starts it', async () => {
    const { store } = await boot();
    store.startDataFor('rwd', HASHES);
    vi.advanceTimersByTime(store.LATER_LIMIT_MS - 1);
    expect(trial()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(trial()).toBe(1);
  });

  it('the cohort data failing starts it', async () => {
    const { store, rwd } = await boot();
    rwd.startRwd(RWD_HASHES);
    store.startDataFor('rwd', HASHES);
    expect(of('rwd.worker')).toHaveLength(1);
    expect(trial()).toBe(0);
    of('rwd.worker')[0]!.post({ type: 'error', message: 'broken' });
    expect(trial()).toBe(1);
  });

  it('the cohort data failing before the page asks for it: it starts when asked', async () => {
    const { store, rwd } = await boot();
    rwd.startRwd(RWD_HASHES);
    of('rwd.worker')[0]!.onerror?.({ message: 'not loaded' });
    store.startDataFor('rwd', HASHES);
    // the failure came first; a cohort page with no data draws no chart: the limit is the way
    vi.advanceTimersByTime(store.LATER_LIMIT_MS);
    expect(trial()).toBe(1);
  });

  it('a trial page opened while it waits starts it at once', async () => {
    const { store } = await boot();
    store.startDataFor('rwd', HASHES);
    expect(trial()).toBe(0);
    store.startDataFor('trial', HASHES);
    expect(trial()).toBe(1);
  });

  it('never twice, whatever the order of calls', async () => {
    const { store } = await boot();
    store.startDataFor('rwd', HASHES);
    store.startDataFor('rwd', HASHES);
    store.startWaiting();
    store.startDataFor('trial', HASHES);
    store.startDataFor('rwd', HASHES);
    store.startWaiting();
    vi.advanceTimersByTime(store.LATER_LIMIT_MS * 2);
    expect(trial()).toBe(1);
  });

  it('nothing waits on a trial page: a chart drawn there starts nothing more', async () => {
    const { store } = await boot();
    store.startWaiting();
    expect(trial()).toBe(0);
    store.startDataFor('trial', HASHES);
    store.startWaiting();
    vi.advanceTimersByTime(store.LATER_LIMIT_MS);
    expect(trial()).toBe(1);
  });
});
