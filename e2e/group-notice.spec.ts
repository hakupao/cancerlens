import type { Page } from '@playwright/test';
import { expect, test, waitForData } from './fixtures';

/**
 * The current group under the title of the Charts, Analysis and Dashboard pages (D58 ①), and the
 * line under the Analysis page's readouts (D56 ②): shown for a group the reader chose only, at
 * every width (the top bar's count is in the menu below 1280 px), in three languages, with
 * "Restore the default group" (10 s to undo) and a link to the Explore page.
 */
const RAS_WILD_LEFT = {
  v: 1,
  population: 'ITT',
  where: {
    and: [
      { field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] },
      { field: 'ADSL.PRIMSIDE', op: 'in', value: ['LEFT'] },
    ],
  },
};
const SAF_WILD = {
  v: 1,
  population: 'SAF',
  where: { and: [{ field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] }] },
};
const stored = (page: Page, g: unknown) =>
  page.addInitScript(
    (x) => localStorage.setItem('cl-group', JSON.stringify({ state: { group: x }, version: 1 })),
    g,
  );
const noSideScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const WANT = {
  en: {
    what: 'RAS status: Wild-type and Primary tumour side: Left-sided',
    count: ' (222 of 467 patients)',
    reset: 'Restore the default group',
    edit: 'Edit on Explore',
    line: 'A group you chose: results are exploratory only.',
  },
  ja: {
    what: 'RAS 遺伝子：野生型 かつ 原発巣の左右：左側',
    count: '（467 人中 222 人）',
    reset: '既定のグループに戻す',
    edit: '探索ページで編集',
    line: '選んだグループの結果です。探索目的の参考値です。',
  },
  zh: {
    what: 'RAS 状态：野生型 且 原发肿瘤左右侧：左半',
    count: '（222 / 467 名患者）',
    reset: '恢复默认组',
    edit: '到探索页修改',
    line: '自选的组，结果仅供探索。',
  },
} as const;

for (const width of [1440, 375])
  for (const locale of ['en', 'ja', 'zh'] as const)
    test(`a chosen group is named on Charts, Analysis and Dashboard, ${locale}, ${width} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await stored(page, RAS_WILD_LEFT);
      const w = WANT[locale];
      for (const path of ['charts', 'analysis', 'dashboard']) {
        await page.goto(`/${locale}/${path}/`);
        const n = page.getByTestId('group-notice');
        await expect(n).toBeVisible({ timeout: 30_000 });
        await expect(n.getByTestId('group-notice-what')).toHaveText(w.what);
        await expect(n.getByTestId('group-notice-count')).toHaveText(w.count);
        await expect(n.getByTestId('group-notice-reset')).toHaveText(w.reset);
        await expect(n.getByTestId('group-notice-edit')).toHaveText(w.edit);
        // no variable names (D58 ⑧)
        await expect(n).not.toContainText('RASSTAT');
        expect(await noSideScroll(page), `${path} ${width}`).toBe(0);
        if (path === 'analysis') {
          // under the PFS / OS and ORR readouts
          const line = page.getByTestId('tile-exploratory');
          await expect(line).toHaveCount(2);
          await expect(line.first()).toHaveText(w.line);
        }
      }
    });

test('the default group: no notice, no readout line; the overview has none', async ({ page }) => {
  for (const path of ['charts', 'analysis', 'dashboard', '']) {
    await page.goto(`/en/${path}${path ? '/' : ''}`);
    await waitForData(page);
    await expect(page.getByTestId('group-notice')).toHaveCount(0);
    await expect(page.getByTestId('tile-exploratory')).toHaveCount(0);
  }
  // nor on the overview with a chosen group (D58 ①)
  await stored(page, RAS_WILD_LEFT);
  await page.goto('/en/');
  await waitForData(page);
  await expect(page.getByTestId('group-current')).toHaveText('222');
  await expect(page.getByTestId('group-notice')).toHaveCount(0);
});

test('a group in another population: named, counted out of that population', async ({ page }) => {
  await stored(page, SAF_WILD);
  await page.goto('/en/charts/');
  const n = page.getByTestId('group-notice');
  await expect(n.getByTestId('group-notice-what')).toHaveText(
    'Safety population; RAS status: Wild-type',
  );
  await expect(n.getByTestId('group-notice-count')).toHaveText(' (282 of 460 patients)');
});

test('restore: the notice goes, Undo for 10 s brings it back; the Explore link', async ({
  page,
}) => {
  await stored(page, RAS_WILD_LEFT);
  await page.goto('/en/analysis/');
  const n = page.getByTestId('group-notice');
  await expect(n).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('group-notice-reset').click();
  await expect(n).toHaveCount(0);
  await expect(page.getByTestId('tile-exploratory')).toHaveCount(0);
  await expect(page.getByTestId('group-current')).toHaveText('467');
  const status = page.getByTestId('group-notice-status');
  await expect(status).toHaveText('The default group is back.Undo');
  // the button that was clicked is gone: the focus is on Undo
  await expect(page.getByTestId('group-notice-undo')).toBeFocused();
  await page.getByTestId('group-notice-undo').click();
  await expect(n).toBeVisible();
  await expect(n).toBeFocused();
  await expect(page.getByTestId('group-current')).toHaveText('222');
  await expect(status).toHaveText('');
  await expect(page.getByTestId('tile-exploratory')).toHaveCount(2);
  // the offer ends after 10 s
  await page.clock.install();
  await page.getByTestId('group-notice-reset').click();
  await expect(page.getByTestId('group-notice-undo')).toBeVisible();
  await page.clock.runFor(10_100);
  await expect(page.getByTestId('group-notice-undo')).toHaveCount(0);
  await expect(n).toHaveCount(0);
  // Undo had the focus when it went: the focus is on the page's heading, not lost on <body>
  await expect(page.locator('#main h1')).toBeFocused();
  // the link to the Explore page
  await stored(page, RAS_WILD_LEFT);
  await page.goto('/en/dashboard/');
  await page.getByTestId('group-notice-edit').click();
  await expect(page).toHaveURL(/\/en\/explore\/$/);
});

test.describe('a stored group: the notice has its room from the first paint (D59 ①)', () => {
  // the Charts page's skeleton is in the static HTML: without the room, the notice pushed it
  // down after the store had read the group (0.15 at 1280 px, 0.56 at 375 px)
  for (const width of [1280, 375])
    test(`Charts at ${width} px: no large layout shift`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await stored(page, RAS_WILD_LEFT);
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
      await page.goto('/en/charts/');
      await expect(page.getByTestId('group-notice-count')).toHaveText(WANT.en.count, {
        timeout: 30_000,
      });
      await waitForData(page);
      await page.waitForTimeout(1000);
      const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
      expect(cls, `${width} px`).toBeLessThan(0.1);
      // the notice took the room's place; <html> stays marked while the group is chosen
      await expect(page.getByTestId('group-notice-room')).toHaveCount(0);
      await expect(page.locator('html')).toHaveAttribute('data-group', 'custom');
    });

  test('the mark follows the store: a stored value it rejects, the default, a restore', async ({
    page,
  }) => {
    const html = page.locator('html');
    const room = page.getByTestId('group-notice-room');
    // looks chosen to the head script, but the store rejects it (an unknown field): no room
    await page.addInitScript(() =>
      localStorage.setItem(
        'cl-group',
        JSON.stringify({
          state: {
            group: { v: 1, population: 'ITT', where: { field: 'NO.SUCH', op: 'in', value: [1] } },
          },
          version: 1,
        }),
      ),
    );
    await page.goto('/en/charts/');
    await waitForData(page);
    await expect(html).not.toHaveAttribute('data-group', /./);
    await expect(room).toBeHidden();
    await expect(page.getByTestId('group-notice')).toHaveCount(0);
    // the default group written out: never marked
    await page.addInitScript(() =>
      localStorage.setItem(
        'cl-group',
        JSON.stringify({
          state: { group: { v: 1, population: 'ITT', where: { and: [] } } },
          version: 1,
        }),
      ),
    );
    await page.goto('/en/dashboard/');
    await waitForData(page);
    await expect(html).not.toHaveAttribute('data-group', /./);
    await expect(room).toBeHidden();
    // a chosen group, then a restore: the mark goes with it, the room stays hidden
    await stored(page, RAS_WILD_LEFT);
    await page.goto('/en/analysis/');
    await expect(page.getByTestId('group-notice')).toBeVisible({ timeout: 30_000 });
    await expect(html).toHaveAttribute('data-group', 'custom');
    await page.getByTestId('group-notice-reset').click();
    await expect(html).not.toHaveAttribute('data-group', /./);
    await expect(room).toBeHidden();
  });

  test('a language switch keeps the mark (it re-renders <html>, T-7)', async ({ page }) => {
    const html = page.locator('html');
    await stored(page, RAS_WILD_LEFT);
    await page.goto('/en/charts/');
    await expect(page.getByTestId('group-notice')).toBeVisible({ timeout: 30_000 });
    await expect(html).toHaveAttribute('data-group', 'custom');
    await page.getByRole('link', { name: '日本語' }).click();
    await expect(page.locator('h1')).toHaveText('チャート');
    await expect(html).toHaveAttribute('lang', 'ja');
    await expect(html).toHaveAttribute('data-group', 'custom');
    await page.getByRole('link', { name: '中文' }).click();
    await expect(page.locator('h1')).toHaveText('图表');
    await expect(html).toHaveAttribute('data-group', 'custom');
    // the default group: no mark after a switch either
    await page.getByTestId('group-notice-reset').click();
    await expect(html).not.toHaveAttribute('data-group', /./);
    await page.getByRole('link', { name: 'EN', exact: true }).click();
    await expect(page.locator('h1')).toHaveText('Charts');
    await expect(html).not.toHaveAttribute('data-group', /./);
  });
});
