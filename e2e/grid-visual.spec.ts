import type { Page } from '@playwright/test';
import { expect, test, waitForData } from './fixtures';

/**
 * Screenshot baselines of the data page, in English: the grid (light and dark), a grouped table,
 * the subject panel (light and dark) and a CDASH form. Six images in e2e/baselines/, made and
 * compared on this machine's Chrome only, with the thresholds of playwright.config.ts.
 */
// tall enough that the page section fits: no element screenshot is stitched under the sticky shell
test.use({ viewport: { width: 1280, height: 1500 }, deviceScaleFactor: 1 });

async function ready(page: Page, query: string) {
  await page.goto(`/en/data/?${query}`);
  await waitForData(page);
  await expect(page.locator('[role=row][aria-rowindex="2"]')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
}
const shot = (page: Page) => page.locator('.cl-datapage');

for (const mode of ['light', 'dark'] as const) {
  test.describe(mode, () => {
    test.use({ colorScheme: mode });
    test(`grid, ${mode}`, async ({ page }) => {
      await ready(page, 'layer=adam&table=ADSL');
      await expect(shot(page)).toHaveScreenshot(`data-grid-${mode}.png`);
    });
    test(`subject panel, ${mode}`, async ({ page }) => {
      await ready(page, 'layer=adam&table=ADTR&subject=ORVANTA-301-101-0001');
      await expect(page.getByTestId('subject-panel')).toBeVisible();
      await expect(shot(page)).toHaveScreenshot(`data-panel-${mode}.png`);
    });
  });
}

test.describe('light', () => {
  test.use({ colorScheme: 'light' });
  test('grouped table', async ({ page }) => {
    await ready(page, 'layer=adam&table=ADTR');
    await page.getByTestId('group-by').selectOption('AVISIT');
    await page.locator('.cl-grid__group').nth(1).click();
    await page.mouse.move(0, 0);
    await expect(shot(page)).toHaveScreenshot('data-grouped-light.png');
  });
  test('a CDASH form', async ({ page }) => {
    await ready(page, 'layer=cdash&table=F08');
    await expect(shot(page)).toHaveScreenshot('data-cdash-light.png');
  });
});
