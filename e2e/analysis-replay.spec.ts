import type { Page } from '@playwright/test';
import { expect, test, tile, waitForData } from './fixtures';
import { setGroup } from './home';

/**
 * The analysis page's data-maturity replay (Step 42): the tile in the three languages; the last
 * cut-off gives the numbers of the page's Kaplan-Meier and comparison tiles (PFS and OS, the
 * default group and a group of Japanese patients); the stepper by keyboard and by its buttons
 * (one address entry replaced per step, read out); no Play and no change by itself under reduced
 * motion; Play, Pause and the end of playing with motion; the current group (a group on data the
 * frames do not hold, a group none of whose patients had joined yet, an empty one); the table
 * view; no large layout shift when the page opens scrolled to the section; the screenshot
 * baselines of the charts.
 */
test.describe.configure({ mode: 'parallel' });

const T = 'analysis-replay';
const DATES = [
  '2023-06-05',
  '2023-09-05',
  '2023-12-05',
  '2024-03-05',
  '2024-06-05',
  '2024-09-05',
  '2024-12-05',
];

/** Scroll to the section (the replay starts near the screen) and wait for the frame shown. */
async function ready(page: Page) {
  await waitForData(page);
  await page.locator('#analysis-maturity').scrollIntoViewIfNeeded();
  await expect(tile(page, T).locator('.cl-chart[data-rendered]')).toHaveCount(2, {
    timeout: 30_000,
  });
  await expect(tile(page, T)).not.toHaveAttribute('aria-busy', 'true');
}
const readout = (page: Page) => page.getByTestId('replay-readout');
const arms = (page: Page) =>
  page
    .getByTestId('replay-arm')
    .evaluateAll((ls) =>
      ls.map((l) => [Number(l.dataset['n']), Number(l.dataset['events']), l.dataset['median']]),
    );
/** Wait until every frame is here (the table view has no row being computed). */
async function allFrames(page: Page) {
  await expect
    .poll(() => page.evaluate(() => performance.getEntriesByName('cl-replay-all').length), {
      timeout: 30_000,
    })
    .toBe(1);
}

const TITLES = {
  en: ['Data maturity (replay)', 'Progression-free survival at each data cut-off'],
  ja: ['データの成熟（リプレイ）', '各データカットオフ時点の無増悪生存期間'],
  zh: ['数据成熟度（回放）', '各数据截止日的无进展生存期'],
} as const;
const LAST = {
  en: 'Dec 5, 2024 · 7 of 7',
  ja: '2024年12月5日 · 7 / 7',
  zh: '2024年12月5日 · 第 7 / 7 个',
};

for (const l of ['en', 'ja', 'zh'] as const)
  test(`${l}: the section and the tile, the notice, the stepper at the published cut-off`, async ({
    page,
  }) => {
    await page.goto(`/${l}/analysis/`);
    await ready(page);
    const [section, title] = TITLES[l];
    await expect(page.locator('#analysis-maturity')).toHaveText(section);
    await expect(tile(page, T).locator('h3')).toHaveText(title);
    await expect(page.getByTestId('replay-notice')).toBeVisible();
    await expect(page.getByTestId('replay-differs').locator('li')).toHaveCount(5);
    await expect(tile(page, T).getByTestId('tile-summary')).not.toBeEmpty();
    await expect(page.getByTestId('replay-date')).toHaveText(LAST[l]);
    await expect(page.getByTestId('replay-slider')).toHaveAttribute('aria-valuetext', /2024/);
    // the same numbers in every language
    expect(await arms(page)).toEqual([
      [236, 131, '341'],
      [231, 158, '283'],
    ]);
    await expect(page.getByTestId('replay-hr')).toHaveAttribute('data-status', 'ok');
    // under reduced motion (every test here): no Play
    await expect(page.getByTestId('replay-play')).toHaveCount(0);
  });

for (const ep of ['PFS', 'OS'] as const)
  test(`${ep}: the last cut-off has the numbers of the Kaplan-Meier and comparison tiles`, async ({
    page,
  }) => {
    await page.goto(`/en/analysis/${ep === 'OS' ? '?ep=OS&rep=OS' : ''}`);
    await ready(page);
    const compare = async () => {
      const ro = tile(page, 'analysis-tte').getByTestId('tte-readout');
      const row = (name: RegExp) =>
        ro
          .locator('tr', { has: page.locator('th', { hasText: name }) })
          .locator('td')
          .evaluateAll((ts) => ts.map((t) => t.getAttribute('data-value')));
      const n = (await row(/^Patients$/)).map(Number);
      const ev = (await row(/^Events$/)).map(Number);
      const med = await row(/^Median/);
      expect(await arms(page)).toEqual(n.map((x, i) => [x, ev[i], med[i] ?? undefined]));
      const hr = Number(await ro.getByTestId('tte-hr').getAttribute('data-value'));
      expect(Number(await page.getByTestId('replay-hr').getAttribute('data-hr'))).toBe(hr);
      const p = Number(await ro.getByTestId('tte-p').locator('b').getAttribute('data-value'));
      expect(Number(await page.getByTestId('replay-hr').getAttribute('data-p'))).toBe(p);
    };
    await compare();
    await expect(page.getByTestId('replay-when')).toContainText('the published data');
    // a group of Japanese patients: still the same numbers
    await setGroup(page, {
      v: 1,
      population: 'ITT',
      where: { and: [{ field: 'ADSL.COUNTRY', op: 'in', value: ['JPN'] }] },
    });
    await expect
      .poll(async () => (await arms(page)).reduce((s, a) => s + (a[0] as number), 0))
      .toBe(63);
    await compare();
  });

test('the stepper: keyboard and buttons, the address replaced, the step read out', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await ready(page);
  const slider = page.getByTestId('replay-slider');
  const h = await page.evaluate(() => history.length);
  await slider.focus();
  await page.keyboard.press('Home');
  await expect(page).toHaveURL(/[?&]rcut=2023-06-05\b/);
  await expect(readout(page)).toHaveAttribute('data-cutoff', '2023-06-05');
  await expect(page.getByTestId('replay-date')).toHaveText('Jun 5, 2023 · 1 of 7');
  await expect(slider).toHaveAttribute('aria-valuetext', 'Cut-off Jun 5, 2023, 1 of 7');
  expect(await arms(page)).toEqual([
    [92, 12, '175'],
    [91, 16, '220'],
  ]);
  await expect(page.getByTestId('replay-when')).toContainText('rebuilt from the published data');
  // a step of the slider is said by its own value text, not by the page's live region
  await page.waitForTimeout(800);
  await expect(page.getByTestId('analysis-live')).toHaveText('');
  // the cut-off shown is no live region (it would be read at every step of Play)
  await expect(page.getByTestId('replay-date')).not.toHaveAttribute('aria-live', /./);
  expect(await page.getByTestId('replay-date').evaluate((e) => e.tagName)).toBe('SPAN');
  await expect(page.getByTestId('replay-prev')).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  await expect(readout(page)).toHaveAttribute('data-cutoff', '2023-09-05');
  // a button's step is read out (the focus stays on the button)
  await page.getByTestId('replay-next').click();
  await expect(readout(page)).toHaveAttribute('data-cutoff', '2023-12-05');
  await expect(page.getByTestId('analysis-live')).toHaveText('Cut-off Dec 5, 2023, 3 of 7');
  await page.getByTestId('replay-prev').click();
  await expect(readout(page)).toHaveAttribute('data-cutoff', '2023-09-05');
  await expect(page.getByTestId('analysis-live')).toHaveText('Cut-off Sep 5, 2023, 2 of 7');
  expect(await arms(page)).toEqual([
    [139, 22, '281'],
    [140, 32, '244'],
  ]);
  // every step replaced the entry
  expect(await page.evaluate(() => history.length)).toBe(h);
  // the endpoint: a new entry; Back returns to PFS at the same cut-off
  await tile(page, T).getByTestId('replay-ep').getByRole('button', { name: 'OS' }).click();
  await expect(page).toHaveURL(/[?&]rep=OS\b/);
  expect(await page.evaluate(() => history.length)).toBe(h + 1);
  await expect(tile(page, T).locator('h3')).toHaveText('Overall survival at each data cut-off');
  expect(await arms(page)).toEqual([
    [139, 6, undefined],
    [140, 10, undefined],
  ]);
  await page.goBack();
  await expect(page).not.toHaveURL(/rep=OS/);
  await expect(readout(page)).toHaveAttribute('data-cutoff', '2023-09-05');
  // a reload keeps the cut-off; End goes back to the published one, out of the address
  await page.reload();
  await ready(page);
  await expect(readout(page)).toHaveAttribute('data-cutoff', '2023-09-05');
  await page.getByTestId('replay-slider').focus();
  await page.keyboard.press('End');
  await expect(readout(page)).toHaveAttribute('data-cutoff', '2024-12-05');
  await expect(page).not.toHaveURL(/rcut=/);
  await expect(page.getByTestId('replay-next')).toBeDisabled();
});

test('the trend and the table view: every cut-off, patients and events never decrease', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await ready(page);
  await allFrames(page);
  const t = tile(page, T);
  await t.getByTestId('as-table').click();
  const rows = t.locator('tbody tr');
  await expect(rows).toHaveCount(7);
  await expect(t.locator('tbody')).not.toContainText('Being computed');
  const cells = await rows.evaluateAll((rs) =>
    rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.textContent ?? '')),
  );
  const total = cells.map((c) => Number(c[0]) + Number(c[2]));
  const events = cells.map((c) => Number(c[1]) + Number(c[3]));
  expect(total).toEqual([183, 279, 379, 466, 467, 467, 467]);
  expect(events).toEqual([28, 54, 97, 157, 213, 249, 289]);
  expect(cells.map((c) => c[4])).toEqual(['0.78', '0.62', '0.78', '0.67', '0.75', '0.72', '0.73']);
  await t.getByRole('button', { name: 'Chart', exact: true }).click();
  await expect(page.getByTestId('replay-trend').locator('.cl-chart[data-rendered]')).toBeAttached();
});

test('reduced motion: no Play, and the cut-off never changes by itself', async ({ page }) => {
  await page.goto('/en/analysis/?rcut=2023-06-05');
  await ready(page);
  await allFrames(page);
  await expect(page.getByTestId('replay-play')).toHaveCount(0);
  await page.waitForTimeout(2500);
  await expect(readout(page)).toHaveAttribute('data-cutoff', '2023-06-05');
});

test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('Play steps through the cut-offs, Pause stops, Space toggles, the end stops', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.goto('/en/analysis/?rcut=2024-06-05');
    await ready(page);
    await allFrames(page);
    const play = page.getByTestId('replay-play');
    await expect(play).toHaveText('Play');
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'true');
    await expect(readout(page)).toHaveAttribute('data-cutoff', '2024-09-05', { timeout: 5_000 });
    // playing is read out once, not at every cut-off
    await page.waitForTimeout(800);
    await expect(page.getByTestId('analysis-live')).toHaveText(
      'Playing the cut-offs one after another.',
    );
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'false');
    await page.waitForTimeout(2500);
    await expect(readout(page)).toHaveAttribute('data-cutoff', '2024-09-05');
    // the keyboard: Space on the focused button plays again, to the end, where it stops
    await play.focus();
    await page.keyboard.press('Space');
    await expect(readout(page)).toHaveAttribute('data-cutoff', '2024-12-05', { timeout: 5_000 });
    await expect(play).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('analysis-live')).toContainText('The last cut-off');
    // from the last cut-off Play starts again at the first; a step of the slider stops it
    await play.click();
    await expect(readout(page)).toHaveAttribute('data-cutoff', DATES[0]!);
    await page.getByTestId('replay-slider').focus();
    await page.keyboard.press('ArrowRight');
    await expect(play).toHaveAttribute('aria-pressed', 'false');
    await page.waitForTimeout(2500);
    await expect(readout(page)).toHaveAttribute('data-cutoff', DATES[1]!);
  });
});

test('the current group: data the frames do not hold, nobody yet, nobody at all', async ({
  page,
}) => {
  await page.goto('/en/analysis/?rcut=2023-06-05');
  await ready(page);
  const t = tile(page, T);
  // a response is not rebuilt for earlier cut-offs
  await setGroup(page, {
    v: 1,
    population: 'ITT',
    where: { and: [{ field: 'DERIVED.BOR', op: 'in', value: ['CR', 'PR'] }] },
  });
  await expect(t.getByTestId('tile-empty')).toContainText('which the replay does not rebuild');
  await expect(t.getByTestId('tile-empty')).toContainText('Best overall response');
  // patients randomized from 2024: nobody at the first cut-off, the stepper still there
  await setGroup(page, {
    v: 1,
    population: 'ITT',
    where: { and: [{ field: 'ADSL.RANDDT', op: 'between', value: { min: '2024-01-01' } }] },
  });
  await expect(t.getByTestId('tile-empty')).toHaveText(
    'No patient of the current group had been randomized by Jun 5, 2023.',
  );
  await page.getByTestId('replay-slider').focus();
  await page.keyboard.press('End');
  await expect(t.getByTestId('tile-empty')).toHaveCount(0);
  await expect(readout(page)).toHaveAttribute('data-cutoff', '2024-12-05');
  // one arm: no ratio, the status in words
  await setGroup(page, {
    v: 1,
    population: 'ITT',
    where: { and: [{ field: 'ADSL.TRT01P', op: 'in', value: ['Chemotherapy + Biologic'] }] },
  });
  await expect(page.getByTestId('replay-hr')).toHaveAttribute('data-status', 'levels');
  // no cut-off has a ratio: a sentence instead of an empty trend chart
  await expect(page.getByTestId('replay-trend-none')).toBeVisible();
  await expect(page.getByTestId('replay-trend')).toHaveCount(0);
  await expect(page.getByTestId('replay-arm')).toHaveCount(1);
  // nobody at all
  await setGroup(page, {
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.AGE', op: 'lt', value: 0 },
  });
  await expect(t.getByTestId('tile-empty')).toHaveText(
    'The current group has no patients, so there is nothing to draw.',
  );
});

test('the Inspector: drawn in the browser, the variables read', async ({ page }) => {
  await page.goto('/en/analysis/');
  await ready(page);
  await tile(page, T).getByTestId('tile-inspect').click();
  const drawer = page.getByRole('region', { name: 'Inspector' });
  await expect(drawer.getByTestId('inspector-data')).toContainText('no engine request');
  await expect(drawer.getByTestId('inspector-data')).toContainText('ADTTE.AVAL');
  await expect(drawer.getByTestId('inspector-data')).toContainText('ADSL.STRAT1R');
  await expect(drawer.getByTestId('inspector-data-rows')).toHaveText('467 patients drawn');
});

test.describe('reserved heights', () => {
  for (const width of [375, 1280])
    test(`opened scrolled to the replay at ${width} px: no large layout shift`, async ({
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
        const go = () => {
          const el = document.getElementById('analysis-maturity');
          if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 100);
          else requestAnimationFrame(go);
        };
        requestAnimationFrame(go);
      });
      await page.goto('/en/analysis/');
      await expect(
        page.locator(`[data-testid=view-${T}] .cl-chart[data-rendered]`).nth(1),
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
    test(`the curves and the trend, ${mode}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      await page.goto('/en/analysis/?rcut=2024-03-05');
      await ready(page);
      await allFrames(page);
      const tall = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
      await page.setViewportSize({ width: 1280, height: tall });
      await page.addStyleTag({ content: '.cl-chart { will-change: transform; }' });
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await expect(page.getByTestId('replay-plot').locator('.cl-chart')).toHaveScreenshot(
        `replay-km-${mode}.png`,
      );
      await expect(page.getByTestId('replay-trend').locator('.cl-chart')).toHaveScreenshot(
        `replay-trend-${mode}.png`,
      );
    });
});
