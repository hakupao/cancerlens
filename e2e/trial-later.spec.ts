import type { Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, waitForData, waitForRwd } from './fixtures';

/**
 * On the cohort's pages the trial's worker waits (Step 55b, `startDataFor` in
 * src/ui/data/store.ts): it starts once the cohort's first chart is drawn, when the cohort's data
 * fails, when a trial page is opened, or after a time limit (3 s) that needs no animation frame.
 * A trial page starts it at once, as before, and no page load starts it twice.
 *
 * An init script wraps `Worker`: each construction is recorded with whether a drawn chart
 * (`.cl-chart[data-rendered]`) was already on the page at that moment, and its kind once its data
 * message arrives (the trial's carries `data`, the cohort's `anl`), and the time it was made
 * (`performance.now()`). Options: hold the cohort's data message (its page stays loading, so no
 * chart is drawn); hold the cohort's check message (its conformance stays running); drop every
 * timer of 3 s or more (so the time limit cannot be what starts the worker); a hidden page without
 * animation frames.
 */
interface Opts {
  holdCohort?: boolean;
  holdChecked?: boolean;
  noLimit?: boolean;
  hidden?: boolean;
}
interface Made {
  kind: 'trial' | 'rwd' | null;
  chart: boolean;
  at: number;
  /** its script could not be loaded (the worker's `error` event) */
  failed?: true;
}
async function probe(page: Page, o: Opts = {}) {
  await page.addInitScript((o: Opts) => {
    if (window.top !== window) return;
    const s = { made: [] as Made[], held: 0 };
    (window as unknown as { __w: typeof s }).__w = s;
    if (o.noLimit) {
      const set = window.setTimeout;
      window.setTimeout = ((fn: TimerHandler, ms?: number, ...a: unknown[]) =>
        (ms ?? 0) >= 3000 ? 0 : set(fn, ms, ...a)) as typeof setTimeout;
    }
    if (o.hidden) {
      Object.defineProperty(document, 'hidden', { get: () => true });
      Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });
      window.requestAnimationFrame = () => 0;
    }
    const recs = new WeakMap<Worker, Made>();
    const W = window.Worker;
    window.Worker = class extends W {
      constructor(url: string | URL, opts?: WorkerOptions) {
        super(url, opts);
        const rec: Made = {
          kind: null,
          chart: !!document.querySelector('.cl-chart[data-rendered]'),
          at: performance.now(),
        };
        s.made.push(rec);
        recs.set(this, rec);
        this.addEventListener('message', (e: MessageEvent) => {
          if (e.data?.type === 'ready') rec.kind = 'anl' in e.data ? 'rwd' : 'trial';
        });
        this.addEventListener('error', () => (rec.failed = true));
      }
      override set onmessage(f: ((e: MessageEvent) => void) | null) {
        super.onmessage = (e: MessageEvent) => {
          if (o.holdCohort && e.data?.type === 'ready' && 'anl' in e.data)
            return void (s.held += 1);
          if (o.holdChecked && e.data?.type === 'checked' && recs.get(this)?.kind === 'rwd')
            return void (s.held += 1);
          f?.(e);
        };
      }
    } as typeof Worker;
  }, o);
}
const madeAt = (page: Page) =>
  page.evaluate(() => (window as unknown as { __w: { made: Made[] } }).__w.made);
/** The workers made, without their times. */
const made = async (page: Page) => (await madeAt(page)).map(({ kind, chart }) => ({ kind, chart }));
const held = (page: Page) =>
  page.evaluate(() => (window as unknown as { __w: { held: number } }).__w.held);
/** Workers whose data message said they are the trial's. */
const trials = async (page: Page) => (await made(page)).filter((m) => m.kind === 'trial');
const foot = (page: Page) => page.locator('footer [data-testid=foot-fingerprints]');
const toTrial = async (page: Page) => {
  await page.getByTestId('section-switch').click();
  await expect(page).toHaveURL(/\/en\/$/);
};

/** The chunks only the trial's worker loads, from the build (as the Step 52 measurement finds
 * them): its chunk list is the one whose code posts `ready` with `data`. */
function trialOnlyChunks(): string[] {
  const dir = 'out/_next/static/chunks';
  const lists = new Map<string, string[]>();
  const re = /\.f\("static\/chunks\/turbopack-worker-[^"]+",(\[[^\]]*\])\)/g;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js')))
    for (const m of readFileSync(join(dir, f), 'utf8').matchAll(re))
      lists.set(m[1]!, JSON.parse(m[1]!) as string[]);
  const code = (l: string[]) => l.map((c) => readFileSync(join('out/_next', c), 'utf8')).join('\n');
  const trial = [...lists.values()].filter((l) => /type:"ready",seed:[^,]+,data:/.test(code(l)));
  expect(trial, 'one trial worker chunk list').toHaveLength(1);
  const others = [...lists.values()].filter((l) => l !== trial[0]).flat();
  const only = trial[0]!.filter((c) => !others.includes(c));
  expect(only.length, 'chunks only the trial worker loads').toBeGreaterThan(0);
  return only;
}

test.describe('the trial worker on the cohort pages starts after the cohort (Step 55b)', () => {
  test('cold /en/rwd/: no trial worker before the cohort’s first chart, one after it', async ({
    page,
  }) => {
    await probe(page, { noLimit: true });
    await page.goto('/en/rwd/');
    await waitForRwd(page);
    await expect.poll(async () => (await trials(page)).length, { timeout: 30_000 }).toBe(1);
    const all = await made(page);
    expect(all).toEqual([
      { kind: 'rwd', chart: false },
      { kind: 'trial', chart: true },
    ]);
  });

  test('cold /en/: the trial worker starts at once, before any chart', async ({ page }) => {
    await probe(page, { noLimit: true });
    await page.goto('/en/');
    await waitForData(page);
    await expect(foot(page)).toHaveAttribute('data-state', 'reproduced', { timeout: 30_000 });
    expect(await made(page)).toEqual([{ kind: 'trial', chart: false }]);
  });

  test('cohort -> trial before the trial worker started: the trial page starts it, once, and shows its data', async ({
    page,
  }) => {
    await probe(page, { holdCohort: true, noLimit: true });
    await page.goto('/en/rwd/');
    await expect.poll(() => held(page), { timeout: 30_000 }).toBe(1);
    // the cohort's data held: no chart, no failure; the trial worker has not started
    expect(await made(page)).toEqual([{ kind: 'rwd', chart: false }]);
    await toTrial(page);
    await waitForData(page);
    await expect(foot(page)).toHaveAttribute('data-state', 'reproduced', { timeout: 30_000 });
    await expect(page.locator('main .cl-chart[data-rendered]').first()).toBeVisible();
    await expect(page.getByTestId('data-error')).toHaveCount(0);
    expect(await made(page)).toEqual([
      { kind: 'rwd', chart: false },
      { kind: 'trial', chart: false },
    ]);
  });

  test('a hidden tab without animation frames: the chart signal starts the trial worker', async ({
    page,
  }) => {
    // no time limit: only the chart signal can start it, and it needs no animation frame
    await probe(page, { hidden: true, noLimit: true });
    await page.goto('/en/rwd/');
    await expect.poll(async () => (await trials(page)).length, { timeout: 30_000 }).toBe(1);
    expect(await made(page)).toEqual([
      { kind: 'rwd', chart: false },
      { kind: 'trial', chart: true },
    ]);
  });

  test('a hidden tab without animation frames and no chart: the time limit starts the trial worker', async ({
    page,
  }) => {
    // the cohort's data held: no chart, so only the time limit (3 s) can start it
    await probe(page, { hidden: true, holdCohort: true });
    await page.goto('/en/rwd/');
    await expect.poll(async () => (await trials(page)).length, { timeout: 30_000 }).toBe(1);
    const all = await madeAt(page);
    expect(all.map((m) => m.chart)).toEqual([false, false]);
    expect(all[1]!.at).toBeGreaterThanOrEqual(2_500);
  });

  test('the cohort’s data hangs: the time limit starts the trial worker; neither watchdog trips', async ({
    page,
  }) => {
    await probe(page, { holdCohort: true });
    await page.goto('/en/rwd/');
    await expect.poll(() => held(page), { timeout: 30_000 }).toBe(1);
    await expect.poll(async () => (await trials(page)).length, { timeout: 30_000 }).toBe(1);
    expect((await made(page)).map((m) => m.chart)).toEqual([false, false]);
    // the cohort still loading (its own watchdog has two minutes), no data error on the page
    await expect(page.getByTestId('group-current').locator('.cl-skeleton')).toHaveCount(1);
    await expect(page.getByTestId('data-error')).toHaveCount(0);
  });

  test('a cohort group of 0 patients on /en/rwd/explore/: no chart, the time limit starts the trial worker', async ({
    page,
  }) => {
    await page.addInitScript(() =>
      localStorage.setItem(
        'cl-rwd-group',
        JSON.stringify({
          state: { group: { v: 1, where: { field: 'ADSL.AGE', op: 'lt', value: 0 } } },
          version: 1,
        }),
      ),
    );
    await probe(page);
    await page.goto('/en/rwd/explore/');
    await waitForRwd(page);
    await expect(page.getByTestId('group-current')).toHaveText('0');
    await expect.poll(async () => (await trials(page)).length, { timeout: 30_000 }).toBe(1);
    // no chart on the page, so the chart signal never came: the time limit started it
    const all = await madeAt(page);
    expect(all.map((m) => m.chart)).toEqual([false, false]);
    expect(all[1]!.at).toBeGreaterThanOrEqual(2_500);
  });

  test('a bad address on a cohort page: the trial worker starts after the first chart', async ({
    page,
  }) => {
    await probe(page, { noLimit: true });
    await page.goto('/en/rwd/explore/?cancer=NOPE&x=%25%25&tab=');
    await waitForRwd(page);
    await expect.poll(async () => (await trials(page)).length, { timeout: 30_000 }).toBe(1);
    expect(await made(page)).toEqual([
      { kind: 'rwd', chart: false },
      { kind: 'trial', chart: true },
    ]);
  });

  test.describe('failures', () => {
    test.use({ allowConsoleErrors: true });

    test('the cohort worker fails: the trial worker still starts, the trial pages work', async ({
      page,
      context,
    }) => {
      await context.route('**/_next/static/chunks/*.js', async (r) => {
        try {
          const res = await r.fetch();
          const body = await res.text();
          // the cohort's rule codes are in its worker's code only (e2e/rwd.spec.ts)
          if (body.includes('RW-S001')) await r.abort();
          else await r.fulfill({ response: res, body });
        } catch {
          // the page went away while the script was being read (the end of the test)
        }
      });
      await probe(page, { noLimit: true });
      await page.goto('/en/rwd/');
      await expect(page.getByTestId('data-error')).toBeVisible({ timeout: 30_000 });
      await expect.poll(async () => (await trials(page)).length, { timeout: 30_000 }).toBe(1);
      await toTrial(page);
      await waitForData(page);
      await expect(foot(page)).toHaveAttribute('data-state', 'reproduced', { timeout: 30_000 });
      await expect(page.getByTestId('data-error')).toHaveCount(0);
      expect(await made(page)).toEqual([
        { kind: null, chart: false },
        { kind: 'trial', chart: false },
      ]);
      await context.unrouteAll({ behavior: 'ignoreErrors' });
    });

    test('the trial worker’s code fails (500) on a cohort page: the cohort is unaffected; the trial page says so', async ({
      page,
      context,
    }) => {
      const only = trialOnlyChunks();
      const hits: string[] = [];
      // the context's routes see the worker's own requests too
      await context.route(
        (u) => only.some((c) => u.pathname.endsWith(`/_next/${c}`)),
        (r) => {
          hits.push(r.request().url());
          return r.fulfill({ status: 500, body: 'no' });
        },
      );
      await probe(page);
      await page.goto('/en/rwd/');
      await waitForRwd(page);
      await expect(page.locator('main .cl-chart[data-rendered]').first()).toBeVisible();
      await expect.poll(async () => (await made(page)).length, { timeout: 30_000 }).toBe(2);
      await expect.poll(() => hits.length, { timeout: 30_000 }).toBeGreaterThan(0);
      await expect(page.getByTestId('data-error')).toHaveCount(0);
      await expect(foot(page)).toHaveAttribute('data-state', 'reproduced');
      await toTrial(page);
      await expect(page.getByTestId('data-error')).toBeVisible({ timeout: 30_000 });
      expect(await made(page)).toEqual([
        { kind: 'rwd', chart: false },
        { kind: null, chart: true },
      ]);
    });

    test('the trial worker’s code fails (500) while the cohort’s checks run: the cohort’s conformance badge still says running', async ({
      page,
      context,
    }) => {
      const only = trialOnlyChunks();
      await context.route(
        (u) => only.some((c) => u.pathname.endsWith(`/_next/${c}`)),
        (r) => r.fulfill({ status: 500, body: 'no' }),
      );
      await probe(page, { holdChecked: true });
      await page.goto('/en/rwd/');
      // its checks held, the cohort's footer stays pending: wait for its first chart instead
      await expect(page.locator('main .cl-chart[data-rendered]').first()).toBeVisible({
        timeout: 30_000,
      });
      await expect.poll(() => held(page), { timeout: 30_000 }).toBe(1);
      await expect
        .poll(async () => (await madeAt(page)).map((m) => m.failed === true), { timeout: 30_000 })
        .toEqual([false, true]);
      // the trial's store has its error now; let the page draw it (two frames)
      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
      );
      const badge = page.locator('[data-testid=conformance]');
      // the cohort's checks still run: its badge shows that, not the trial's failure
      await expect(badge.locator('[data-pending=failed]')).toHaveCount(0);
      await expect(badge.locator('.cl-skeleton')).toHaveCount(1);
      await expect(page.getByTestId('data-error')).toHaveCount(0);
      // on a trial page the trial's own badge says it failed, as before
      await toTrial(page);
      await expect(page.getByTestId('data-error')).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('[data-testid=conformance]')).toHaveText('–');
    });
  });
});
