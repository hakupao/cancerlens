import { expect, switchLanguage, test } from './fixtures';

/** Only `/` picks a language: the saved choice, then the browser languages, then English. */
const cases = [
  { name: 'ja-JP browser', locale: 'ja-JP', saved: null, want: '/ja/' },
  { name: 'zh-CN browser', locale: 'zh-CN', saved: null, want: '/zh/' },
  { name: 'fr-FR browser', locale: 'fr-FR', saved: null, want: '/en/' },
  { name: 'saved zh wins over a ja-JP browser', locale: 'ja-JP', saved: 'zh', want: '/zh/' },
  { name: 'saved en wins over a zh-CN browser', locale: 'zh-CN', saved: 'en', want: '/en/' },
];
for (const c of cases) {
  test.describe(c.name, () => {
    test.use({ locale: c.locale });
    test(`/ -> ${c.want} @smoke`, async ({ page }) => {
      if (c.saved) await page.addInitScript((l) => localStorage.setItem('cl-lang', l), c.saved);
      await page.goto('/');
      await page.waitForURL(`**${c.want}`);
      expect(new URL(page.url()).pathname).toBe(c.want);
    });
  });
}

test.describe('a page with a language in its URL never redirects', () => {
  test.use({ locale: 'zh-CN' });
  test('/ja/ stays /ja/ with a saved en and a zh browser', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('cl-lang', 'en'));
    await page.goto('/ja/data/');
    await page.waitForTimeout(500);
    expect(new URL(page.url()).pathname).toBe('/ja/data/');
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false, colorScheme: 'dark' });
  test('a page says it needs JavaScript and still follows the dark system setting', async ({
    page,
  }) => {
    await page.goto('/ja/');
    await expect(page.locator('.cl-noscript')).toHaveText(/JavaScript が必要です/);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
      'rgb(25, 25, 24)',
    );
  });
  test('the root page offers the three languages as plain links', async ({ page }) => {
    await page.goto('/');
    for (const href of ['/en/', '/ja/', '/zh/'])
      await expect(page.locator(`a[href="${href}"]`)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/');
  });
});

test.describe('the root page keeps the query and the hash', () => {
  test.use({ locale: 'ja-JP', colorScheme: 'light' });
  test('/?theme=dark#main -> /ja/?theme=dark#main, dark', async ({ page }) => {
    await page.goto('/?theme=dark#main');
    await page.waitForURL('**/ja/?theme=dark#main');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });
});

test.describe('an invalid saved language', () => {
  test.use({ locale: 'zh-CN' });
  test('is removed and the browser language is used', async ({ page }) => {
    await page.addInitScript(() => {
      if (location.pathname === '/') localStorage.setItem('cl-lang', 'xx');
    });
    await page.goto('/');
    await page.waitForURL('**/zh/');
    expect(await page.evaluate(() => localStorage.getItem('cl-lang'))).toBeNull();
  });
});

test('choosing a language is remembered for the root page @smoke', async ({ page }) => {
  await page.goto('/en/');
  await switchLanguage(page, '中文');
  await page.waitForURL('**/zh/');
  await page.goto('/');
  await page.waitForURL('**/zh/');
});
