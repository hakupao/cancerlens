import type { Page } from '@playwright/test';
import { expect, LOCALES, test, waitForData } from './fixtures';
import { homeReady, setGroup } from './home';

/**
 * Step 32: the known limits of phase 1, each kept fixed: the 404 page's own addresses answer
 * 404; the footer is the page's contentinfo landmark; no sideways scroll on the overview at
 * 320 px; the overview's Tab order follows its columns; arrow keys in the dashboard's preset
 * list; the phone's module row and the Explore count card do not move after the first paint;
 * the study code in the header beside the tools from 1200 px in every language (Steps 57, 58);
 * the Inspector icon of a Charts tile is never alone on a line it keeps empty.
 */

/** What `perFrame` reads: the left edge of the phone's current module link, or the height of the
 * Explore count card. */
type Reading = 'module' | 'count';

/** The reading on every animation frame from the first one (before the first paint) for 5 s, as
 * `time|value`, kept only when the value changes. */
async function perFrame(page: Page, what: Reading) {
  await page.addInitScript((w: Reading) => {
    const read = () => {
      if (w === 'module') {
        const a = document.querySelector('[data-testid=module-row] [aria-current="page"]');
        return a ? String(Math.round(a.getBoundingClientRect().left)) : null;
      }
      const c = document.querySelector('[data-testid=x-count-card]');
      return c ? c.getBoundingClientRect().height.toFixed(1) : null;
    };
    const log: string[] = [];
    (window as unknown as { __frames: string[] }).__frames = log;
    const tick = () => {
      const v = read();
      if (v !== null && (log.length === 0 || log[log.length - 1]!.split('|')[1] !== v))
        log.push(`${Math.round(performance.now())}|${v}`);
      if (performance.now() < 5_000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, what);
  return () => page.evaluate(() => (window as unknown as { __frames: string[] }).__frames);
}

test.describe("the 404 page's own addresses (Cloudflare: public/_redirects)", () => {
  test.use({ allowConsoleErrors: true });
  for (const path of ['/404/', '/404', '/404.html', '/_not-found/', '/_not-found'])
    test(`${path} answers 404 with the not-found page`, async ({ page, consoleErrors }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(404);
      await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
      await expect(page.locator('a[href="/ja/"]')).toBeVisible();
      expect(consoleErrors.filter((e) => !/status of 404/.test(e))).toEqual([]);
    });
  test('the rules file itself is not served', async ({ request }) => {
    expect((await request.get('/_redirects')).status()).toBe(404);
  });
});

test.describe('the footer is the contentinfo landmark, where it was', () => {
  for (const width of [1440, 1024, 375])
    test(`${width} px: outside <main>, lined up with the page's content`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/en/explore/');
      await waitForData(page);
      await expect(page.getByRole('contentinfo')).toHaveCount(1);
      await expect(page.locator('main footer')).toHaveCount(0);
      const [main, foot] = await page.evaluate(() => {
        const m = document.querySelector('main')!;
        const s = getComputedStyle(m);
        const r = m.getBoundingClientRect();
        const f = document.querySelector('footer.cl-foot')!.getBoundingClientRect();
        return [
          {
            left: r.left + parseFloat(s.paddingLeft),
            right: r.right - parseFloat(s.paddingRight),
          },
          { left: f.left, right: f.right },
        ];
      });
      expect(foot.left).toBeCloseTo(main.left, 1);
      expect(foot.right).toBeCloseTo(main.right, 1);
    });
});

test.describe('the overview from 320 px: no sideways scroll', () => {
  for (const l of LOCALES)
    test(`${l}: 320 to 383 px, before and after the charts`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 900 });
      await page.goto(`/${l}/`);
      const off: string[] = [];
      const check = async (when: string) => {
        for (const width of [320, 340, 360, 375, 383]) {
          await page.setViewportSize({ width, height: 900 });
          const w = await page.evaluate(() => document.documentElement.scrollWidth);
          if (w > width) off.push(`${when} ${width}: ${w}`);
        }
      };
      await check('first paint');
      await homeReady(page);
      await check('drawn');
      expect(off).toEqual([]);
    });
});

test.describe('the overview: Tab follows the columns as they are seen', () => {
  /** The tiles in the order Tab reaches them, from the page's heading to the fingerprints. */
  async function tabOrder(page: Page) {
    await page.locator('h1').click();
    const seen: string[] = [];
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      const v = await page.evaluate(
        () =>
          document.activeElement
            ?.closest('[data-view], [data-testid=home-readout]')
            ?.getAttribute('data-testid') ?? null,
      );
      if (v === null && seen.length > 0) break;
      if (v !== null && seen[seen.length - 1] !== v) seen.push(v);
    }
    return seen;
  }
  test('1440 px: the main column (left), then the side column (right), then the baseline', async ({
    page,
  }) => {
    await page.goto('/en/');
    await homeReady(page);
    expect(await tabOrder(page)).toEqual([
      'view-home-km',
      'view-home-flow',
      'view-home-ae',
      'home-readout',
      'view-home-response',
      'view-home-baseline',
    ]);
  });
  for (const width of [1024, 375])
    test(`${width} px, one column: top to bottom as shown`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/en/');
      await homeReady(page);
      const shown = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('[data-view^=home-]')]
          .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
          .map((t) => t.dataset['testid']!),
      );
      expect(shown).toEqual([
        'home-readout',
        'view-home-response',
        'view-home-km',
        'view-home-flow',
        'view-home-ae',
        'view-home-baseline',
      ]);
      expect(await tabOrder(page)).toEqual(shown);
    });
});

test('the dashboard presets: arrow keys, Home and End move between them, one Tab stop', async ({
  page,
}) => {
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await page.getByTestId('dash-presets').click();
  const menu = page.getByTestId('dash-presets-menu');
  const items = menu.locator('.cl-dash__choice');
  const n = await items.count();
  expect(n).toBeGreaterThan(2);
  await expect(items.first()).toBeFocused();
  // one Tab stop: the others are reached by the arrow keys
  expect(await items.evaluateAll((b) => b.map((x) => (x as HTMLElement).tabIndex))).toEqual(
    Array.from({ length: n }, (_, i) => (i === 0 ? 0 : -1)),
  );
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(items.nth(2)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('End');
  await expect(items.nth(n - 1)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(items.nth(n - 1)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(items.first()).toBeFocused();
  // the focused one is the Tab stop
  await page.keyboard.press('ArrowDown');
  expect(await items.nth(1).evaluate((b) => (b as HTMLElement).tabIndex)).toBe(0);
  // Enter chooses it: the list closes, the dashboard is replaced
  const name = (await items.nth(1).locator('strong').textContent())!;
  await page.keyboard.press('Enter');
  await expect(menu).toHaveCount(0);
  await expect(page.getByTestId('dash-status')).toContainText(`Replaced with “${name}”.`);
});

test.describe('375 px phone: the module row does not move after the first paint', () => {
  test.use({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true });
  for (const path of ['/en/dashboard/', '/ja/pipeline/', '/zh/analysis/', '/en/'])
    test(path, async ({ page }) => {
      const frames = await perFrame(page, 'module');
      await page.goto(path);
      await waitForData(page);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(500);
      const log = await frames();
      const xs = log.map((e) => Number(e.split('|')[1]));
      // a row centred only by the page's code jumps by 100 px and more; web fonts that come after
      // the first frame (a busy machine) change the names' widths and move it by up to 17 px
      expect(Math.max(...xs) - Math.min(...xs), log.join(' ')).toBeLessThan(50);
      // the current module is in view
      const x = xs[0]!;
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(375);
    });
});

test.describe('the Explore count card keeps its height when the counts arrive', () => {
  for (const width of [1440, 800, 375])
    for (const l of LOCALES)
      test(`${l} ${width} px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        const frames = await perFrame(page, 'count');
        await page.goto(`/${l}/explore/`);
        await waitForData(page);
        await expect(page.getByTestId('x-group-count')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(300);
        const log = await frames();
        expect(log.length, log.join(' ')).toBe(1);
      });
});

test.describe('the study code is in the header beside the tools from 1200 px', () => {
  // in every language, Japanese too: the compact language and theme controls leave it room (the
  // tools are on the row from 1200 px, Step 58)
  for (const l of LOCALES)
    for (const bar of [0, 15])
      test(`${l}: 1200 to 1440 px, with a group of the reader's own, ${bar ? 'a classic 15 px scroll bar' : 'overlay scroll bars'}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: 1200, height: 800 });
        await page.goto(`/${l}/`);
        await waitForData(page);
        // a classic scroll bar takes 15 px of the layout while the media queries see the window
        if (bar)
          await page.addStyleTag({ content: `html { padding-right: ${bar}px !important; }` });
        // the widest strip: a group other than all patients (its count beside the total)
        await setGroup(page, {
          v: 1,
          population: 'ITT',
          where: { field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] },
        });
        await expect(page.getByTestId('group-current')).not.toHaveText('467');
        await expect(page.getByTestId('conformance')).toHaveText(/\d/);
        await page.evaluate(() => document.fonts.ready);
        const off: string[] = [];
        for (const width of [
          1200, 1210, 1240, 1279, 1280, 1287, 1294, 1295, 1300, 1310, 1320, 1359, 1360, 1400, 1439,
          1440,
        ]) {
          await page.setViewportSize({ width, height: 800 });
          const r = await page.evaluate(() => {
            const row = document.querySelector('.cl-strip__row')!;
            const pad = parseFloat(getComputedStyle(row).paddingRight);
            const study = document.querySelector<HTMLElement>('.cl-strip__id .cl-study')!;
            const id = document.querySelector('.cl-strip__id')!.getBoundingClientRect();
            const tools = document.querySelector('.cl-strip__row > .cl-strip__tools')!;
            const last = tools.querySelector('[data-testid=inspector-toggle]')!;
            return {
              shown: study.checkVisibility() && study.getBoundingClientRect().width > 40,
              gap: tools.getBoundingClientRect().left - id.right,
              over: last.getBoundingClientRect().right - (row.getBoundingClientRect().right - pad),
              rowH: row.getBoundingClientRect().height,
            };
          });
          if (!r.shown || r.gap < 12 || r.over > 0.5 || r.rowH !== 48)
            off.push(`${width}: ${JSON.stringify(r)}`);
        }
        expect(off).toEqual([]);
      });
});

test.describe('375 px with a mouse: the Inspector icon of a Charts tile', () => {
  for (const l of LOCALES)
    test(`${l}: never alone on a line of the title bar while hidden`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 900 });
      await page.goto(`/${l}/charts/`);
      await waitForData(page);
      await expect(page.locator('.cl-tile .cl-tile__inspect').first()).toBeAttached();
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      const alone = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.cl-tile')].flatMap((t) => {
          const icon = t.querySelector<HTMLElement>('.cl-tile__inspect');
          if (!icon) return [];
          const i = icon.getBoundingClientRect();
          const head = t.querySelector(':scope > .cl-panel__head')!;
          const others = [
            ...head.querySelectorAll<HTMLElement>('.cl-tile__title, .cl-tile__tools > *'),
          ]
            .filter((e) => e !== icon)
            .map((e) => e.getBoundingClientRect());
          const shared = others.some((o) => o.top < i.bottom - 1 && o.bottom > i.top + 1);
          const hidden = getComputedStyle(icon).opacity === '0';
          return !shared && hidden ? [t.dataset['view']] : [];
        }),
      );
      expect(alone).toEqual([]);
    });
});
