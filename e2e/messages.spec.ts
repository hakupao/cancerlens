import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { PAGE_ONLY } from '../src/i18n/scopes.ts';
import { expect, LOCALES, PAGES, test, waitForData } from './fixtures';

/**
 * D49: each page's client gets the shared dictionary namespaces and only its own. A key a page
 * renders without having received it is a console error (next-intl's default onError), and the
 * fixture fails every test on a console error; so these walks fail on any missing namespace:
 * every page loaded directly and reached by client-side navigation, in every language, with the
 * inspector, a term explanation and the pipeline page's panels opened.
 */
type Dict = Record<string, unknown>;
const dict = (l: string) =>
  JSON.parse(readFileSync(new URL(`../src/i18n/${l}.json`, import.meta.url), 'utf8')) as Dict;

/** A plain sentence of a namespace, found verbatim in an HTML file that carries it. */
function marker(ns: Dict): string {
  const all: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === 'string') all.push(v);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(ns);
  return all.find((s) => s.length > 25 && /^[^{}"'<>&\\]+$/.test(s))!;
}

const NAV = { en: 'Modules', ja: 'モジュール', zh: '模块' } as const;

async function inspect(page: Page) {
  await page.keyboard.press('i');
  await expect(page.getByTestId('inspector-toggle').first()).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await page.keyboard.press('Escape');
}

for (const locale of LOCALES) {
  test(`${locale}: every page by client-side navigation, with the inspector open, no missing message`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto(`/${locale}/`);
    await waitForData(page);
    await inspect(page);
    for (const p of [...PAGES.slice(1), PAGES[0]]) {
      await page
        .getByRole('navigation', { name: NAV[locale] })
        .getByRole('link', { name: p.nav[locale], exact: true })
        .click();
      await page.waitForURL(`**/${locale}/${p.path}`);
      await expect(page.locator('h1')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.locator('h1').click();
      await inspect(page);
      // a term explanation, wherever the page has one (its text is drawn only when it opens)
      const term = page.getByTestId('term').first();
      if ((await page.getByTestId('term').count()) > 0) {
        await term.scrollIntoViewIfNeeded();
        await term.click();
        await expect(page.getByTestId('term-pop').first()).toBeVisible();
        await page.keyboard.press('Escape');
      }
      if (p.key === 'pipeline') {
        await page.getByTestId('flow-adam').click();
        await page.getByTestId('refs-toggle').click();
        await page.getByTestId('demo-inject').click();
        await expect(page.getByTestId('demo-result')).toBeVisible({ timeout: 60_000 });
        await page.getByTestId('seed-input').fill('1001');
        await page.getByTestId('seed-run').click();
        await expect(page.getByTestId('seed-result')).toBeVisible({ timeout: 60_000 });
      }
    }
  });

  test(`${locale}: every page loaded directly, no missing message; page-only namespaces only on their page`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const d = dict(locale);
    for (const p of PAGES) {
      await page.goto(`/${locale}/${p.path}`);
      await waitForData(page);
      await page.waitForLoadState('networkidle');
      const html = readFileSync(
        new URL(`../out/${locale}/${p.path}index.html`, import.meta.url),
        'utf8',
      );
      for (const [owner, namespaces] of Object.entries(PAGE_ONLY))
        for (const ns of namespaces)
          expect(html.includes(marker(d[ns] as Dict)), `${p.key} carries ${ns}`).toBe(
            owner === p.key,
          );
    }
  });
}
