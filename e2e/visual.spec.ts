import type { Page } from '@playwright/test';
import { expect, test, waitForData } from './fixtures';

/**
 * Screenshot baselines of every basic chart form, light and dark, in English: 11 forms × 2 =
 * 22 images in e2e/baselines/. They are made and compared on this machine's Chrome only (fonts
 * and anti-aliasing differ between systems); after an intended change, update them with
 * `pnpm e2e --update-snapshots` and look at every image before committing it.
 */
test.use({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });

const chartOf = (page: Page, id: string) => page.getByTestId(`view-${id}`).locator('.cl-chart');

async function settle(page: Page, id: string, after = 0) {
  const c = chartOf(page, id);
  await expect
    .poll(async () => Number((await c.getAttribute('data-rendered')) ?? 0), { timeout: 30_000 })
    .toBeGreaterThan(after);
  await page.evaluate(() => document.fonts.ready);
  return c;
}
const renders = async (page: Page, id: string) =>
  Number((await chartOf(page, id).getAttribute('data-rendered')) ?? 0);

for (const mode of ['light', 'dark'] as const) {
  test.describe(mode, () => {
    test.use({ colorScheme: mode });

    test(`charts page forms, ${mode}`, async ({ page }) => {
      await page.goto('/en/charts/');
      await waitForData(page);
      await page.mouse.move(0, 0);
      const id = 'charts-arm-bor';
      await expect(await settle(page, id)).toHaveScreenshot(`grouped-${mode}.png`);
      const tile = page.getByTestId(`view-${id}`);
      for (const [button, name] of [
        ['Stacked', 'stacked'],
        ['100% stacked', 'stacked100'],
        ['Pie', 'pie'],
      ] as const) {
        const n = await renders(page, id);
        await tile.getByRole('button', { name: button, exact: true }).click();
        await page.mouse.move(0, 0);
        await expect(await settle(page, id, n)).toHaveScreenshot(`${name}-${mode}.png`);
      }
      let n = await renders(page, id);
      await tile.getByRole('button', { name: 'Grouped', exact: true }).click();
      await settle(page, id, n);
      n = await renders(page, id);
      await tile.getByRole('button', { name: 'Horizontal', exact: true }).click();
      await page.mouse.move(0, 0);
      await expect(await settle(page, id, n)).toHaveScreenshot(`horizontal-${mode}.png`);
      await expect(await settle(page, 'charts-age')).toHaveScreenshot(`histogram-${mode}.png`);
      await expect(await settle(page, 'charts-enrolment')).toHaveScreenshot(
        `timeseries-${mode}.png`,
      );
    });

    test(`analysis page charts, ${mode}`, async ({ page }) => {
      // tall enough for the forest plot: no element screenshot is stitched under the sticky shell
      await page.setViewportSize({ width: 1280, height: 2400 });
      await page.goto('/en/analysis/');
      await waitForData(page);
      await page.mouse.move(0, 0);
      for (const [id, name] of [
        ['analysis-km', 'km'],
        ['analysis-forest', 'forest'],
        ['analysis-flow', 'sankey'],
        ['analysis-response', 'response'],
      ] as const)
        await expect(await settle(page, id)).toHaveScreenshot(`${name}-${mode}.png`);
    });
  });
}
