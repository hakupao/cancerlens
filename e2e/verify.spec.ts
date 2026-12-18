import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/**
 * Shown first, checked after (Step 55a, D98 H + C1): each data worker posts its data (`ready`),
 * then, in the same worker, runs the conformance rules and the three layer fingerprints and posts
 * them (`checked`). The page draws from the data at once; the footer, the conformance badge and
 * the fingerprint panel say "being checked" until the checks arrive, then the result. A failure
 * of the checks keeps the data on screen and says the fingerprints were not checked; it is not
 * the data error panel.
 *
 * An init script wraps `Worker` so that a test holds the `checked` message (released by
 * `window.__release()`) or turns it into a failure of the check (`error event` or
 * `messageerror`), the way `e2e/grid.spec.ts` holds the data; `holdData` holds the data message
 * itself (the page stays loading).
 */
type Mode = 'hold' | 'error' | 'messageerror' | 'holdData';
async function wrapWorker(page: Page, mode: Mode) {
  await page.addInitScript((m: Mode) => {
    const held: (() => void)[] = [];
    let released = false;
    const w = window as unknown as { __release: () => void; __workers: number; __held: number };
    w.__workers = 0;
    w.__held = 0;
    // from the release on, the checks pass straight through
    w.__release = () => {
      released = true;
      while (held.length) held.shift()!();
    };
    const W = window.Worker;
    window.Worker = class extends W {
      constructor(url: string | URL, opts?: WorkerOptions) {
        super(url, opts);
        w.__workers += 1;
      }
      override set onmessage(f: ((e: MessageEvent) => void) | null) {
        super.onmessage = (e: MessageEvent) => {
          // the data itself held: the page stays loading
          if (m === 'holdData') return e.data?.type === 'ready' ? void (w.__held += 1) : f?.(e);
          if (e.data?.type !== 'checked' || (m === 'hold' && released)) return f?.(e);
          if (m === 'hold') {
            w.__held += 1;
            held.push(() => f?.(e));
          } else if (m === 'error')
            this.onerror?.(new ErrorEvent('error', { message: 'injected' }));
          else this.onmessageerror?.(new MessageEvent('messageerror'));
        };
      }
    } as typeof Worker;
  }, mode);
}
const release = (page: Page) =>
  page.evaluate(() => (window as unknown as { __release: () => void }).__release());
/** How many `checked` messages are being held (the checks finished in the worker, not shown). */
const held = (page: Page) => page.evaluate(() => (window as unknown as { __held: number }).__held);
const workers = (page: Page) =>
  page.evaluate(() => (window as unknown as { __workers: number }).__workers);
const foot = (page: Page) => page.locator('footer [data-testid=foot-fingerprints]');
const drawn = (page: Page) => page.locator('.cl-chart[data-rendered]').first();

test.describe('trial: the data first, the checks after', () => {
  test('while the checks run: charts drawn, footer and panel say checking, the badge does not say passed', async ({
    page,
  }) => {
    await wrapWorker(page, 'hold');
    await page.goto('/en/');
    await expect(drawn(page)).toBeAttached({ timeout: 30_000 });
    await expect(foot(page)).toHaveAttribute('data-state', 'pending');
    await expect(foot(page)).toContainText('Fingerprints being checked');
    await expect(page.getByTestId('conformance')).not.toContainText('passed');
    await expect(page.getByTestId('hash-checking-cdash')).toHaveText('Checking');
    await expect(page.getByTestId('data-error')).toHaveCount(0);
    await expect.poll(() => held(page), { timeout: 30_000 }).toBe(1);
    await release(page);
    await expect(foot(page)).toHaveAttribute('data-state', 'reproduced');
    await expect(page.getByTestId('conformance')).toHaveText('99 checks passed');
    await expect(page.getByTestId('hash-status-cdash')).toHaveAttribute('data-match', 'true');
  });

  for (const mode of ['error', 'messageerror'] as const)
    test(`the checks fail after the data (${mode}): data kept, footer not checked, no data error`, async ({
      page,
    }) => {
      await wrapWorker(page, mode);
      await page.goto('/en/');
      await expect(foot(page)).toHaveAttribute('data-state', 'failed', { timeout: 30_000 });
      await expect(foot(page)).toContainText('Fingerprints not checked');
      await expect(drawn(page)).toBeAttached();
      await expect(page.getByTestId('group-current')).toHaveText(/\d/);
      await expect(page.getByTestId('data-error')).toHaveCount(0);
      await expect(page.getByTestId('conformance')).toHaveText('–');
      await expect(page.locator('.cl-sr-only', { hasText: 'being checked' })).toHaveCount(0);
    });

  test('the pipeline page says the rules are running, then lists them', async ({ page }) => {
    await wrapWorker(page, 'hold');
    await page.goto('/en/pipeline/');
    await expect(page.getByTestId('flow-adam-records')).toHaveText(/\d/, { timeout: 30_000 });
    await expect(page.getByTestId('conf-checking')).toBeVisible();
    await release(page);
    await expect(
      page.getByTestId('conformance-view').locator('tbody[data-rule]').first(),
    ).toBeAttached();
    await expect(page.getByTestId('conf-checking')).toHaveCount(0);
  });

  test('the pipeline page when the checks fail: says so, not that the data was not generated', async ({
    page,
  }) => {
    await wrapWorker(page, 'error');
    await page.goto('/en/pipeline/');
    await expect(page.getByTestId('conf-check-failed')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('flow-adam-records')).toHaveText(/\d/);
    await expect(page.getByTestId('data-error')).toHaveCount(0);
  });

  test('a page change while checking: no new worker, the next page shows the result', async ({
    page,
  }) => {
    await wrapWorker(page, 'hold');
    await page.goto('/en/');
    await expect(page.getByTestId('group-current')).toHaveText(/\d/, { timeout: 30_000 });
    await expect(foot(page)).toHaveAttribute('data-state', 'pending');
    await page.locator('nav.cl-modules a[href="/en/data/"]').click();
    await expect(page).toHaveURL(/\/en\/data\/$/);
    await expect(foot(page)).toHaveAttribute('data-state', 'pending');
    await release(page);
    await expect(foot(page)).toHaveAttribute('data-state', 'reproduced');
    expect(await workers(page)).toBe(1);
  });

  test('trial -> cohort while both check: each section shows its own result, no worker started twice', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await wrapWorker(page, 'hold');
    await page.goto('/en/dashboard/');
    await expect(page.getByTestId('group-current')).toHaveText(/\d/, { timeout: 30_000 });
    await page.getByTestId('section-switch').click();
    await expect(page).toHaveURL(/\/en\/rwd\/$/);
    await expect(page.getByTestId('group-current')).toHaveText(/\d/, { timeout: 60_000 });
    await expect(foot(page)).toHaveAttribute('data-state', 'pending');
    await expect.poll(() => held(page), { timeout: 60_000 }).toBe(2);
    await release(page);
    await expect(foot(page)).toHaveAttribute('data-state', 'reproduced');
    await page.getByTestId('section-switch').click();
    await expect(page).toHaveURL(/\/en\/$/);
    await expect(foot(page)).toHaveAttribute('data-state', 'reproduced');
    expect(await workers(page)).toBe(2);
  });

  // the group switched to 0 patients, or to one arm, while the checks run: the checks do not
  // depend on the group, and neither disturbs the other
  for (const [name, where, count] of [
    ['0 patients', { field: 'ADSL.AGE', op: 'lt', value: 0 }, /^0$/],
    ['one arm', { field: 'ADSL.TRT01P', op: 'in', value: ['Chemotherapy + Biologic'] }, /^[1-9]/],
  ] as const)
    test(`the group set to ${name} while checking: no error, the checks finish`, async ({
      page,
    }) => {
      await wrapWorker(page, 'hold');
      await page.goto('/en/dashboard/');
      await expect(page.getByTestId('group-current')).toHaveText(/\d/, { timeout: 30_000 });
      await expect(foot(page)).toHaveAttribute('data-state', 'pending');
      const ok = await page.evaluate(
        (w) =>
          (
            window as unknown as { cancerlens: { group: { set(g: unknown): boolean } } }
          ).cancerlens.group.set({ v: 1, population: 'ITT', where: w }),
        where,
      );
      expect(ok).toBe(true);
      await expect(page.getByTestId('group-current')).toHaveText(count);
      await expect(foot(page)).toHaveAttribute('data-state', 'pending');
      await release(page);
      await expect(foot(page)).toHaveAttribute('data-state', 'reproduced');
      await expect(page.getByTestId('conformance')).toHaveText('99 checks passed');
      await expect(page.getByTestId('data-error')).toHaveCount(0);
    });

  test('a bad address while checking: the checks finish', async ({ page }) => {
    await wrapWorker(page, 'hold');
    await page.goto('/en/data/?layer=nope&table=NOPE&sort=%%');
    await expect(page.getByTestId('group-current')).toHaveText(/\d/, { timeout: 30_000 });
    await expect(foot(page)).toHaveAttribute('data-state', 'pending');
    await release(page);
    await expect(foot(page)).toHaveAttribute('data-state', 'reproduced');
  });

  test('a hidden page without animation frames still finishes the checks', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(document, 'hidden', { get: () => true });
      Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });
      window.requestAnimationFrame = () => 0;
    });
    await page.goto('/en/');
    await expect(foot(page)).toHaveAttribute('data-state', 'reproduced', { timeout: 30_000 });
  });
});

test.describe('cohort: the data first, the checks after', () => {
  test('while the checks run: charts drawn, footer says checking, the badge does not say passed', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await wrapWorker(page, 'hold');
    await page.goto('/en/rwd/');
    await expect(drawn(page)).toBeAttached({ timeout: 60_000 });
    await expect(foot(page)).toHaveAttribute('data-state', 'pending');
    await expect(foot(page)).toContainText('Fingerprints being checked');
    await expect(page.getByTestId('conformance')).not.toContainText('passed');
    await expect.poll(() => held(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(1);
    await release(page);
    await expect(foot(page)).toHaveAttribute('data-state', 'reproduced');
    await expect(page.getByTestId('conformance')).toContainText('passed');
  });

  test('the checks fail after the data: data kept, footer not checked, no data error', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await wrapWorker(page, 'error');
    await page.goto('/en/rwd/');
    await expect(foot(page)).toHaveAttribute('data-state', 'failed', { timeout: 60_000 });
    await expect(drawn(page)).toBeAttached();
    await expect(page.getByTestId('group-current')).toHaveText(/\d/);
    await expect(page.getByTestId('data-error')).toHaveCount(0);
    await expect(page.getByTestId('conformance')).toHaveText('–');
  });
});

/**
 * The strip keeps its layout while the data loads, while it is checked, and once the checks have
 * passed or failed: the conformance badge's room is the width of its "passed" text from the start,
 * so the group's counts, shown with the data, do not move when the checks finish.
 */
test.describe('the strip does not move when the checks finish', () => {
  /** The group counts' left edge, and the room between the group badge and the language control
   * (where the conformance badge is). */
  const layout = (page: Page) =>
    page.evaluate(() => {
      const tools = document.querySelector('.cl-strip__row > .cl-strip__tools')!;
      const x = (sel: string) => tools.querySelector(sel)!.getBoundingClientRect();
      const group = x('.cl-badge--group');
      return {
        count: Math.round(x('[data-testid=group-current]').left * 10) / 10,
        room: Math.round((x('.cl-pick--lang').left - group.right) * 10) / 10,
      };
    });
  for (const path of ['/en/', '/ja/', '/en/rwd/'])
    test(`${path}: loading, checking, passed and failed share one layout`, async ({ page }) => {
      test.setTimeout(90_000);
      const counted = page.getByTestId('group-current').filter({ hasText: /\d/ });
      // checking, then passed
      await wrapWorker(page, 'hold');
      await page.goto(path);
      await expect(counted).toBeVisible({ timeout: 60_000 });
      await expect.poll(() => held(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(1);
      await expect(foot(page)).toHaveAttribute('data-state', 'pending');
      const checking = await layout(page);
      await release(page);
      await expect(foot(page)).toHaveAttribute('data-state', 'reproduced');
      await expect(page.getByTestId('conformance').locator('.cl-conformance__mark')).toBeVisible();
      expect(await layout(page)).toEqual(checking);

      // failed after the data
      const failing = await page.context().newPage();
      await wrapWorker(failing, 'error');
      await failing.goto(path);
      await expect(foot(failing)).toHaveAttribute('data-state', 'failed', { timeout: 60_000 });
      await expect(failing.getByTestId('conformance')).toHaveText('–');
      expect(await layout(failing)).toEqual(checking);
      await failing.close();

      // loading: the data held, the badge's room already the same
      const loading = await page.context().newPage();
      await wrapWorker(loading, 'holdData');
      await loading.goto(path);
      await expect.poll(() => held(loading), { timeout: 60_000 }).toBeGreaterThanOrEqual(1);
      await expect(foot(loading)).toHaveAttribute('data-state', 'pending');
      expect((await layout(loading)).room).toBe(checking.room);
      await loading.close();
    });
});
