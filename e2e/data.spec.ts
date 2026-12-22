import {
  expect,
  GOLDEN,
  int,
  LOCALES,
  RAS_WILD,
  switchLanguage,
  test,
  waitForData,
} from './fixtures';

/** The data layer: one generation per page load, fingerprints equal to spec/golden/. */
async function expectReproduced(page: import('@playwright/test').Page) {
  for (const layer of ['cdash', 'sdtm', 'adam'] as const) {
    await expect(page.getByTestId(`hash-${layer}`)).toHaveText(GOLDEN[layer], { timeout: 30_000 });
    await expect(page.getByTestId(`hash-status-${layer}`)).toHaveAttribute('data-match', 'true');
  }
  await expect(page.getByTestId('hash-mismatch')).toHaveCount(0);
}

test('the overview shows the three fingerprints, equal to the committed ones; N = 467 @hash', async ({
  page,
}) => {
  await page.goto('/en/');
  await expectReproduced(page);
  await expect(page.getByTestId('group-all')).toHaveText('467');
  await expect(page.getByTestId('group-current')).toHaveText('467');
  await expect(page.getByTestId('conformance')).toHaveText('99 checks passed');
  await expect(page.getByTestId('ro-total')).toHaveAttribute('data-value', '467');
});

for (const ctx of [
  { timezoneId: 'Asia/Tokyo', locale: 'ja-JP', path: '/ja/' },
  { timezoneId: 'America/Los_Angeles', locale: 'tr-TR', path: '/zh/' },
]) {
  test.describe(`${ctx.timezoneId} + ${ctx.locale}`, () => {
    test.use({ timezoneId: ctx.timezoneId, locale: ctx.locale });
    test('the same fingerprints @hash', async ({ page, browserName }) => {
      await page.goto(ctx.path);
      expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe(
        ctx.timezoneId,
      );
      expect(await page.evaluate(() => new Date(0).getTimezoneOffset())).not.toBe(0);
      const language = await page.evaluate(() => navigator.language);
      // WebKit may report the language alone ("ja" for ja-JP)
      if (browserName === 'webkit')
        expect([ctx.locale, ctx.locale.split('-')[0]]).toContain(language);
      else expect(language).toBe(ctx.locale);
      await expectReproduced(page);
    });
  });
}

test('one worker per page load: switching pages and languages does not generate again @smoke', async ({
  page,
}) => {
  let workers = 0;
  page.on('worker', () => workers++);
  await page.goto('/en/');
  await waitForData(page);
  const nav = page.getByRole('navigation', { name: 'Modules' });
  for (const name of ['Data', 'Explore', 'Charts', 'Analysis', 'Dashboard', 'Pipeline']) {
    await nav.getByRole('link', { name }).click();
    await expect(page.locator('h1')).toHaveText(name);
  }
  await switchLanguage(page, '日本語');
  await expect(page.locator('h1')).toHaveText('パイプライン');
  await switchLanguage(page, '中文');
  await expect(page.locator('h1')).toHaveText('数据流水线');
  await page.getByRole('navigation', { name: '模块' }).getByRole('link', { name: '概览' }).click();
  await expect(page.getByTestId('hash-adam')).toHaveText(GOLDEN.adam);
  expect(workers).toBe(1);
  await page.reload();
  await waitForData(page);
  expect(workers).toBe(2);
});

test.describe('the current group', () => {
  test('setting a condition shrinks n; it survives page and language switches and a reload @smoke', async ({
    page,
  }) => {
    await page.goto('/en/');
    await waitForData(page);
    const ok = await page.evaluate(
      (g) =>
        (
          window as unknown as { cancerlens: { group: { set(g: unknown): boolean } } }
        ).cancerlens.group.set(g),
      RAS_WILD,
    );
    expect(ok).toBe(true);
    await expect(page.getByTestId('group-current')).not.toHaveText('467');
    const n = int(await page.getByTestId('group-current').textContent());
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(467);
    await expect(page.getByTestId('group-all')).toHaveText('467');
    await page
      .getByRole('navigation', { name: 'Modules' })
      .getByRole('link', { name: 'Charts' })
      .click();
    // the Charts page is not prefetched: its code loads on the click (the language links follow
    // the page once it is there)
    await page.waitForURL('**/en/charts/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Charts');
    await expect(page.getByTestId('group-current')).toHaveText(String(n));
    await switchLanguage(page, '日本語');
    await page.waitForURL('**/ja/charts/');
    await expect(page.getByTestId('group-current')).toHaveText(String(n));
    // the Charts page counts the current group: its first chart summarises n patients
    await expect(page.getByTestId('view-charts-arm-bor').getByTestId('tile-summary')).toHaveText(
      new RegExp(`(^|[^\\d,])${n} 例`),
    );
    await page.reload();
    await expect(page.getByTestId('group-current')).toHaveText(String(n), { timeout: 30_000 });
    const stored = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('cl-group') ?? 'null'),
    );
    expect(stored).toEqual({ state: { group: RAS_WILD }, version: 1 });
  });

  const bad: [string, string][] = [
    ['not JSON', '{oops'],
    ['wrong version', JSON.stringify({ state: { group: RAS_WILD }, version: 99 })],
    [
      'unknown key in the group',
      JSON.stringify({ state: { group: { ...RAS_WILD, x: 1 } }, version: 1 }),
    ],
    [
      'unknown key in the envelope',
      JSON.stringify({ state: { group: RAS_WILD }, version: 1, y: 2 }),
    ],
    [
      'unknown field',
      JSON.stringify({
        state: { group: { ...RAS_WILD, where: { field: 'ADSL.NOPE', op: 'in', value: ['X'] } } },
        version: 1,
      }),
    ],
  ];
  for (const [name, raw] of bad) {
    test(`a stored group with ${name} is discarded: default group, key removed @smoke`, async ({
      page,
    }) => {
      await page.goto('/en/');
      await waitForData(page);
      await page.evaluate((r) => localStorage.setItem('cl-group', r), raw);
      await page.reload();
      await waitForData(page);
      await expect(page.getByTestId('group-current')).toHaveText('467');
      expect(await page.evaluate(() => localStorage.getItem('cl-group'))).toBeNull();
    });
  }
});

test('the home page loads nothing from another origin', async ({ page, baseURL }) => {
  for (const locale of LOCALES) {
    const urls: string[] = [];
    page.on('request', (r) => urls.push(r.url()));
    await page.goto(`/${locale}/`);
    await waitForData(page);
    await page.waitForLoadState('networkidle');
    expect(urls.length).toBeGreaterThan(3);
    expect(urls.filter((u) => new URL(u).origin !== new URL(baseURL!).origin)).toEqual([]);
    page.removeAllListeners('request');
  }
});

test.describe('without Web Workers', () => {
  test.use({ allowConsoleErrors: true });
  test('after a failure no skeleton and no loading announcement remain', async ({ page }) => {
    await page.addInitScript(() => {
      delete (window as unknown as { Worker?: unknown }).Worker;
    });
    await page.goto('/en/');
    await expect(page.getByTestId('data-error')).toBeVisible();
    await expect(page.locator('.cl-skeleton')).toHaveCount(0);
    await expect(page.locator('.cl-sr-only', { hasText: 'Loading data' })).toHaveCount(0);
    await expect(page.getByTestId('ro-n-0')).toHaveText('–');
    await expect(page.getByTestId('ro-hr')).toHaveText('–');
  });
  test('a clear error panel, and the shell still works @smoke', async ({ page }) => {
    await page.addInitScript(() => {
      delete (window as unknown as { Worker?: unknown }).Worker;
    });
    await page.goto('/en/');
    await expect(page.getByTestId('data-error')).toBeVisible();
    await expect(page.getByTestId('data-error')).toContainText('The data could not be generated');
    await expect(page.getByRole('button', { name: 'Reload the page' })).toBeVisible();
    await expect(page.getByTestId('group-current')).toHaveText('–');
    await page
      .getByRole('navigation', { name: 'Modules' })
      .getByRole('link', { name: 'Data' })
      .click();
    await expect(page.locator('h1')).toHaveText('Data');
    await expect(page.getByTestId('data-error')).toBeVisible();
  });
});

/** The worker's script fails to load (aborted) or loads but never answers (an empty 200): both
 * end in the error panel, the first at once (worker error event), the second through the start
 * watchdog (START_TIMEOUT_MS = 20 s). */
test.describe('when the worker script does not arrive', () => {
  test.use({ allowConsoleErrors: true });
  test('aborted request: the error panel appears at once @smoke', async ({ page }) => {
    await page.route('**/turbopack-worker-*.js', (r) => r.abort());
    await page.goto('/en/');
    await expect(page.getByTestId('data-error')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('group-current')).toHaveText('–');
  });
  test('empty 200: the watchdog shows the error panel', async ({ page }) => {
    test.setTimeout(60_000);
    await page.route('**/turbopack-worker-*.js', (r) =>
      r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }),
    );
    await page.goto('/en/');
    await expect(page.getByTestId('data-error')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('data-error')).toContainText('did not start within 20 s');
  });
});
