import type { Page, Route } from '@playwright/test';
import { expect, test } from './fixtures';

/**
 * Step 56b: code that the first screen does not need comes later.
 * - Dashboard: the grid's code (dragging, resizing) is loaded on the wide page only; until it is
 *   there the tiles stand where the grid puts them, with their handles; when it cannot be loaded
 *   they stay there.
 */
const GRID = /react-grid-placeholder/;

/** Answer the scripts whose text matches `re` with `status`, or hold them until `release()`. */
async function chunks(page: Page, re: RegExp, how: 'hold' | 404) {
  const held: Route[] = [];
  let open = false;
  const hits: string[] = [];
  await page.route('**/_next/static/chunks/*.js', async (route) => {
    // the page may close while a script is on its way (the test is over): nothing to answer
    const got = await route
      .fetch()
      .then(async (res) => ({ res, body: await res.text() }))
      .catch(() => null);
    if (got === null) return;
    const { res, body } = got;
    if (!open && re.test(body)) {
      hits.push(route.request().url());
      if (how === 404) return route.fulfill({ status: 404, body: '' });
      held.push(route);
      return;
    }
    await route.fulfill({ response: res, body });
  });
  return {
    hits,
    release: async () => {
      open = true;
      for (const r of held.splice(0)) await r.continue();
    },
  };
}

async function watchCls(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __cls: number };
    w.__cls = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[])
        if (!e.hadRecentInput) w.__cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
}
const cls = (page: Page) => page.evaluate(() => (window as unknown as { __cls: number }).__cls);

test.describe('dashboard: the grid’s code', () => {
  const boxes = (page: Page) =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('[data-testid^=dash-cell-]')].map((el) => {
        const r = el.getBoundingClientRect();
        const g = el.querySelector('[data-testid=dash-grip]')?.getBoundingClientRect();
        return {
          id: el.dataset['testid'],
          r: [r.x, r.y, r.width, r.height].map(Math.round),
          grip: g ? [g.x, g.y].map(Math.round) : null,
        };
      }),
    );

  test('wide page: the tiles and their handles stand where the grid puts them, before and after', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await watchCls(page);
    const held = await chunks(page, GRID, 'hold');
    await page.goto('/en/dashboard/');
    const grid = page.getByTestId('dash-grid');
    await expect(grid).toHaveAttribute('data-mode', 'grid', { timeout: 30_000 });
    await expect(page.getByTestId('dash-static')).toBeVisible();
    await expect(page.locator('footer [data-testid=foot-fingerprints]')).toHaveAttribute(
      'data-state',
      'reproduced',
      { timeout: 30_000 },
    );
    await page.waitForTimeout(500);
    const before = await boxes(page);
    expect(before.length).toBeGreaterThan(0);
    expect(before.every((b) => b.grip)).toBe(true);
    await held.release();
    await expect(grid).toHaveAttribute('data-grid', 'ready', { timeout: 30_000 });
    await expect(page.getByTestId('dash-static')).toHaveCount(0);
    await page.waitForTimeout(500);
    const after = await boxes(page);
    expect(after.map((b) => b.id)).toEqual(before.map((b) => b.id));
    after.forEach((b, i) => {
      const a = before[i]!;
      b.r.forEach((v, k) => expect(Math.abs(v - a.r[k]!), `${b.id} ${k}`).toBeLessThanOrEqual(1));
      b.grip!.forEach((v, k) =>
        expect(Math.abs(v - a.grip![k]!), `${b.id} grip`).toBeLessThanOrEqual(1),
      );
    });
    expect(await cls(page)).toBeLessThanOrEqual(0.02);
  });

  test('narrow page: the grid’s code is never asked for', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 823 });
    const seen = await chunks(page, GRID, 'hold');
    await page.goto('/en/dashboard/');
    await expect(page.getByTestId('dash-grid')).toHaveAttribute('data-mode', 'list', {
      timeout: 30_000,
    });
    await page.waitForTimeout(1000);
    expect(seen.hits).toEqual([]);
  });

  test.describe('cannot be loaded (404)', () => {
    test.use({ allowConsoleErrors: true });
    test('the tiles stay where the grid puts them, with their handles; nothing breaks', async ({
      page,
      consoleErrors,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await chunks(page, GRID, 404);
      await page.goto('/en/dashboard/');
      const grid = page.getByTestId('dash-grid');
      await expect(grid).toHaveAttribute('data-grid', 'failed', { timeout: 30_000 });
      await expect(page.getByTestId('dash-static')).toBeVisible();
      await expect(page.getByTestId('dash-grip').first()).toBeVisible();
      await expect(
        page.locator('[data-testid^=dash-cell-] .cl-chart[data-rendered]').first(),
      ).toBeAttached({
        timeout: 30_000,
      });
      expect(
        consoleErrors.filter((e) => !/404|Failed to load|ChunkLoadError|chunk/i.test(e)),
      ).toEqual([]);
    });
  });
});
