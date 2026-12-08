import { expect, LOCALES, test, waitForData } from './fixtures';

test('the inspector opens with its button or I, closes with Escape or I, focus returns', async ({
  page,
}) => {
  await page.goto('/en/data/');
  await waitForData(page);
  const toggle = page.getByTestId('inspector-toggle');
  await toggle.click();
  const drawer = page.getByRole('region', { name: 'Inspector' });
  await expect(drawer).toBeVisible();
  await expect(drawer).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(drawer.getByRole('heading')).toHaveText('Inspector · Data');
  await expect
    .poll(() => drawer.evaluate((el) => el.getBoundingClientRect().height))
    .toBeCloseTo(900 * 0.4, -1);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(toggle).toBeFocused();
  await page.locator('h1').click();
  await page.keyboard.press('i');
  await expect(drawer).toBeVisible();
  await page.keyboard.press('i');
  await expect(drawer).toBeHidden();
  await drawer.waitFor({ state: 'detached' });
  await page.getByTestId('inspector-toggle').click();
  await page.getByRole('button', { name: 'Close inspector' }).click();
  await expect(drawer).toBeHidden();
});

test('keyboard: Enter opens the inspector, one Escape closes it, focus returns without the hint', async ({
  page,
}) => {
  await page.goto('/en/data/');
  await waitForData(page);
  const toggle = page.getByTestId('inspector-toggle');
  await toggle.focus();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('region', { name: 'Inspector' });
  await expect(drawer).toBeVisible();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(toggle).toBeFocused();
  await page.waitForTimeout(800);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await expect(toggle).not.toHaveAttribute('aria-controls');
});

test('the I shortcut does nothing while typing', async ({ page }) => {
  await page.goto('/en/');
  await waitForData(page);
  const drawer = page.getByRole('region', { name: 'Inspector' });
  await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'typing-test';
    host.innerHTML =
      '<input id="t-input"><textarea id="t-area"></textarea><div id="t-edit" contenteditable="true">x</div>' +
      '<div id="t-box" role="textbox" tabindex="0">x</div><div id="t-combo" role="combobox" tabindex="0">x</div>' +
      '<div id="t-search" role="searchbox" tabindex="0">x</div>';
    document.getElementById('main')!.prepend(host);
  });
  for (const id of ['t-input', 't-area', 't-edit', 't-box', 't-combo', 't-search']) {
    await page.locator(`#${id}`).focus();
    await page.keyboard.press('i');
    await expect(drawer, id).toHaveCount(0);
  }
  await page.locator('h1').click();
  await page.keyboard.press('i');
  await expect(drawer).toBeVisible();
});

test('the conformance badge leads to the Pipeline page', async ({ page }) => {
  await page.goto('/ja/');
  await waitForData(page);
  await expect(page.getByTestId('conformance')).toHaveText('全 91 ルール通過');
  await page.getByTestId('conformance').click();
  await page.waitForURL('**/ja/pipeline/');
  await expect(page.locator('h1')).toHaveText('パイプライン');
});

test('the conformance badge says what it counts: rules passed, explained on hover and focus (D58 ⑥)', async ({
  page,
}) => {
  for (const [locale, text, tip] of [
    [
      'en',
      '91 checks passed',
      /^91 rules across the three layers \(CDASH, SDTM, ADaM\).*Notes are not problems/,
    ],
    ['zh', '91 条规则全部通过', /^CDASH、SDTM、ADaM 三层共 91 条规则.*“提示”不算问题/],
    [
      'ja',
      '全 91 ルール通過',
      /^CDASH・SDTM・ADaM の 3 層で計 91 件のルール.*「情報」は問題に数えません/,
    ],
  ] as const) {
    await page.goto(`/${locale}/`);
    await waitForData(page);
    const badge = page.getByTestId('conformance');
    await expect(badge).toHaveText(text);
    // the hint, not a title (a title is never seen on a touch screen)
    await expect(badge).not.toHaveAttribute('title');
    await badge.hover();
    await expect(page.getByRole('tooltip')).toHaveText(tip);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await page.mouse.move(0, 400);
    await badge.focus();
    await expect(page.getByRole('tooltip')).toHaveText(tip);
    await expect(badge).toHaveAccessibleDescription(tip);
  }
});

test('every strip control has a readable name', async ({ page }) => {
  await page.goto('/en/');
  await waitForData(page);
  const strip = page.locator('.cl-strip__tools');
  for (const el of await strip.locator('a, button').all()) {
    const name = (await el.getAttribute('aria-label')) ?? (await el.innerText()).trim();
    expect(name.length, await el.evaluate((e) => e.outerHTML)).toBeGreaterThan(0);
  }
  await expect(page.getByRole('navigation', { name: 'Language' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Theme' })).toBeVisible();
});

test.describe('1280 wide', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test('the shell fits on one row; the inspector keeps its icon and shortcut', async ({ page }) => {
    await page.goto('/en/');
    await waitForData(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      1280,
    );
    const box = await page.locator('.cl-strip__row').boundingBox();
    expect(box?.height).toBe(52);
    await expect(page.locator('.cl-inspector-name')).toHaveCSS('width', '1px');
    await expect(page.getByTestId('inspector-toggle')).toBeVisible();
  });
});

for (const width of [1024, 1150, 1280, 1360, 1440]) {
  test.describe(`${width} wide`, () => {
    test.use({ viewport: { width, height: 800 } });
    test('no horizontal overflow in any language', async ({ page }) => {
      for (const locale of LOCALES) {
        await page.goto(`/${locale}/`);
        await waitForData(page);
        await page.evaluate(() => document.fonts.ready);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          locale,
        ).toBeLessThanOrEqual(width);
        await expect(page.getByTestId('synthetic-label')).toBeVisible();
      }
    });
  });
}

for (const locale of LOCALES) {
  test.describe(`375 wide, ${locale}`, () => {
    test.use({ viewport: { width: 375, height: 740 } });
    test('no horizontal overflow; the tools fold into a menu; the label stays', async ({
      page,
    }) => {
      await page.goto(`/${locale}/`);
      await waitForData(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        375,
      );
      await expect(page.getByTestId('synthetic-label')).toBeVisible();
      await expect(page.locator('.cl-strip__row > .cl-strip__tools')).toBeHidden();
      await page.getByTestId('tools-toggle').click();
      const menu = page.locator('.cl-popover');
      await expect(menu).toBeVisible();
      await expect(menu.getByTestId('group-current')).toHaveText('467');
      const box = await menu.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(375);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        375,
      );
    });
  });
}

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('motion tokens are zero', async ({ page }) => {
    await page.goto('/en/');
    const fast = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--cl-motion-base').trim(),
    );
    expect(fast).toMatch(/^0m?s$/);
  });
});

// WCAG 2.4.11: a focused element the browser scrolls to does not start under the sticky shell
// (Step 22 T-2: html scroll-padding-top). Every Tab stop of the page, from the top. (A region
// taller than the screen that the browser centres, as the wide tables of the pipeline page at
// 375 px, starts above the screen's top and is left out.)
for (const [path, width] of [
  ['analysis/', 1440],
  ['analysis/', 375],
  ['', 375],
  ['explore/', 375],
] as const)
  test(`${width} wide, /en/${path}: no Tab stop is hidden under the shell`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/en/${path}`);
    await waitForData(page);
    await page.waitForLoadState('networkidle');
    const hidden: string[] = [];
    for (let i = 0; i < 400; i++) {
      await page.keyboard.press('Tab');
      const r = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const shell = document.querySelector('.cl-shell')!;
        // the skip link shows over the shell by design
        if (shell.contains(el) || el.closest('[role=dialog], .cl-drawer, .cl-skip'))
          return { skip: true };
        const b = el.getBoundingClientRect();
        const bottom = shell.getBoundingClientRect().bottom;
        return {
          skip: false,
          // a stop that fits below the shell: any part under it; a taller one the browser aligned
          // by its top (as the baseline table): that top under it
          under:
            b.height > 0 &&
            b.top < bottom - 1 &&
            (b.height <= innerHeight - bottom ? b.bottom > 0 : b.top > -1),
          what: `${el.tagName.toLowerCase()}.${el.className} ${el.textContent?.slice(0, 30) ?? ''}`,
          top: Math.round(b.top),
        };
      });
      if (r === null) break;
      if (!r.skip && r.under) hidden.push(`${r.what} @${r.top}`);
    }
    expect(hidden).toEqual([]);
  });

// Step 22 T-3: the first load of the pages whose layout used to jump (the footer pushed out of
// view, the count bar, the explore count line, the dataset lists of the pipeline): CLS < 0.05,
// as the browser counts it, until the data is there and 3 s more.
for (const path of ['explore/', 'dashboard/', 'pipeline/'])
  for (const width of [375, 1440])
    for (const locale of LOCALES)
      test(`first load of /${locale}/${path} at ${width} px: layout shift < 0.05`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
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
        await page.goto(`/${locale}/${path}`);
        await waitForData(page);
        await page.waitForTimeout(3000);
        const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
        expect(cls).toBeLessThan(0.05);
      });
