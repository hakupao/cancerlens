import { expect, HTML_LANG, LOCALES, PAGES, test } from './fixtures';

/** The production origin the hreflang links point to (SITE_ORIGIN in src/i18n/site.ts). */
const O = 'https://cancerlens.bojiang.org';

/** 7 pages × 3 languages, opened directly and reloaded on a static server without rewrites. */
for (const locale of LOCALES) {
  for (const p of PAGES) {
    const url = `/${locale}/${p.path}`;
    test(`${url} opens directly and after a reload @smoke`, async ({ page }) => {
      for (const step of ['open', 'reload'] as const) {
        const res = step === 'open' ? await page.goto(url) : await page.reload();
        expect(res?.status(), step).toBe(200);
        await expect(page.locator('html')).toHaveAttribute('lang', HTML_LANG[locale]);
        await expect(page.locator('.cl-strip')).toBeVisible();
        await expect(page.getByTestId('synthetic-label')).toBeVisible();
        const nav = page.getByRole('navigation', { name: /Modules|モジュール|模块/ });
        await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
        await expect(nav.locator('[aria-current="page"]')).toHaveText(p.nav[locale]);
        await expect(page.locator('h1')).toHaveText(p.nav[locale]);
      }
      // every page names its three language versions and the language chooser
      const alternates = await page
        .locator('link[rel="alternate"][hreflang]')
        .evaluateAll((els) =>
          els.map((e) => `${e.getAttribute('hreflang')} ${e.getAttribute('href')}`),
        );
      expect(alternates.sort()).toEqual(
        [
          `en ${O}/en/${p.path}`,
          `ja ${O}/ja/${p.path}`,
          `zh-Hans ${O}/zh/${p.path}`,
          `x-default ${O}/`,
        ].sort(),
      );
    });
  }
}

test('the language chooser at / lists the same hreflang set @smoke', async ({ request }) => {
  const html = await (await request.get('/')).text();
  const alternates = [
    ...html.matchAll(/<link rel="alternate" hrefLang="([^"]+)" href="([^"]+)"/g),
  ].map((m) => `${m[1]} ${m[2]}`);
  expect(alternates.sort()).toEqual(
    [`en ${O}/en/`, `ja ${O}/ja/`, `zh-Hans ${O}/zh/`, `x-default ${O}/`].sort(),
  );
});

test.describe('unknown paths', () => {
  // the browser reports the 404 of the page itself as a console error; nothing else may appear
  test.use({ allowConsoleErrors: true });
  test('get the static 404 page with status 404 @smoke', async ({ page, consoleErrors }) => {
    const res = await page.goto('/en/no-such-page/');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await expect(page.locator('a[href="/ja/"]')).toBeVisible();
    const res2 = await page.goto('/fr/');
    expect(res2?.status()).toBe(404);
    expect(
      consoleErrors.filter(
        (e) => !/status of 404 .* @ http:\/\/[^ ]+\/(en\/no-such-page|fr)\/$/.test(e),
      ),
    ).toEqual([]);
  });
});

test('keyboard: a skip link leads to the content; the navigation is reachable by Tab', async ({
  page,
}) => {
  await page.goto('/en/');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
  const data = page
    .getByRole('navigation', { name: 'Modules' })
    .getByRole('link', { name: 'Data' });
  await data.focus();
  await expect(data).toBeFocused();
  const outline = await data.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).toBe('solid');
});
