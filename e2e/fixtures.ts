import { test as base, expect, type Locator, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** Every test fails on a console error or an uncaught exception, unless it opts out. */
export const test = base.extend<{ consoleErrors: string[]; allowConsoleErrors: boolean }>({
  allowConsoleErrors: [false, { option: true }],
  consoleErrors: [
    async ({ page, allowConsoleErrors }, use) => {
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`${m.text()} @ ${m.location().url}`);
      });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      await use(errors);
      if (!allowConsoleErrors) expect(errors, 'console errors').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** For a route handler: what the server answers and its text, or null when the test is over (its
 * pages are closing). A handler that throws then fails the worker's next test; any other error is
 * thrown, so the test at work says what went wrong. */
export const fetched = (route: Route) =>
  route
    .fetch()
    .then(async (res) => ({ res, body: await res.text() }))
    .catch((e: unknown) => {
      if (route.request().frame().page().context().isClosed()) return null;
      throw e;
    });

/** Focuses it while the page's clock reads 100 ms, as on a page that is ready that early. */
export const focusEarly = (target: Locator) =>
  target.evaluate((el: HTMLElement) => {
    const now = performance.now.bind(performance);
    performance.now = () => 100;
    el.focus();
    performance.now = now;
  });

const golden = (layer: string) =>
  (
    JSON.parse(readFileSync(new URL(`../spec/golden/${layer}.json`, import.meta.url), 'utf8')) as {
      sha256: string;
    }
  ).sha256;
export const GOLDEN = { cdash: golden('cdash'), sdtm: golden('sdtm'), adam: golden('adam') };

export const LOCALES = ['en', 'ja', 'zh'] as const;
export const HTML_LANG = { en: 'en', ja: 'ja', zh: 'zh-Hans' } as const;
export const PAGES = [
  { key: 'home', path: '', nav: { en: 'Overview', ja: '概要', zh: '概览' } },
  { key: 'data', path: 'data/', nav: { en: 'Data', ja: 'データ', zh: '数据' } },
  { key: 'explore', path: 'explore/', nav: { en: 'Explore', ja: '探索', zh: '探索' } },
  { key: 'charts', path: 'charts/', nav: { en: 'Charts', ja: 'チャート', zh: '图表' } },
  { key: 'analysis', path: 'analysis/', nav: { en: 'Analysis', ja: '解析', zh: '分析' } },
  {
    key: 'dashboard',
    path: 'dashboard/',
    nav: { en: 'Dashboard', ja: 'ダッシュボード', zh: '看板' },
  },
  {
    key: 'pipeline',
    path: 'pipeline/',
    nav: { en: 'Pipeline', ja: 'パイプライン', zh: '数据流水线' },
  },
] as const;

/** The real-world cohort's pages (a section of its own, D78), apart from the trial's modules. */
export const RWD_PAGES = [
  {
    key: 'rwd',
    path: 'rwd/',
    nav: { en: 'Overview', ja: '概要', zh: '概览' },
    h1: { en: 'Real-world cohort', ja: 'リアルワールドコホート', zh: '真实世界队列' },
  },
  {
    key: 'rwdExplore',
    path: 'rwd/explore/',
    nav: { en: 'Search and distributions', ja: '検索と分布', zh: '检索与分布' },
    h1: { en: 'Search and distributions', ja: '検索と分布', zh: '检索与分布' },
  },
  {
    key: 'rwdEndpoints',
    path: 'rwd/endpoints/',
    nav: { en: 'Real-world endpoints', ja: 'エンドポイント', zh: '真实世界终点' },
    h1: { en: 'Real-world endpoints', ja: 'リアルワールドエンドポイント', zh: '真实世界终点' },
  },
] as const;
/** The cohort's committed fingerprints (spec/golden/rwd-*.json). */
export const RWD_GOLDEN = {
  src: golden('rwd-src'),
  cdm: golden('rwd-cdm'),
  anl: golden('rwd-anl'),
};

/** Wait until the cohort's data is there (the footer's fingerprints checked). */
export async function waitForRwd(page: Page) {
  await expect(page.locator('footer [data-testid=foot-fingerprints]')).toHaveAttribute(
    'data-state',
    'reproduced',
    { timeout: 60_000 },
  );
}

/** Wait until the data layer has filled the group badge. */
export async function waitForData(page: Page) {
  await expect(page.getByTestId('group-current')).toHaveText(/\d/, { timeout: 30_000 });
}

/** The strip's language or theme control (Step 57): a button over a native popover. Opens the
 * popover and returns it. */
export async function openPick(page: Page, kind: 'lang' | 'theme') {
  await page.getByTestId(`${kind}-trigger`).click();
  const panel = page.locator(`#cl-pick-${kind}`);
  await expect(panel).toBeVisible();
  return panel;
}

/** Switch language with the strip's control: open it, follow the language's link. */
export async function switchLanguage(page: Page, name: 'EN' | '日本語' | '中文') {
  const panel = await openPick(page, 'lang');
  await panel.getByRole('link', { name, exact: true }).click();
}

/** A data table column header, and the filter popover it opens. */
export const head = (page: Page, col: string) =>
  page.locator(`[role=columnheader][data-col="${col}"]`);
export const pop = (page: Page) => page.getByTestId('filter-popover');
/** A chart tile by id, and its chart. */
export const tile = (page: Page, id: string) => page.getByTestId(`view-${id}`);
export const chartOf = (page: Page, id: string) => tile(page, id).locator('.cl-chart');

/** Text of a badge number as an integer ("1,234" -> 1234). */
export const int = (s: string | null) => Number((s ?? '').replace(/[^\d]/g, ''));

export const RAS_WILD = {
  v: 1,
  population: 'ITT',
  where: { field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] },
};

/** The current group's tags on the Data page as shown (the variable and the values; the full
 * text with the variable names is the tag's title and screen-reader text, D58 ⑧). */
export const tagTexts = (page: Page) =>
  page
    .getByTestId('group-tag')
    .evaluateAll((els) =>
      els.map((e) =>
        [...e.querySelectorAll('.cl-gbar__head, .cl-gbar__tail')]
          .map((x) => x.textContent)
          .join(''),
      ),
    );
