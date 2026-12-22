import type { Page } from '@playwright/test';
import {
  expect,
  HTML_LANG,
  LOCALES,
  RWD_PAGES,
  test,
  tile,
  waitForData,
  waitForRwd,
} from './fixtures';

/**
 * The cohort's real-world endpoints page (Step 44d, `/{lang}/rwd/endpoints/`): rwOS and rwTTNT
 * curves, the cumulative incidence of the next line against death before it, the hazard ratio of
 * a field with exactly two levels (shown and hidden), the split rules, the current group, the
 * Inspector's cohort lineage, a first paint that does not move, and its code kept off the trial.
 */
const P = RWD_PAGES[2];
const NAV = { en: 'Modules', ja: 'モジュール', zh: '模块' } as const;
const KM = ['rwde-rwos', 'rwde-rwttnt'] as const;
const stored = (group: unknown) => JSON.stringify({ state: { group }, version: 1 });

const drawn = async (page: Page) => {
  for (const id of [...KM, 'rwde-cif'])
    await expect(tile(page, id).locator('.cl-chart[data-rendered]')).toBeAttached({
      timeout: 30_000,
    });
};
const split = (page: Page, field: string) =>
  page.getByTestId('rwde-split-select').selectOption(field);

for (const locale of LOCALES) {
  test(`${locale}: the endpoints page opens in the cohort's section with every part @smoke`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const res = await page.goto(`/${locale}/${P.path}`);
    expect(res?.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', HTML_LANG[locale]);
    await expect(page.locator('h1')).toHaveText(P.h1[locale]);
    const nav = page.getByRole('navigation', { name: NAV[locale] });
    // the cohort's three pages and the pair of studies (Step 58)
    await expect(nav.getByRole('link')).toHaveCount(5);
    await expect(nav.locator('[aria-current="page"]')).toHaveText(P.nav[locale]);
    await expect(page.locator('.cl-strip__id .cl-study')).toHaveText('OSKELAN-RW');
    await expect(page.getByTestId('rwde-banner')).toBeVisible();
    await waitForRwd(page);
    await drawn(page);
    // not split: said so, one curve each; the incidence draws both events; the ratio card one line
    await expect(page.getByTestId('rwde-split-status')).not.toBeEmpty();
    for (const id of KM) await expect(tile(page, id).locator('.cl-risk__row')).toHaveCount(1);
    await expect(tile(page, 'rwde-cif').locator('.cl-legend > li')).toHaveCount(2);
    await expect(page.getByTestId('rwde-hr')).toHaveCount(0);
    await expect(page.getByTestId('rwde-hr-none')).toBeVisible();
    await expect(page.getByTestId('rwde-hr-warning')).toHaveCount(0);
    await expect(page.getByTestId('rwde-hr-panel').locator('p')).toHaveCount(1);
    await expect(page.getByTestId('rwde-cif-cause')).toHaveCount(0);
    // the notes and the three definitions
    await expect(page.getByTestId('rwde-note-deaths')).toBeVisible();
    await expect(page.getByTestId('rwde-note-lines')).toBeVisible();
    await expect(page.getByTestId('rwde-defs').locator('tbody tr')).toHaveCount(3);
    // fields that would bias survival are never offered; too many levels cannot be chosen
    const opts = page.getByTestId('rwde-split-select').locator('option');
    for (const no of ['ADSL.NLOT', 'ADSL.DTHFL', 'ADSL.NMETS', 'ADSL.AGE'])
      await expect(opts.locator(`[value="${no}"]`)).toHaveCount(0);
    await expect(page.locator('option[value="ADSL.NLOT"]')).toHaveCount(0);
    await expect(page.locator('option[value="ADSL.HISTOL"]')).toBeDisabled();
    await expect(page.locator('option[value="ADSL.SEX"]')).toBeEnabled();
    // two levels: two curves, the cause switch, Gray's test and the ratio
    await split(page, 'ADSL.SEX');
    for (const id of KM) await expect(tile(page, id).locator('.cl-risk__row')).toHaveCount(2);
    await expect(page.getByTestId('rwde-cif-cause')).toBeVisible();
    await expect(page.getByTestId('rwde-hr-warning')).toBeVisible();
    await expect(page.getByTestId('rwde-confound')).toBeVisible();
    await expect(page.getByTestId('rwde-gray')).toContainText('p = 0.162');
    await expect(page.getByTestId('rwde-hr').locator('tbody tr')).toHaveCount(2);
    await expect(page.getByTestId('rwde-hr-none')).toHaveCount(0);
    await page.getByTestId('rwde-cif-cause').locator('[data-cause=death]').click();
    await expect(page.getByTestId('rwde-gray')).toContainText('p = 0.014');
    // three levels of one cancer's marker: the ratio goes, the scope is said
    await split(page, 'ADSL.EGFR');
    await expect(page.getByTestId('rwde-hr')).toHaveCount(0);
    await expect(page.getByTestId('rwde-hr-none')).toBeVisible();
    await expect(page.getByTestId('rwde-split-status')).toContainText('910');
    await expect(page.getByTestId('rwde-split-status')).toContainText('1,690');
    for (const id of KM) await expect(tile(page, id).locator('.cl-risk__row')).toHaveCount(3);
  });
}

test('the views follow the current group: one level, an empty group, the table views @smoke', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const women = { v: 1, where: { field: 'ADSL.SEX', op: 'in', value: ['F'] } };
  await page.addInitScript((g) => localStorage.setItem('cl-rwd-group', g), stored(women));
  await page.goto('/en/rwd/endpoints/');
  await waitForRwd(page);
  await expect(page.getByTestId('group-current')).toHaveText('1,205');
  await drawn(page);
  await expect(tile(page, 'rwde-rwos').locator('.cl-risk__row').first()).toContainText('1,205');
  await split(page, 'ADSL.SEX');
  await expect(page.getByTestId('rwde-split-status')).toHaveText(
    'Every patient of the group has the same Sex: one curve, nothing to compare.',
  );
  await expect(page.getByTestId('rwde-hr')).toHaveCount(0);
  // the incidence as not split: both events, and Gray's test says why it is not given
  await expect(tile(page, 'rwde-cif').locator('.cl-legend > li')).toHaveText([
    'Next treatment line',
    'Death before a next line',
  ]);
  await expect(page.getByTestId('rwde-gray')).toHaveText(
    'Gray’s test: one level only, so there is nothing to compare.',
  );
  await expect(page.getByTestId('rwde-cif-cause')).toHaveCount(0);
  // a marker of a cancer the group has none of: the tiles say so
  await page.evaluate(() =>
    (
      window as unknown as { cancerlens: { rwdGroup: { set: (g: unknown) => boolean } } }
    ).cancerlens.rwdGroup.set({
      v: 1,
      where: { field: 'ADSL.CANCTYPE', op: 'in', value: ['BREAST'] },
    }),
  );
  await split(page, 'ADSL.EGFR');
  for (const id of [...KM, 'rwde-cif'])
    await expect(tile(page, id)).toContainText('No Lung (NSCLC) patient in the group.');
  // the table view of a split chart
  await split(page, 'ADSL.HORMONE');
  await page.evaluate(() =>
    (
      window as unknown as { cancerlens: { rwdGroup: { reset: () => void } } }
    ).cancerlens.rwdGroup.reset(),
  );
  await expect(page.getByTestId('rwde-split-status')).toContainText('Prostate');
  const t = tile(page, 'rwde-rwos');
  await t.getByTestId('as-table').click();
  await expect(t.getByTestId('tile-table').locator('tbody tr')).toHaveCount(2);
  await expect(t.getByTestId('tile-table')).toContainText('Hormone-sensitive');
  const c = tile(page, 'rwde-cif');
  await c.getByTestId('as-table').click();
  await expect(c.getByTestId('tile-table').locator('thead')).toContainText(
    'Castration-resistant: cumulative incidence',
  );
});

test('the Inspector traces a cohort tile in the cohort’s specification, not the trial’s', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto('/en/rwd/endpoints/');
  await waitForRwd(page);
  await drawn(page);
  await split(page, 'ADSL.SEX');
  await tile(page, 'rwde-cif').getByTestId('tile-inspect').click();
  const data = page.getByTestId('inspector-data');
  await expect(data).toContainText('OSKELAN-RW cohort’s analysis datasets (ANL)');
  await expect(data).not.toContainText('read from the ADaM datasets');
  const lin = page.getByTestId('rwd-lineage');
  await expect(lin.locator('[data-kind=anl]')).toHaveCount(5);
  await expect(lin).toContainText('Cohort analysis dataset ADTTE: Event or Censoring Description');
  await expect(lin).toContainText('Cohort analysis dataset ADSL: Sex');
  // the endpoint variables point to the endpoint definitions; the others say there is no rule
  await expect(lin.locator('[data-kind=anl]').filter({ hasText: 'ADTTE.AVAL' })).toContainText(
    'Derived by the endpoint definitions of docs/rwd-data-spec.md §9',
  );
  await expect(lin.locator('[data-kind=anl]').filter({ hasText: 'ADSL.SEX' })).toHaveText(
    /ADSL\.SEX\s*Cohort analysis dataset ADSL: SexThe specification records no rule from the CDM to this variable\.$/,
  );
  await expect(page.getByTestId('request-group')).toContainText('"where"');
  await page.keyboard.press('Escape');
  // the overview's tiles too
  await page.goto('/en/rwd/');
  await waitForRwd(page);
  await tile(page, 'rwd-km').getByTestId('tile-inspect').click();
  await expect(page.getByTestId('rwd-lineage')).toContainText('Cohort analysis dataset ADTTE');
});

test('the trial’s overview carries none of the endpoints page’s code', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/en/');
  await waitForData(page);
  await page.waitForLoadState('networkidle');
  const urls = await page.evaluate(() =>
    performance.getEntriesByType('resource').map((e) => e.name),
  );
  expect(urls.filter((u) => u.includes('/rwd/'))).toEqual([]);
  for (const u of urls.filter((x) => /\.js(\?|$)/.test(new URL(x).pathname)))
    expect(
      (await (await page.request.get(u)).text()).includes('is neither a next line nor a death'),
      u,
    ).toBe(false);
});

test.describe('the numbers at risk stand apart', () => {
  for (const width of [1440, 1024, 390] as const)
    test(`${width} px, three languages, not split and split by sex`, async ({ browser }) => {
      test.setTimeout(120_000);
      for (const locale of LOCALES) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        await page.goto(`/${locale}/rwd/endpoints/`);
        await waitForRwd(page);
        await drawn(page);
        for (const by of [null, 'ADSL.SEX']) {
          if (by) await split(page, by);
          for (const id of KM) {
            const rows = tile(page, id).getByTestId('risk-table').locator('.cl-risk__row');
            await expect(rows).toHaveCount(by ? 2 : 1);
            // every number is placed (after the chart is drawn at its width) …
            await expect(rows.first().locator('.cl-risk__n')).not.toHaveCount(0);
            for (let i = 0; i < (by ? 2 : 1); i++) {
              const boxes = await rows
                .nth(i)
                .locator('.cl-risk__n')
                .evaluateAll((els) =>
                  els.map((e) => {
                    const r = e.getBoundingClientRect();
                    return [r.left, r.right] as const;
                  }),
                );
              expect(boxes.length, `${locale} ${width} ${id} ${by} row ${i}`).toBeGreaterThan(2);
              // … and no two neighbours overlap
              for (let k = 1; k < boxes.length; k++)
                expect(
                  boxes[k]![0],
                  `${locale} ${width} ${id} ${by} row ${i}: ${k}`,
                ).toBeGreaterThan(boxes[k - 1]![1]);
            }
          }
        }
        await page.close();
      }
    });
});

test.describe('the first paint does not move', () => {
  for (const [width, height] of [
    [1440, 3200],
    [1024, 4200],
    [390, 7000],
  ] as const)
    test(`${width} px`, async ({ browser }) => {
      test.setTimeout(120_000);
      for (const locale of LOCALES) {
        const page = await browser.newPage({ viewport: { width, height } });
        await page.addInitScript(() => {
          const w = window as unknown as { __cls: number };
          w.__cls = 0;
          new PerformanceObserver((list) => {
            for (const e of list.getEntries() as unknown as {
              value: number;
              hadRecentInput: boolean;
            }[])
              if (!e.hadRecentInput) w.__cls += e.value;
          }).observe({ type: 'layout-shift', buffered: true });
        });
        await page.goto(`/${locale}/rwd/endpoints/`);
        await waitForRwd(page);
        await drawn(page);
        await page.waitForTimeout(500);
        const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
        expect(cls, `${locale} ${width}`).toBeLessThan(0.1);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          `${locale} ${width}`,
        ).toBeLessThanOrEqual(width);
        await page.close();
      }
    });
});

test.describe('screenshot baselines', () => {
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  for (const mode of ['light', 'dark'] as const)
    test(`the endpoints split by sex: rwOS and the cumulative incidence, ${mode}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: mode });
      await page.goto('/en/rwd/endpoints/');
      await waitForRwd(page);
      await drawn(page);
      await split(page, 'ADSL.SEX');
      await expect(tile(page, 'rwde-rwos').locator('.cl-risk__row')).toHaveCount(2);
      const tall = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
      await page.setViewportSize({ width: 1440, height: tall });
      await page.evaluate(() => document.fonts.ready);
      await page.addStyleTag({ content: '.cl-chart { will-change: transform; }' });
      await page.mouse.move(0, 0);
      await expect(tile(page, 'rwde-rwos').locator('.cl-chart')).toHaveScreenshot(
        `rwde-rwos-${mode}.png`,
      );
      await expect(tile(page, 'rwde-cif').locator('.cl-chart')).toHaveScreenshot(
        `rwde-cif-${mode}.png`,
      );
    });
});
