import type { Page } from '@playwright/test';
import {
  expect,
  focusEarly,
  LOCALES,
  openPick,
  switchLanguage,
  test,
  waitForData,
} from './fixtures';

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

test('the hint of the inspector button comes in the first half second of the page too', async ({
  page,
}) => {
  await page.goto('/en/data/');
  await waitForData(page);
  await focusEarly(page.getByTestId('inspector-toggle'));
  await expect(page.getByRole('tooltip')).toBeVisible();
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
  await expect(page.getByTestId('conformance')).toHaveText('全 99 ルール通過');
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
      '99 checks passed',
      /^99 rules across the three layers \(CDASH, SDTM, ADaM\).*Notes are not problems/,
    ],
    ['zh', '99 条规则全部通过', /^CDASH、SDTM、ADaM 三层共 99 条规则.*“提示”不算问题/],
    [
      'ja',
      '全 99 ルール通過',
      /^CDASH・SDTM・ADaM の 3 層で計 99 件のルール.*「情報」は問題に数えません/,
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
  // language and theme: a button each, named with the current choice, over a popover
  await expect(page.getByTestId('lang-trigger')).toHaveAccessibleName('Language EN');
  await expect(page.getByTestId('theme-trigger')).toHaveAccessibleName('Theme System');
  await openPick(page, 'lang');
  await expect(page.getByRole('navigation', { name: 'Language' })).toBeVisible();
  await page.keyboard.press('Escape');
  await openPick(page, 'theme');
  await expect(page.getByRole('group', { name: 'Theme' })).toBeVisible();
});

test.describe('the language and theme controls', () => {
  test('keyboard: Enter opens, Tab walks the options, Escape closes back on the button', async ({
    page,
  }) => {
    await page.goto('/en/');
    await waitForData(page);
    const lang = page.getByTestId('lang-trigger');
    const langPanel = page.locator('#cl-pick-lang');
    await page.getByTestId('conformance').focus();
    await page.keyboard.press('Tab');
    await expect(lang).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(langPanel).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(langPanel.getByRole('link', { name: 'EN', exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(langPanel.getByRole('link', { name: '日本語' })).toBeFocused();
    // Escape from an option: closed, the focus back on the button
    await page.keyboard.press('Escape');
    await expect(langPanel).toBeHidden();
    await expect(lang).toBeFocused();
    // Shift+Tab from the options back to the button: the panel stays
    await page.keyboard.press('Enter');
    await expect(langPanel).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(lang).toBeFocused();
    await expect(langPanel).toBeVisible();
    // Tab out of the last language: the panel closes, the theme's button is next
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
    await expect(langPanel).toBeHidden();
    await expect(page.getByTestId('theme-trigger')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(lang).toBeFocused();

    // Space opens too; tabbing out of the last option closes the panel
    const theme = page.getByTestId('theme-trigger');
    const themePanel = page.locator('#cl-pick-theme');
    await page.keyboard.press('Tab');
    await expect(theme).toBeFocused();
    await page.keyboard.press(' ');
    await expect(themePanel).toBeVisible();
    for (const name of ['System', 'Light', 'Dark']) {
      await page.keyboard.press('Tab');
      await expect(themePanel.getByRole('button', { name })).toBeFocused();
    }
    await page.keyboard.press('Tab');
    await expect(themePanel).toBeHidden();
    await expect(page.getByTestId('inspector-toggle')).toBeFocused();
  });

  test('a press on the panel itself keeps it open; the focus leaving the page closes it', async ({
    page,
  }) => {
    await page.goto('/en/');
    await waitForData(page);
    const panel = page.locator('#cl-pick-lang');
    const en = panel.getByRole('link', { name: 'EN', exact: true });
    await page.getByTestId('lang-trigger').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(en).toBeFocused();
    // the panel's padding, top left: not an option
    const box = (await panel.boundingBox())!;
    await page.mouse.click(box.x + 3, box.y + 3);
    await expect(panel).toBeVisible();
    await expect(en).toBeFocused();
    // the focus leaves the document (the end of the page, the address bar): the panel closes
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await expect(panel).toBeHidden();
  });

  test('with the Inspector open, one Escape closes the panel, the next the drawer', async ({
    page,
  }) => {
    await page.goto('/en/');
    await waitForData(page);
    const drawer = page.locator('#cl-inspector');
    await page.getByTestId('inspector-toggle').click();
    await expect(drawer).toBeVisible();
    for (const kind of ['lang', 'theme'] as const) {
      // opened with the mouse: the focus is on the button, not in the panel
      const panel = await openPick(page, kind);
      await expect(page.getByTestId(`${kind}-trigger`)).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await expect(drawer).toBeVisible();
    }
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
  });

  test('zh: the buttons are named with the current choice', async ({ page }) => {
    await page.goto('/zh/');
    await waitForData(page);
    await expect(page.getByTestId('lang-trigger')).toHaveAccessibleName('语言 中文');
    await expect(page.getByTestId('theme-trigger')).toHaveAccessibleName('主题 跟随系统');
  });

  test.describe('in the phone menu', () => {
    test.use({ viewport: { width: 390, height: 844 } });
    test('the theme options are plain toggle buttons, not popover triggers', async ({ page }) => {
      await page.goto('/en/');
      await waitForData(page);
      await page.getByTestId('tools-toggle').click();
      const group = page.locator('.cl-popover__tools').getByRole('group', { name: 'Theme' });
      await expect(group.getByRole('button')).toHaveCount(3);
      for (const b of await group.getByRole('button').all()) {
        await expect(b).not.toHaveAttribute('popovertarget', /.*/);
        await expect(b).not.toHaveAttribute('aria-expanded', /.*/);
      }
      const snap = await group.ariaSnapshot();
      expect(snap).toContain('[pressed]');
    });
  });

  test('a click outside closes; a language chosen closes the panel and is remembered', async ({
    page,
  }) => {
    await page.goto('/en/');
    await waitForData(page);
    const panel = await openPick(page, 'lang');
    await page.mouse.click(400, 400);
    await expect(panel).toBeHidden();
    await switchLanguage(page, '日本語');
    await expect(page).toHaveURL(/\/ja\/$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
    await expect(panel).toBeHidden();
    await expect(page.getByTestId('lang-trigger')).toHaveAccessibleName('言語 日本語');
    expect(await page.evaluate(() => localStorage.getItem('cl-lang'))).toBe('ja');
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('the language links are in the HTML and the button still opens them', async ({ page }) => {
      await page.goto('/en/');
      const links = page.locator('#cl-pick-lang a[hreflang]');
      await expect(links).toHaveCount(3);
      const panel = await openPick(page, 'lang');
      await panel.getByRole('link', { name: '日本語' }).click();
      await expect(page).toHaveURL(/\/ja\/$/);
      await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
    });
  });

  test.describe('before hydration', () => {
    // the page's code (not its stylesheet) is held back: its requests fail on the console
    test.use({ allowConsoleErrors: true });
    /** Each trigger's width, icon and name. */
    const triggers = (page: Page) =>
      page.evaluate(async () => {
        await document.fonts.ready;
        return ['lang', 'theme'].map((k) => {
          const b = document.querySelector<HTMLElement>(`[data-testid=${k}-trigger]`)!;
          return {
            width: b.getBoundingClientRect().width,
            icon: getComputedStyle(b, '::before').maskImage,
            text: b.innerText,
          };
        });
      });
    for (const choice of ['system', 'dark'] as const)
      test(`the triggers keep their width, icon and name (${choice})`, async ({ page }) => {
        await page.addInitScript((c) => localStorage.setItem('cl-theme', c), choice);
        await page.route('**/_next/static/chunks/*.js', (r) => r.abort());
        const trigger = page.getByTestId('theme-trigger');
        const name = choice === 'dark' ? 'テーマ ダーク' : 'テーマ システム';
        await page.goto('/ja/');
        const before = await triggers(page);
        await expect(trigger).toHaveAccessibleName(name);
        await page.unroute('**/_next/static/chunks/*.js');
        await page.goto('/ja/');
        await waitForData(page);
        expect(await triggers(page)).toEqual(before);
        await expect(trigger).toHaveAccessibleName(name);
      });
  });
});

test.describe('1280 wide', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test('the shell fits on one row; the inspector shows its icon and name', async ({ page }) => {
    for (const [locale, name] of [
      ['en', 'Inspector'],
      ['ja', 'インスペクター'],
      ['zh', '检查器'],
    ] as const) {
      await page.goto(`/${locale}/`);
      await waitForData(page);
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        locale,
      ).toBeLessThanOrEqual(1280);
      const box = await page.locator('.cl-strip__row').boundingBox();
      expect(box?.height).toBe(48);
      const toggle = page.getByTestId('inspector-toggle');
      await expect(toggle).toBeVisible();
      // the name is visible text (D71 A-2), on the strip's one row, inside the window
      await expect(toggle.locator('.cl-inspector-name')).toHaveText(name);
      await expect(toggle.locator('svg')).toBeVisible();
      const label = await toggle.locator('.cl-inspector-name').boundingBox();
      expect(label!.width, locale).toBeGreaterThan(20);
      expect(label!.x + label!.width, locale).toBeLessThanOrEqual(1280);
      const tb = await toggle.boundingBox();
      expect(tb!.y, locale).toBeGreaterThanOrEqual(box!.y);
      expect(tb!.y + tb!.height, locale).toBeLessThanOrEqual(box!.y + box!.height);
      // from 1280 to 1440 px the tools stay inside the row's padding, apart from the identity
      for (let width = 1280; width <= 1440; width += 20) {
        await page.setViewportSize({ width, height: 800 });
        const fit = await page.evaluate(() => {
          const row = document.querySelector('.cl-strip__row')!;
          const pad = parseFloat(getComputedStyle(row).paddingRight);
          const r = row.getBoundingClientRect();
          const tools = document.querySelector('.cl-strip__row > .cl-strip__tools')!;
          const t = tools.getBoundingClientRect();
          const id = document.querySelector('.cl-strip__id')!.getBoundingClientRect();
          const last = tools
            .querySelector('[data-testid=inspector-toggle]')!
            .getBoundingClientRect();
          return { over: last.right - (r.right - pad), gap: t.left - id.right };
        });
        expect(fit.over, `${locale} ${width}`).toBeLessThanOrEqual(0.5);
        expect(fit.gap, `${locale} ${width}`).toBeGreaterThanOrEqual(12);
      }
      await page.setViewportSize({ width: 1280, height: 800 });
    }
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

test.describe('375 wide: the header of a phone (D71 B-2)', () => {
  test.use({ viewport: { width: 375, height: 740 } });
  test('the menu button shows the current group, n / N once it is not every patient', async ({
    page,
  }) => {
    await page.goto('/en/');
    const count = page.getByTestId('tools-count');
    await expect(count).toBeVisible();
    // the box keeps its width from the first paint: the numbers coming move nothing
    const before = await count.boundingBox();
    await waitForData(page);
    const shown = count.locator('[aria-hidden="true"]');
    await expect(shown).toHaveText(['467']);
    expect((await count.boundingBox())!.width).toBeCloseTo(before!.width, 0);
    // the button's name stays "Tools"; the count is its description, in words (no slash)
    const toggle = page.getByTestId('tools-toggle');
    await expect(toggle).toHaveAccessibleName('Tools');
    await expect(toggle).toHaveAccessibleDescription('Current group: all 467 patients');
    const ok = await page.evaluate(() =>
      (
        window as unknown as { cancerlens: { group: { set: (y: unknown) => boolean } } }
      ).cancerlens.group.set({
        v: 1,
        population: 'ITT',
        where: { field: 'ADSL.SEX', op: 'in', value: ['F'] },
      }),
    );
    expect(ok).toBe(true);
    await expect(toggle).toHaveAccessibleDescription(/^Current group: \d+ of 467 patients$/);
    await expect(shown.nth(1)).toHaveText('/ 467');
    const n = Number(await shown.first().innerText());
    expect(n).toBeLessThan(467);
    expect((await count.boundingBox())!.width).toBeCloseTo(before!.width, 0);
    // it opens the menu, which has the full badge
    await page.getByTestId('tools-toggle').click();
    await expect(page.locator('.cl-popover').getByTestId('group-current')).toHaveText(String(n));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
  });
  test('the module row brings the current module into its middle and fades at its edge', async ({
    page,
  }) => {
    await page.goto('/en/dashboard/');
    const row = page.getByTestId('module-row');
    const current = row.locator('[aria-current="page"]');
    await expect(current).toHaveText('Dashboard');
    await expect
      .poll(() =>
        page.evaluate(() => {
          const r = document.querySelector('[data-testid=module-row]')!.getBoundingClientRect();
          const a = document
            .querySelector('[data-testid=module-row] [aria-current="page"]')!
            .getBoundingClientRect();
          return a.left >= r.left && a.right <= r.right;
        }),
      )
      .toBe(true);
    expect(await row.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    // the page itself did not scroll sideways or down
    expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
    // more modules hidden at the right: the row's right edge fades (a mask while not at the end)
    await row.evaluate((el) => (el.scrollLeft = 0));
    await expect
      .poll(() => row.evaluate((el) => getComputedStyle(el).maskImage))
      .toContain('gradient');
    // after a navigation the new module is brought into view too
    await row.getByRole('link', { name: 'Overview' }).click();
    await expect(page).toHaveURL(/\/en\/$/);
    await expect(row.locator('[aria-current="page"]')).toHaveText('Overview');
    expect(await row.evaluate((el) => el.scrollLeft)).toBe(0);
  });
});

// D74: the footer of every page, in three languages: what the data is and is not, its author, the
// source and its licence, the seed, the fingerprints' state (the overview's checks) and the fixed cut-off
test('the footer: notice, links, seed and the fingerprints reproduced', async ({ page }) => {
  const text = {
    en: [
      'not for clinical use',
      'Built by Bojiang Zhang',
      'Source code',
      'MIT licence',
      'Seed 1016',
      '3 of 3 reproduced',
    ],
    ja: [
      '臨床には使えません',
      '制作：Bojiang Zhang',
      'ソースコード',
      'MIT ライセンス',
      'シード 1016',
      '3 / 3 再現',
    ],
    zh: ['不用于临床', '制作：Bojiang Zhang', '源代码', 'MIT 许可', '种子 1016', '3 / 3 已复现'],
  } as const;
  for (const locale of LOCALES) {
    await page.goto(`/${locale}/explore/`);
    const foot = page.locator('footer.cl-foot');
    const fp = foot.getByTestId('foot-fingerprints');
    // the state keeps its width from the first paint: the data arriving moves nothing after it
    await expect(fp).toBeAttached();
    const before = await fp.boundingBox();
    await waitForData(page);
    await expect(fp).toHaveAttribute('data-state', 'reproduced');
    expect((await fp.boundingBox())!.width, locale).toBeCloseTo(before!.width, 0);
    const [demo, author, source, licence, seed, ok] = text[locale];
    await expect(foot).toContainText(demo);
    await expect(foot.locator('.cl-foot__links')).toContainText(author);
    await expect(foot.getByRole('link', { name: source })).toHaveAttribute(
      'href',
      'https://github.com/hakupao/cancerlens',
    );
    await expect(foot.getByRole('link', { name: licence })).toHaveAttribute(
      'href',
      'https://github.com/hakupao/cancerlens/blob/main/LICENSE',
    );
    await expect(foot).toContainText(seed);
    await expect(fp.locator('.cl-status--good')).toContainText(ok);
  }
});
