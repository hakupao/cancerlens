import type { Locator } from '@playwright/test';
import { expect, test, waitForData } from './fixtures';

/** Escape on the focused element; true when the layer's exit animation (cl-fade-out) ran. */
const escapeFades = (layer: Locator) =>
  layer.evaluate(
    (el) =>
      new Promise<boolean>((resolve) => {
        (document.activeElement ?? document.body).dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        );
        const t0 = performance.now();
        const look = () => {
          if (el.getAnimations().some((a) => (a as CSSAnimation).animationName === 'cl-fade-out'))
            return resolve(true);
          if (!el.isConnected || performance.now() - t0 > 500) return resolve(false);
          requestAnimationFrame(look);
        };
        look();
      }),
  );

/**
 * With motion (D72): every other test runs under reduced motion (playwright.config.ts); these
 * check that the animations added in Step 26 end, that closed layers unmount, and that the
 * highlights and fades start only where they should.
 */
test.use({ reducedMotion: 'no-preference' });

test('popovers and menus fade out and unmount; Escape still closes them', async ({ page }) => {
  await page.goto('/en/charts/');
  await waitForData(page);
  const tile = page.getByTestId('view-charts-arm-bor');
  await tile.getByTestId('tile-method').click();
  const pop = page.getByTestId('method-popover');
  await expect(pop).toBeVisible();
  // the exit animation really runs (and then the layer goes)
  expect(await escapeFades(pop)).toBe(true);
  await expect(pop).toBeHidden();
  await expect(pop).toHaveCount(0);
  await expect(tile.getByTestId('tile-method')).toBeFocused();

  await page.goto('/en/dashboard/');
  await waitForData(page);
  await page.getByTestId('dash-presets').click();
  const menu = page.getByTestId('dash-presets-menu');
  await expect(menu).toBeVisible();
  expect(await escapeFades(menu)).toBe(true);
  await expect(menu).toHaveCount(0);
  await expect(page.getByTestId('dash-presets')).toBeFocused();
});

test('the Inspector drawer slides in and closes; the page under it is pushed at once', async ({
  page,
}) => {
  await page.goto('/en/');
  await waitForData(page);
  const toggle = page.getByTestId('inspector-toggle');
  await toggle.click();
  const drawer = page.getByTestId('inspector');
  await expect(drawer).toBeVisible();
  // the focus goes into the drawer (its active tab, the page having views) and back on close
  await expect.poll(() => drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  // the animation ends at the drawer's place: no transform left
  await expect
    .poll(() => drawer.evaluate((el) => getComputedStyle(el).transform))
    .toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
  // the room of the drawer is under the page's end, the footer's box after <main>
  const pad = await page
    .locator('.cl-page--foot')
    .evaluate((m) => getComputedStyle(m).paddingBottom);
  expect(parseFloat(pad)).toBeGreaterThan(100);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(toggle).toBeFocused();
});

test('a theme switch ends with transitions working again', async ({ page }) => {
  await page.goto('/en/');
  await waitForData(page);
  await page.locator('[data-theme-option=dark]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme-switching', /.*/);
  await page.locator('[data-theme-option=light]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme-switching', /.*/);
});

test('a changed group number is highlighted once; nothing on the first load', async ({ page }) => {
  await page.goto('/en/');
  await waitForData(page);
  const now = page.getByTestId('group-current');
  await expect(now).toHaveText('467');
  await expect(page.locator('.cl-changed')).toHaveCount(0);
  await page.evaluate(() =>
    (
      window as unknown as { cancerlens: { group: { set: (y: unknown) => boolean } } }
    ).cancerlens.group.set({
      v: 1,
      population: 'ITT',
      where: { field: 'ADSL.SEX', op: 'in', value: ['F'] },
    }),
  );
  await expect(now.locator('.cl-changed')).toHaveCount(1);
  await expect(now).not.toHaveText('467');
  // the highlight is a short CSS animation that ends
  await expect
    .poll(() => now.locator('.cl-changed').evaluate((el) => el.getAnimations().length))
    .toBe(0);
});

test('a language switch is no change: nothing is highlighted', async ({ page }) => {
  await page.goto('/en/');
  await waitForData(page);
  await expect(page.getByTestId('group-current')).toHaveText('467');
  await page
    .getByRole('navigation', { name: 'Language' })
    .getByRole('link', { name: '日本語' })
    .click();
  await expect(page).toHaveURL(/\/ja\/$/);
  await waitForData(page);
  await expect(page.getByTestId('group-current')).toHaveText('467');
  await expect(page.getByTestId('ro-hr')).toHaveAttribute('data-value', /\d/);
  await expect(page.locator('.cl-changed')).toHaveCount(0);
});

test('after a navigation the page fades in once; charts drawn then do not fade twice', async ({
  page,
}) => {
  await page.goto('/en/charts/');
  await waitForData(page);
  await expect(page.locator('.cl-chart[data-rendered]').first()).toBeVisible();
  const main = page.locator('main');
  await expect(main).not.toHaveAttribute('data-entering', /.*/);
  // a long page fade (about 1 s: the 3 s animation is cut by the fade's 1 s safety timer), so the
  // next page's charts are surely drawn inside it; then record,
  // from before the navigation: when the fade ends, which charts were first drawn during it, and
  // every cl-fade that starts on a chart's content
  await page.addStyleTag({ content: '.cl-page[data-entering] { animation-duration: 3s; }' });
  await page.evaluate(() => {
    const w = window as unknown as {
      log: { entered: number; ended: number | null; during: Set<Element>; late: string[] };
    };
    const log: (typeof w)['log'] = { entered: 0, ended: null, during: new Set(), late: [] };
    w.log = log;
    const m = document.querySelector('main')!;
    new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as Element;
        if (el === m && r.attributeName === 'data-entering') {
          if (m.hasAttribute('data-entering')) log.entered += 1;
          else log.ended = performance.now();
        }
        if (
          r.attributeName === 'data-rendered' &&
          el.classList.contains('cl-chart') &&
          r.oldValue === null &&
          m.hasAttribute('data-entering')
        )
          log.during.add(el);
      }
    }).observe(m, {
      attributes: true,
      attributeOldValue: true,
      subtree: true,
      attributeFilter: ['data-entering', 'data-rendered'],
    });
    document.addEventListener(
      'animationstart',
      (e) => {
        const chart = (e.target as Element).parentElement;
        if (e.animationName === 'cl-fade' && chart && log.during.has(chart))
          log.late.push(chart.closest('[data-view]')?.getAttribute('data-view') ?? '?');
      },
      true,
    );
  });
  await page
    .getByRole('navigation', { name: 'Modules' })
    .getByRole('link', { name: 'Analysis' })
    .click();
  await expect(page).toHaveURL(/\/en\/analysis\/$/);
  const log = () =>
    page.evaluate(() => {
      const l = (
        window as unknown as {
          log: { entered: number; ended: number | null; during: Set<Element>; late: string[] };
        }
      ).log;
      return { entered: l.entered, ended: l.ended !== null, during: l.during.size, late: l.late };
    });
  await expect.poll(async () => (await log()).ended, { timeout: 10_000 }).toBe(true);
  // a few frames after the fade's end: a chart drawn during it has not started a fade of its own
  await page.waitForTimeout(300);
  const r = await log();
  expect(r.entered).toBe(1);
  expect(r.during, 'charts drawn during the page fade').toBeGreaterThan(0);
  expect(r.late).toEqual([]);
  await expect(main).not.toHaveAttribute('data-entering', /.*/);
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.querySelectorAll('.cl-chart[data-rendered] > *')].every(
          (c) => getComputedStyle(c).opacity === '1',
        ),
      ),
    )
    .toBe(true);
});
