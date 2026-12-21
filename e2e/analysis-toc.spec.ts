import type { Locator, Page } from '@playwright/test';
import { expect, LOCALES, test, tile, waitForData } from './fixtures';
import { setGroup } from './home';

/**
 * Step 59: the analysis page's contents strip and the boxes that scroll only once chosen.
 * - The strip: in the exported HTML in the three languages (a named nav, seven plain links to the
 *   section headings); a link puts its heading under the strip (1440 and 390 wide), and the next
 *   Tab goes on in that section; an address with an anchor lands there too; an unknown anchor,
 *   or one with a patient in the address, is not an error.
 * - With a mouse, a table box of the analysis page leaves the wheel to the page until it is
 *   clicked or reached by Tab (then the wheel and the arrow keys scroll it), and says so at its
 *   foot; the swimmer plot's list of lanes leaves the wheel to the page too, without the line.
 *   A dashboard cell's table keeps scrolling under the wheel at once (the change is the analysis
 *   page's only).
 */
test.describe.configure({ mode: 'parallel' });

const SECTIONS = ['population', 'tte', 'resp', 'safety', 'further', 'genomics', 'maturity'];
const NAMES = { en: 'On this page', ja: 'このページの内容', zh: '本页内容' } as const;
const SAFETY = { en: 'Safety', ja: '安全性', zh: '安全性' } as const;

/** The page's sections are there (their blocks keep their reserved heights from then on). */
async function ready(page: Page) {
  await waitForData(page);
  await expect(page.locator('#analysis-maturity')).toBeAttached({ timeout: 30_000 });
}

const bottomOf = (l: Locator) => l.evaluate((e) => e.getBoundingClientRect().bottom);
const topOf = (l: Locator) => l.evaluate((e) => e.getBoundingClientRect().top);
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);
const scrollTop = (l: Locator) => l.evaluate((e) => e.scrollTop);

/** The heading stands just under the strip (and stays there while the page draws). */
async function underStrip(page: Page, id: string) {
  const strip = page.getByTestId('analysis-toc');
  const heading = page.locator(`#analysis-${id}`);
  await expect
    .poll(async () => (await topOf(heading)) - (await bottomOf(strip)), { timeout: 10_000 })
    .toBeGreaterThanOrEqual(0);
  await page.waitForTimeout(500);
  const gap = (await topOf(heading)) - (await bottomOf(strip));
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(16);
}

/** Turn the wheel over the middle of `box` and wait until something has moved. */
async function wheelOver(page: Page, box: Locator) {
  const b = (await box.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + Math.min(b.height / 2, 200));
  const before = { page: await scrollY(page), box: await scrollTop(box) };
  await page.mouse.wheel(0, 300);
  await expect
    .poll(async () => (await scrollY(page)) + (await scrollTop(box)), { timeout: 5_000 })
    .toBeGreaterThan(before.page + before.box + 100);
  await page.waitForTimeout(300);
  return { page: (await scrollY(page)) - before.page, box: (await scrollTop(box)) - before.box };
}

/** `el` in the middle of the window, the page free to scroll both ways. */
const centre = (l: Locator) => l.evaluate((e) => e.scrollIntoView({ block: 'center' }));

for (const l of LOCALES)
  test(`${l}: the exported page has the contents: a named nav, seven links to the sections`, async ({
    request,
  }) => {
    const html = await (await request.get(`/${l}/analysis/`)).text();
    const nav = html.match(/<nav class="cl-toc"[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? '';
    expect(nav).toContain(`aria-label="${NAMES[l]}"`);
    expect(nav).toContain('data-testid="analysis-toc"');
    expect([...nav.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1])).toEqual(
      SECTIONS.map((s) => `#analysis-${s}`),
    );
  });

for (const width of [1440, 390])
  test(`${width}: a link of the strip puts its heading under the strip; the next Tab goes on there`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width > 1000 ? 900 : 844 });
    await page.goto('/en/analysis/');
    await ready(page);
    const strip = page.getByTestId('analysis-toc');
    await expect(strip).toHaveRole('navigation');
    await expect(strip).toHaveAccessibleName('On this page');
    const link = strip.getByRole('link', { name: SAFETY.en, exact: true });
    await link.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#analysis-safety$/);
    await underStrip(page, 'safety');
    // the strip stays in view under the shell, whole
    expect(await topOf(strip)).toBe(90);
    // the browser's own mark on the section in view (Chrome)
    expect(await link.evaluate((a) => a.matches(':target-current'))).toBe(true);
    // the next Tab: the section's first control, below the heading
    await page.keyboard.press('Tab');
    const after = await page.evaluate(() => {
      const h = document.getElementById('analysis-safety')!;
      const a = document.activeElement!;
      return !!(h.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(after).toBe(true);
  });

for (const width of [1440, 390])
  test(`${width}: an address with a section's anchor opens there, under the strip`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width > 1000 ? 900 : 844 });
    await page.goto('/en/analysis/#analysis-safety');
    await ready(page);
    await underStrip(page, 'safety');
  });

test('an unknown anchor is not an error; an anchor with a patient in the address lands', async ({
  page,
}) => {
  await page.goto('/en/analysis/#analysis-nope');
  await ready(page);
  await page.waitForTimeout(500);
  expect(await scrollY(page)).toBe(0);
  await page.goto('/en/analysis/?subj=ORVANTA-301-102-0008#analysis-resp');
  await ready(page);
  await underStrip(page, 'resp');
});

test('the strip’s room under the shell is the analysis page’s only, after client navigation too', async ({
  page,
}) => {
  const padding = () =>
    page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingTop);
  await page.goto('/en/analysis/');
  await ready(page);
  expect(await padding()).toBe('138px');
  const nav = page.getByRole('navigation', { name: 'Modules' });
  await nav.getByRole('link', { name: 'Charts' }).click();
  await page.waitForURL('**/en/charts/');
  await expect(page.getByTestId('analysis-toc')).toHaveCount(0);
  expect(await padding()).toBe('98px');
  await nav.getByRole('link', { name: 'Analysis' }).click();
  await page.waitForURL('**/en/analysis/');
  await expect(page.getByTestId('analysis-toc')).toBeVisible();
  expect(await padding()).toBe('138px');
});

test('with a mouse, a table box scrolls under the wheel only once clicked; it says so', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await ready(page);
  const o = tile(page, 'analysis-oncoprint');
  await expect(page.getByTestId('onco')).toBeAttached({ timeout: 30_000 });
  await o.getByTestId('as-table').click();
  const box = o.locator('.cl-tile__table');
  await centre(box);
  // the line at its foot while there is more below
  const hint = () =>
    box.evaluate((e) => {
      const s = getComputedStyle(e, '::after');
      return { content: s.content, opacity: s.opacity, visibility: s.visibility };
    });
  expect(await hint()).toEqual({
    content: '"Click to scroll inside" / ""',
    opacity: '1',
    visibility: 'visible',
  });
  // not chosen: the page scrolls, the box does not
  let moved = await wheelOver(page, box);
  expect(moved.box).toBe(0);
  expect(moved.page).toBeGreaterThan(200);
  // clicked: the box scrolls, the page does not; the line is gone
  await centre(box);
  const b = (await box.boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + 100);
  await expect(box).toBeFocused();
  expect((await hint()).visibility).toBe('hidden');
  moved = await wheelOver(page, box);
  expect(moved.page).toBe(0);
  expect(moved.box).toBeGreaterThan(100);
  // a click elsewhere gives the wheel back to the page
  await page.locator('#analysis-genomics').click();
  await expect(box).not.toBeFocused();
  await centre(box);
  moved = await wheelOver(page, box);
  expect(moved.box).toBe(0);
  expect(moved.page).toBeGreaterThan(200);
});

test('a table box that fits says nothing; a short one in an empty group neither', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await ready(page);
  // the KM table fits its box: no scroll range, no line
  const k = tile(page, 'analysis-km');
  await expect(k.locator('.cl-chart[data-rendered]')).toBeAttached({ timeout: 30_000 });
  await k.getByTestId('as-table').click();
  const box = k.locator('.cl-tile__table');
  await expect(box).toBeVisible();
  expect(await box.evaluate((e) => e.scrollHeight <= e.clientHeight)).toBe(true);
  expect(await box.evaluate((e) => getComputedStyle(e, '::after').opacity)).toBe('0');
  // nobody in the group: every table box on the page that fits says nothing, and the sections'
  // headings are all there
  await setGroup(page, {
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.AGE', op: 'lt', value: 0 },
  });
  await expect(tile(page, 'analysis-km').getByTestId('tile-empty')).toBeVisible();
  await expect(page.locator('h2[id^=analysis-]')).toHaveCount(SECTIONS.length);
  const boxes = await page.locator('.cl-tile__table').evaluateAll((els) =>
    els.map((e) => ({
      fits: e.scrollHeight <= e.clientHeight,
      opacity: getComputedStyle(e, '::after').opacity,
    })),
  );
  expect(boxes.length).toBeGreaterThan(0);
  for (const b of boxes) if (b.fits) expect(b.opacity).toBe('0');
  // a link still lands
  await page.getByTestId('analysis-toc').getByRole('link', { name: 'Tumour genomics' }).click();
  await underStrip(page, 'genomics');
});

test('keyboard: Tab to a table box, the arrow keys scroll it; Tab away, the wheel is the page’s', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await ready(page);
  const o = tile(page, 'analysis-oncoprint');
  await expect(page.getByTestId('onco')).toBeAttached({ timeout: 30_000 });
  await o.getByTestId('as-table').click();
  const box = o.locator('.cl-tile__table');
  await centre(box);
  for (let i = 0; i < 8 && !(await box.evaluate((e) => e === document.activeElement)); i++)
    await page.keyboard.press('Tab');
  await expect(box).toBeFocused();
  const y = await scrollY(page);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  await expect.poll(() => scrollTop(box)).toBeGreaterThan(0);
  // (the keys scroll smoothly: let the box come to rest)
  await page.waitForTimeout(500);
  expect(await scrollY(page)).toBe(y);
  await page.keyboard.press('Shift+Tab');
  await expect(box).not.toBeFocused();
  await centre(box);
  const moved = await wheelOver(page, box);
  expect(moved.box).toBe(0);
  expect(moved.page).toBeGreaterThan(200);
});

test('the swimmer plot’s list leaves the wheel to the page until focused, without a line', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await ready(page);
  const list = tile(page, 'analysis-swimmer').getByTestId('timeline-list');
  await expect(list).toBeVisible({ timeout: 30_000 });
  await centre(list);
  expect(await list.evaluate((e) => getComputedStyle(e, '::after').content)).toBe('none');
  let moved = await wheelOver(page, list);
  expect(moved.box).toBe(0);
  expect(moved.page).toBeGreaterThan(200);
  expect(page.url()).not.toContain('subj=');
  // focused (as by Tab): the list scrolls
  await list.focus();
  await centre(list);
  moved = await wheelOver(page, list);
  expect(moved.page).toBe(0);
  expect(moved.box).toBeGreaterThan(100);
});

test('a dashboard cell’s table still scrolls under the wheel at once', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    localStorage.setItem(
      'cl-dashboard',
      JSON.stringify({
        version: 3,
        tiles: [{ id: 'o', dataset: 'trial', view: 'oncoprint', params: {} }],
        layout: [],
      }),
    );
    sessionStorage.setItem('seeded', '1');
  });
  await page.goto('/en/dashboard/');
  await waitForData(page);
  const cell = page.getByTestId('view-dash-o');
  await expect(cell.getByTestId('onco')).toBeAttached({ timeout: 30_000 });
  await cell.getByTestId('as-table').click();
  const box = cell.locator('.cl-tile__table');
  await expect(box).toBeVisible();
  await centre(box);
  const moved = await wheelOver(page, box);
  expect(moved.page).toBe(0);
  expect(moved.box).toBeGreaterThan(100);
});
