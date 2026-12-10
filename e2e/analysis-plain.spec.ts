import type { Page } from '@playwright/test';
import { expect, test, waitForData } from './fixtures';
import { ALLOWED, FORBIDDEN, GROUP_ALLOWED, GROUP_WORD } from './plain-words';

/**
 * The analysis page in plain language and its term explanations (Step 17c part B): the switch
 * (address `plain=1`, one history entry, remembered in the browser, an address that says it
 * wins), the numbers unchanged, a how-to line on every tile, none of the listed technical words in
 * any language; a term opens on keyboard focus, hover and tap, Esc closes it with the focus on the
 * term, one at a time, below 600 px inline.
 */
test.describe.configure({ mode: 'parallel' });

const TILES = 19;
const numbers = (page: Page) =>
  page
    .locator(
      '[data-view=analysis-orr] td[data-value], [data-view=analysis-aetable] td[data-value], [data-view=analysis-tte] [data-value]',
    )
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-value')));
const mainText = (page: Page) =>
  page.evaluate(() => {
    const m = document.querySelector('main')!;
    return `${m.innerText}\n${[...m.querySelectorAll('svg text')].map((t) => t.textContent).join('\n')}`;
  });
const technical = (text: string, l: 'en' | 'ja' | 'zh') => {
  let s = text;
  for (const a of ALLOWED[l]) s = s.split(a).join(' ');
  return FORBIDDEN[l].filter((re) => re.test(s)).map((re) => `${re.source}: ${s.match(re)![0]}`);
};
const rendered = (page: Page) =>
  expect(page.locator('[data-view=analysis-aebutterfly] .cl-chart')).toHaveAttribute(
    'data-rendered',
    /\d/,
    { timeout: 30_000 },
  );

test('the switch: same numbers, a how-to line on every tile, plain=1 in the address, one history entry', async ({
  page,
}) => {
  await page.goto('/en/analysis/?cbor=1');
  await waitForData(page);
  await rendered(page);
  const before = await numbers(page);
  expect(before.length).toBeGreaterThan(20);
  await expect(page.getByTestId('tile-howto')).toHaveCount(0);
  const h = await page.evaluate(() => history.length);
  await page.getByTestId('plain-switch').check();
  await expect(page).toHaveURL(/\?cbor=1&plain=1$/);
  expect(await page.evaluate(() => history.length)).toBe(h + 1);
  await expect(page.getByTestId('tile-howto')).toHaveCount(TILES);
  await rendered(page);
  expect(await numbers(page)).toEqual(before);
  await expect(page.getByTestId('analysis-live')).toHaveText(/plain language/);
  await page.goBack();
  await expect(page.getByTestId('tile-howto')).toHaveCount(0);
  await expect(page.getByTestId('plain-switch')).not.toBeChecked();
});

for (const l of ['en', 'ja', 'zh'] as const)
  test(`${l}: none of the listed technical words in plain language (four views of the page)`, async ({
    page,
  }) => {
    for (const q of ['', '&ep=OS&t1=1&cbor=1&aeg3=1&aerel=1', '&ep=DOR&km=ADSL.SEX&aeall=1']) {
      await page.goto(`/${l}/analysis/?plain=1${q}`);
      await waitForData(page);
      await rendered(page);
      await page.getByTestId('ae-expand-all').click();
      expect(technical(await mainText(page), l), `${l} ${q}`).toEqual([]);
    }
    // and the same page in the technical words has them (the list is not empty by mistake)
    await page.goto(`/${l}/analysis/`);
    await waitForData(page);
    await rendered(page);
    expect(technical(await mainText(page), l).length).toBeGreaterThan(5);
  });

test('remembered in the browser; an address that says it wins', async ({ page }) => {
  await page.goto('/en/analysis/');
  await waitForData(page);
  // nothing remembered yet: off, and the address left alone
  await expect(page.getByTestId('plain-switch')).not.toBeChecked();
  await expect(page).toHaveURL(/\/en\/analysis\/$/);
  await page.getByTestId('plain-switch').check();
  await expect(page).toHaveURL(/plain=1/);
  // a new visit without the key: the remembered choice, written into the address (replaced)
  await page.goto('/en/analysis/?t1=1');
  await waitForData(page);
  const h = await page.evaluate(() => history.length);
  await expect(page.getByTestId('plain-switch')).toBeChecked();
  await expect(page).toHaveURL(/\?t1=1&plain=1$/);
  expect(await page.evaluate(() => history.length)).toBe(h);
  // plain=0 says off
  await page.goto('/en/analysis/?plain=0');
  await waitForData(page);
  await expect(page.getByTestId('plain-switch')).not.toBeChecked();
  await expect(page.getByTestId('tile-howto')).toHaveCount(0);
  // switching off is remembered too
  await page.goto('/en/analysis/');
  await waitForData(page);
  await expect(page.getByTestId('plain-switch')).toBeChecked();
  await page.getByTestId('plain-switch').uncheck();
  await page.goto('/en/analysis/');
  await waitForData(page);
  await expect(page.getByTestId('plain-switch')).not.toBeChecked();
});

test('terms: keyboard, hover, Esc, one at a time; explained in plain language too', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/en/analysis/');
  await waitForData(page);
  const terms = page.getByTestId('term');
  expect(await terms.count()).toBeGreaterThan(15);
  // the explanation the term points to is the dictionary's
  const hr = page.locator('[data-view=analysis-tte] [data-testid=term][data-term=hr]');
  const desc = await hr.getAttribute('aria-describedby');
  await expect(page.locator(`[id="${desc}"]`)).toHaveText(/1 means the same/);
  // keyboard: focus opens, Esc closes, the focus stays on the term
  await hr.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(hr).toBeFocused();
  await expect(hr).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('term-pop')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('term-pop')).toHaveCount(0);
  await expect(hr).toBeFocused();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  // hover: one at a time
  const km = page.locator('[data-view=analysis-km] [data-testid=term]').first();
  await km.hover();
  await expect(km).toHaveAttribute('aria-expanded', 'true');
  await hr.hover();
  await expect(hr).toHaveAttribute('aria-expanded', 'true');
  await expect(km).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('term-pop')).toHaveCount(1);
  await page.mouse.move(0, 0);
  await expect(page.getByTestId('term-pop')).toHaveCount(0);
  // Esc also closes one opened by the pointer (the focus elsewhere)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await hr.hover();
  await expect(page.getByTestId('term-pop')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('term-pop')).toHaveCount(0);
  await page.mouse.move(0, 0);
  // a click keeps it open, a second click closes it
  await hr.click();
  await page.mouse.move(0, 0);
  await expect(page.getByTestId('term-pop')).toHaveCount(1);
  await hr.click();
  await expect(page.getByTestId('term-pop')).toHaveCount(0);
  // plain language: terms still explained (the plain words)
  await page.getByTestId('plain-switch').check();
  await expect(page.getByTestId('tile-howto')).toHaveCount(TILES);
  const plainHr = page.locator('[data-view=analysis-tte] [data-testid=term][data-term=hr]');
  await expect(plainHr).toHaveText('event ratio');
  await expect(plainHr).toBeVisible();
});

test('below 600 px a tap opens the explanation inline, in the page flow; Esc closes it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/ja/analysis/');
  await waitForData(page);
  const t = page.locator('[data-view=analysis-km] [data-testid=term]').first();
  await t.scrollIntoViewIfNeeded();
  const below = page.locator('[data-view=analysis-km] .cl-panel__cap');
  const y0 = (await below.boundingBox())!.y;
  await t.click();
  const inline = page.getByTestId('term-inline');
  await expect(inline).toBeVisible();
  await expect(page.getByTestId('term-pop')).toHaveCount(0);
  expect(await inline.evaluate((e) => getComputedStyle(e).position)).toBe('static');
  // the text below moves down: it is in the flow, not over it
  expect((await below.boundingBox())!.y).toBeGreaterThan(y0 + 10);
  await page.keyboard.press('Escape');
  await expect(inline).toHaveCount(0);
});

for (const l of ['en', 'ja', 'zh'] as const)
  test(`${l}: plain language never calls a treatment arm a group (the rendered page, four views)`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    for (const q of ['', '&aerel=1&aeg3=1&t1=1&cbor=1', '&ep=OS', '&sub=ADSL.SEX:M']) {
      await page.goto(`/${l}/analysis/?plain=1${q}`);
      await waitForData(page);
      await rendered(page);
      await page.getByTestId('ae-expand-all').click();
      let text = await mainText(page);
      for (const re of GROUP_ALLOWED[l]) text = text.replace(re, ' ');
      // every group / グループ / 组 left is a misuse: show it with its context
      const hits = [...text.matchAll(new RegExp(GROUP_WORD[l].source, 'gi'))].map((m) =>
        text.slice(Math.max(0, m.index! - 30), m.index! + 30).replace(/\s+/g, ' '),
      );
      expect(hits, `${l} ${q}`).toEqual([]);
    }
  });
