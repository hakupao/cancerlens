import type { Page } from '@playwright/test';
import { expect, test, waitForData } from './fixtures';

/**
 * Screenshot baselines of every basic chart form, light and dark, in English: 11 forms × 2 =
 * 22 images in e2e/baselines/, plus the chart builder (its tile) and a dashboard of two charts,
 * light and dark, and the overview's six tiles (Step 19a), light and dark. They are made and compared on this machine's Chrome only (fonts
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
      // tall enough for the whole page: an element screenshot taken after a scroll can be cut one
      // pixel off from one taken in place (the chart tiles moved below the 900 px fold)
      await page.setViewportSize({ width: 1280, height: 2400 });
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

    test(`chart builder and dashboard, ${mode}`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 1400 });
      await page.addInitScript(() => {
        const t = (id: string, by: unknown[], form: string) => ({
          id,
          kind: 'aggregate',
          body: { v: 1, type: 'aggregate', source: 'ADSL', by, metric: { count: 'subjects' } },
          draw: { form, orientation: 'v' },
        });
        localStorage.setItem(
          'cl-dashboard',
          JSON.stringify({
            version: 1,
            tiles: [
              t('a', [{ field: 'ADSL.STAGEDX' }, { field: 'ADSL.SEX' }], 'stacked100'),
              t('b', [{ field: 'ADSL.RANDDT', interval: 'quarter' }], 'line'),
            ],
          }),
        );
      });
      await page.goto('/en/charts/?d1=ADSL.TRT01P&d2=ADSL.SEX&m=summary&mf=ADSL.AGE');
      await waitForData(page);
      await page.mouse.move(0, 0);
      await settle(page, 'charts-arm-bor');
      await expect(page.getByTestId('view-charts-arm-bor')).toHaveScreenshot(`builder-${mode}.png`);
      await page.goto('/en/dashboard/');
      await waitForData(page);
      await page.mouse.move(0, 0);
      await settle(page, 'dash-a');
      await settle(page, 'dash-b');
      await expect(page.getByTestId('dash-grid')).toHaveScreenshot(`dashboard-${mode}.png`);
    });

    test(`analysis page charts, ${mode}`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 7000 });
      await page.goto('/en/analysis/');
      await waitForData(page);
      await settle(page, 'analysis-flow');
      // The viewport is as tall as the page (measured, since the page grows with each step), so
      // no element screenshot is taken after a scroll or stitched under the sticky shell.
      const tall = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
      await page.setViewportSize({ width: 1280, height: tall });
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight),
      ).toBe(true);
      // Each chart on a layer of its own (test only): Chrome rasterizes a page in tiles, and the
      // anti-aliasing of a few line ends of an SVG chart changed with the chart's vertical place
      // on the page (pass / fail alternating about every 280 px, the same SVG byte for byte).
      // On its own layer the chart is drawn the same wherever content above it moves it.
      await page.addStyleTag({ content: '.cl-chart { will-change: transform; }' });
      await page.mouse.move(0, 0);
      for (const [id, name] of [
        ['analysis-km', 'km'],
        ['analysis-forest', 'forest'],
        ['analysis-flow', 'sankey'],
        ['analysis-response', 'response'],
      ] as const)
        await expect(await settle(page, id)).toHaveScreenshot(`${name}-${mode}.png`);
    });

    test(`overview tiles, ${mode}`, async ({ page }) => {
      // the overview's six tiles as whole panels (key results, KM, response, subsequent
      // therapy, adverse events, baseline) at 1440 px, the viewport as tall as the page
      await page.setViewportSize({ width: 1440, height: 6000 });
      await page.goto('/en/');
      await waitForData(page);
      for (const id of ['home-km', 'home-response', 'home-flow']) await settle(page, id);
      const tall = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
      await page.setViewportSize({ width: 1440, height: tall });
      await page.addStyleTag({ content: '.cl-chart { will-change: transform; }' });
      await page.mouse.move(0, 0);
      for (const [id, name] of [
        ['home-readout', 'home-readout'],
        ['view-home-km', 'home-km'],
        ['view-home-response', 'home-response'],
        ['view-home-flow', 'home-flow'],
        ['view-home-ae', 'home-ae'],
        ['view-home-baseline', 'home-baseline'],
      ] as const)
        await expect(page.getByTestId(id)).toHaveScreenshot(`${name}-${mode}.png`);
    });
  });
}
