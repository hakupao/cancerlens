import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { markerChecks } from '../src/i18n/markers.ts';
import { PAGE_MESSAGES, SHELL_MESSAGES } from '../src/i18n/scopes.ts';
import { expect, LOCALES, PAGES, RWD_PAGES, test, waitForData } from './fixtures';

/**
 * D49, Step 33: the layout's client gets what the shell reads and each page's client what the
 * page reads (`src/i18n/scopes.ts`). A key a page renders without having received it is a console
 * error (next-intl's default onError), and the fixture fails every test on a console error; so
 * these walks fail on any missing part: every page loaded directly and reached by client-side
 * navigation, in every language, with the inspector, a term explanation and the pipeline page's
 * panels opened. (`src/i18n/scopes.test.ts` checks the lists against the source, branches that
 * no walk reaches included.)
 */
type Dict = Record<string, unknown>;
const dict = (l: string) =>
  JSON.parse(readFileSync(new URL(`../src/i18n/${l}.json`, import.meta.url), 'utf8')) as Dict;

/** Each delivered part's marker is in the HTML; a part that no list delivers (nor any part
 * inside it) is not (`markerChecks`, `src/i18n/markers.ts`). A part without a marker is checked by
 * the walks' console errors only; `src/i18n/markers.test.ts` lists those parts. */
function checkScopes(html: string, d: Dict, delivered: readonly string[], where: string) {
  const { present, absent } = markerChecks(d, delivered);
  for (const { path, marker } of present)
    if (marker) expect(html.includes(marker), `${where} carries ${path}`).toBe(true);
  for (const { path, marker } of absent)
    if (marker) expect(html.includes(marker), `${where} does not carry ${path}`).toBe(false);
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
    // the cohort's section, by the pair of studies at the module row's start, and back
    await page.getByTestId('section-switch').click();
    await page.waitForURL(`**/${locale}/${RWD_PAGES[0].path}`);
    await waitForData(page);
    await page.waitForLoadState('networkidle');
    await page.locator('h1').click();
    await inspect(page);
    const term = page.getByTestId('term').first();
    await term.scrollIntoViewIfNeeded();
    await term.click();
    await expect(page.getByTestId('term-pop').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByTestId('section-switch').click();
    await page.waitForURL(`**/${locale}/`);
    await expect(page.locator('h1')).toBeVisible();
  });

  test(`${locale}: every page loaded directly, no missing message; each page carries only its parts @smoke`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const d = dict(locale);
    for (const p of [...PAGES, ...RWD_PAGES]) {
      await page.goto(`/${locale}/${p.path}`);
      await waitForData(page);
      await page.waitForLoadState('networkidle');
      const html = readFileSync(
        new URL(`../out/${locale}/${p.path}index.html`, import.meta.url),
        'utf8',
      );
      checkScopes(html, d, [...SHELL_MESSAGES, ...PAGE_MESSAGES[p.key]], p.key);
    }
  });
}
