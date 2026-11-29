import type { Page } from '@playwright/test';
import { expect, test, waitForData } from './fixtures';

/**
 * Screenshot baselines of the data page, in English: the grid (light and dark), a grouped table,
 * the subject panel (light and dark), a CDASH form, the column filter (light and dark) and the
 * row of the current group's conditions. Nine images in e2e/baselines/, made and compared on this
 * machine's Chrome only, with the thresholds of playwright.config.ts.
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
    test(`column filter, ${mode}`, async ({ page }) => {
      await ready(page, 'layer=adam&table=ADSL');
      const chart = page.locator('[role=columnheader][data-col=ECOGBL] .cl-grid__hchart');
      await chart.scrollIntoViewIfNeeded();
      await chart.click({ position: { x: 2, y: 9 } });
      const pop = page.getByTestId('filter-popover');
      await expect(pop).toBeVisible();
      // the first bar: ECOG 0
      await expect(page.getByTestId('filter-count')).toBeVisible();
      await page.mouse.move(0, 0);
      await expect(pop).toHaveScreenshot(`data-filter-${mode}.png`);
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
  test("the current group's conditions", async ({ page }) => {
    await ready(page, 'layer=adam&table=ADSL');
    await page.evaluate(() =>
      (
        window as unknown as { cancerlens: { group: { set(g: unknown): boolean } } }
      ).cancerlens.group.set({
        v: 1,
        population: 'ITT',
        where: {
          and: [
            { field: 'ADSL.SEX', op: 'in', value: ['F'] },
            {
              and: [
                { field: 'ADSL.AGE', op: 'between', value: { min: 60 } },
                { field: 'ADSL.AGE', op: 'lt', value: 70 },
              ],
            },
            {
              and: [
                {
                  exists: 'ADAE',
                  where: { and: [{ field: 'ADAE.ATOXGRN', op: 'in', value: [3, 4, 5] }] },
                },
              ],
            },
          ],
        },
      }),
    );
    await expect(page.getByTestId('group-tag')).toHaveCount(3);
    await page.mouse.move(0, 0);
    await expect(page.getByTestId('group-row')).toHaveScreenshot('data-group-row-light.png');
  });
  test('a CDASH form', async ({ page }) => {
    await ready(page, 'layer=cdash&table=F08');
    await expect(shot(page)).toHaveScreenshot('data-cdash-light.png');
  });
});
