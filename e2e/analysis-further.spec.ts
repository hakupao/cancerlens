import type { Page } from '@playwright/test';
import { expect, test, tile, waitForData } from './fixtures';
import type { Row } from '../src/pipeline/adam/types.ts';
import { PUBLISHED_SEED, runPipeline } from '../src/pipeline/index.ts';
import { setGroup } from './home';

/**
 * The analysis page's further analyses (Step 40): the competing-risk tile (CIF-A, CIF-B by cause,
 * Gray's test) and the ORV-BM1 cut-point tile (the slider, the sides of the cut, the exploratory
 * label) in the three languages; the numbers of the default group against the Step 39 reference
 * (statistical-methods §8–§9, `src/ui/analysis/competing.test.ts` checks the same in Node); the
 * slider by keyboard (one address entry replaced per step); the states a group can reach (one
 * patient: an empty side and one arm; no patient with a value; no patient); the table views; no
 * large layout shift when the page opens scrolled to the section; and the screenshot baselines
 * of the two charts.
 */
test.describe.configure({ mode: 'parallel' });

const ready = async (page: Page) => {
  await waitForData(page);
  for (const id of ['analysis-cif', 'analysis-cutpoint'])
    await expect(tile(page, id).locator('.cl-chart[data-rendered]')).toBeAttached({
      timeout: 30_000,
    });
};

const TITLES = {
  en: ['Cumulative incidence of progression', 'ORV-BM1 cut-point'],
  ja: ['増悪の累積発生率', 'ORV-BM1 のカットポイント'],
  zh: ['疾病进展的累积发生率', 'ORV-BM1 切点'],
} as const;

for (const l of ['en', 'ja', 'zh'] as const)
  test(`${l}: both tiles drawn, with their titles, the exploratory label and a summary`, async ({
    page,
  }) => {
    await page.goto(`/${l}/analysis/`);
    await ready(page);
    const [cif, cut] = TITLES[l];
    await expect(tile(page, 'analysis-cif').locator('h3')).toHaveText(cif);
    await expect(tile(page, 'analysis-cutpoint').locator('h3')).toContainText(cut);
    await expect(page.getByTestId('cut-exploratory')).toBeVisible();
    await expect(page.getByTestId('cif-vskm')).toBeVisible();
    for (const id of ['analysis-cif', 'analysis-cutpoint'])
      await expect(tile(page, id).getByTestId('tile-summary')).not.toBeEmpty();
    // the same numbers in every language
    await expect(page.getByTestId('cif-gray')).toHaveAttribute('data-status', 'ok');
    await expect(page.locator('[data-testid=cut-row][data-side=overall]')).toHaveAttribute(
      'data-n',
      '449',
    );
  });

test('the default group: the Step 39 reference numbers', async ({ page }) => {
  await page.goto('/en/analysis/');
  await ready(page);
  const arms = page.getByTestId('cif-arm');
  await expect(arms).toHaveCount(2);
  expect(
    await arms.evaluateAll((ls) =>
      ls.map((l) => [l.dataset['n'], l.dataset['events'], l.dataset['competing']]),
    ),
  ).toEqual([
    ['236', '123', '8'],
    ['231', '144', '14'],
  ]);
  const gray = page.getByTestId('cif-gray');
  expect(Number(await gray.getAttribute('data-statistic'))).toBeCloseTo(3.9642, 4);
  expect(Number(await gray.getAttribute('data-p'))).toBeCloseTo(0.0465, 4);
  await expect(gray).toContainText('χ² = 3.96 (1 df), p = 0.046');
  // the cut at P50: 100.4 U/mL, 225 at or above, 224 below
  await expect(page.getByTestId('cut-value')).toHaveText('P50 · 100.4 U/mL');
  const row = (side: string) => page.locator(`[data-testid=cut-row][data-side=${side}]`);
  await expect(row('high')).toHaveAttribute('data-n', '225');
  await expect(row('low')).toHaveAttribute('data-n', '224');
  await expect(row('high')).toContainText('0.59 (0.42–0.83)');
  await expect(row('low')).toContainText('0.82 (0.58–1.15)');
  await expect(row('overall')).toContainText('0.70 (0.56–0.89)');
  await expect(page.getByTestId('cut-diff')).toContainText('z = -1.31, p = 0.190');
  await expect(page.getByTestId('cut-smaller')).not.toHaveAttribute('data-warn', 'true');
});

test('the slider: keyboard steps of 5 percentiles, the value read out, the address replaced', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await ready(page);
  const slider = page.getByTestId('cut-slider');
  await expect(slider).toHaveAttribute('aria-valuetext', 'Percentile 50: 100.4 U/mL');
  const h = await page.evaluate(() => history.length);
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/[?&]cut=55\b/);
  await expect(page.getByTestId('cut-value')).toHaveText('P55 · 108.1 U/mL');
  await expect(slider).toHaveAttribute('aria-valuetext', 'Percentile 55: 108.1 U/mL');
  await page.keyboard.press('End');
  await expect(page.getByTestId('cut-value')).toHaveText('P80 · 150.9 U/mL');
  // at P80 the side at or above the cut has 91 patients: said with the warning
  await expect(page.getByTestId('cut-smaller')).toHaveAttribute('data-warn', 'true');
  await expect(page.getByTestId('cut-smaller')).toContainText('n = 91, under 100 patients');
  await expect(page.locator('[data-testid=cut-row][data-side=high]')).toContainText(
    '0.41 (0.23–0.70)',
  );
  await page.keyboard.press('Home');
  await expect(page.getByTestId('cut-value')).toHaveText('P20 · 65.0 U/mL');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('cut-value')).toHaveText('P20 · 65.0 U/mL');
  // every step replaced the entry: Back leaves the page's views, not each step
  expect(await page.evaluate(() => history.length)).toBe(h);
  await expect(page).toHaveURL(/[?&]cut=20\b/);
  // a reload keeps the cut
  await page.reload();
  await ready(page);
  await expect(page.getByTestId('cut-value')).toHaveText('P20 · 65.0 U/mL');
  // the table view: every cut
  await tile(page, 'analysis-cutpoint').getByTestId('as-table').click();
  await expect(tile(page, 'analysis-cutpoint').locator('tbody tr')).toHaveCount(13);
});

test('competing risks: death by cause, few events said, Gray never a bare p = 1', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await ready(page);
  const t = tile(page, 'analysis-cif');
  const h = await page.evaluate(() => history.length);
  await t.getByRole('button', { name: 'Death by cause' }).click();
  await expect(page).toHaveURL(/[?&]cif=pd\b/);
  expect(await page.evaluate(() => history.length)).toBe(h + 1);
  await expect(t.locator('h3')).toHaveText(
    'Cumulative incidence of death from progressive disease',
  );
  await expect(page.getByTestId('cif-few')).toHaveCount(0);
  await t.getByTestId('cif-cause').getByRole('button', { name: 'Adverse event' }).click();
  await expect(page).toHaveURL(/[?&]cif=ae\b/);
  await expect(page.getByTestId('cif-few')).toContainText('Only 7 events of interest');
  expect(Number(await page.getByTestId('cif-gray').getAttribute('data-statistic'))).toBeCloseTo(
    1.3927,
    4,
  );
  await t.getByTestId('cif-cause').getByRole('button', { name: 'Other' }).click();
  await expect(t).toContainText('“Other” holds the deaths before progression');
  // the table view: a row per 3 months, the patients at risk
  await t.getByTestId('as-table').click();
  await expect(t.locator('thead th')).toContainText(['Month', 'KVR-3318: at risk']);
  await expect(t.locator('tbody tr').first()).toContainText('236');
  await page.goBack();
  await expect(page).toHaveURL(/[?&]cif=ae\b/);
});

test('states a group can reach: one patient, no patient with a value, no patient', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await ready(page);
  // one ITT patient with a value: the cut puts them at or above it; below it nobody
  const one = (runPipeline(PUBLISHED_SEED).adam.datasets as Record<string, Row[]>)['ADSL']!.find(
    (r) => r['ITTFL'] === 'Y' && typeof r['ORVBM1BL'] === 'number',
  )!['USUBJID'];
  await setGroup(page, {
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.USUBJID', op: 'in', value: [one] },
  });
  const t = tile(page, 'analysis-cutpoint');
  await expect(page.locator('[data-testid=cut-row][data-side=low]')).toContainText(
    'No patient on this side',
  );
  await expect(page.locator('[data-testid=cut-row][data-side=high]')).toContainText('one arm only');
  await expect(page.getByTestId('cut-diff')).toContainText('not computed');
  await expect(page.getByTestId('cif-gray')).toHaveAttribute('data-status', 'one-group');
  await expect(page.getByTestId('cif-gray')).toContainText('one arm only');
  await expect(t.getByTestId('tile-summary')).toContainText(
    'at or above it 1 patient, hazard ratio Patients of one arm only: nothing to compare; below it 0 patients',
  );
  // the curves' table view: the one arm with a patient, no column of 0% for the other
  const c = tile(page, 'analysis-cif');
  await c.getByTestId('as-table').click();
  await expect(c.locator('thead th')).toHaveCount(4);
  await expect(c.locator('thead th')).toContainText([
    'Month',
    ': cumulative incidence',
    ': 95% CI',
    ': at risk',
  ]);
  await c.getByRole('button', { name: 'Chart', exact: true }).click();
  // nobody with a value: the cut-point says so; the curves are still drawn
  await setGroup(page, {
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.ORVBM1BL', op: 'isMissing' },
  });
  await expect(t.getByTestId('tile-empty')).toContainText(
    'No patient of the current group has an ORV-BM1 value',
  );
  await expect(tile(page, 'analysis-cif').locator('.cl-chart')).toBeAttached();
  // nobody at all
  await setGroup(page, {
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.AGE', op: 'lt', value: 0 },
  });
  for (const id of ['analysis-cif', 'analysis-cutpoint'])
    await expect(tile(page, id).getByTestId('tile-empty')).toContainText(
      'The current group has no patients',
    );
});

test.describe('reserved heights', () => {
  for (const width of [375, 1280])
    test(`opened scrolled to the further analyses at ${width} px: no large layout shift`, async ({
      browser,
    }) => {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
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
        // the browser's scroll restoration, once the section is there
        const go = () => {
          const el = document.getElementById('analysis-further');
          if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 100);
          else requestAnimationFrame(go);
        };
        requestAnimationFrame(go);
      });
      await page.goto('/en/analysis/');
      await expect(
        page.locator('[data-testid=view-analysis-cutpoint] .cl-chart[data-rendered]'),
      ).toBeAttached({ timeout: 30_000 });
      await page.waitForTimeout(500);
      const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
      expect(cls, `${width}`).toBeLessThan(0.1);
      await page.close();
    });
});

test.describe('screenshot baselines', () => {
  test.use({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  for (const mode of ['light', 'dark'] as const)
    test(`the two charts, ${mode}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      await page.goto('/en/analysis/');
      await ready(page);
      const tall = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
      await page.setViewportSize({ width: 1280, height: tall });
      await page.addStyleTag({ content: '.cl-chart { will-change: transform; }' });
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      for (const [id, name] of [
        ['analysis-cif', 'cif'],
        ['analysis-cutpoint', 'cutpoint'],
      ] as const)
        await expect(tile(page, id).locator('.cl-chart')).toHaveScreenshot(`${name}-${mode}.png`);
    });
});
