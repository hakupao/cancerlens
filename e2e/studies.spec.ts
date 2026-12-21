import type { Page } from '@playwright/test';
import { expect, LOCALES, test, waitForData, waitForRwd } from './fixtures';
import { homeReady } from './home';

/**
 * Step 58: the way between the site's two studies. The module row starts with the pair "Trial /
 * Real-world" (the current study marked aria-current="true", the page tabs keep "page"; a phone
 * shows only the way to the other study); the overview has a card for the cohort beside its
 * introduction, in the exported HTML, that moves nothing below it from 1280 px. And the header's
 * tools stay on its row from 1200 px (folded into the menu up to 1199 px).
 */
const STUDIES = { en: 'Studies', ja: '研究', zh: '研究' } as const;
const TRIAL = { en: 'Trial', ja: '臨床試験', zh: '临床试验' } as const;
const RWD = { en: 'Real-world', ja: 'リアルワールド', zh: '真实世界' } as const;
const CARD = {
  en: 'OSKELAN-RW real-world cohort',
  ja: 'OSKELAN-RW リアルワールドコホート',
  zh: 'OSKELAN-RW 真实世界队列',
} as const;

/** The top of the overview's first tiles, below the page head. */
const tilesTop = (page: Page) =>
  page.evaluate(() => document.querySelector('.cl-home')!.getBoundingClientRect().top);

test.describe('the overview card for the cohort', () => {
  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    for (const width of [1440, 390])
      test(`it is in the exported HTML, at ${width} px, its link in the page's language`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        for (const l of LOCALES) {
          await page.goto(`/${l}/`);
          const card = page.getByTestId('rwd-entry-card');
          await expect(card, l).toBeVisible();
          // the landmark and the link are named after the cohort; a plain link, not prefetched
          await expect(page.getByRole('complementary', { name: CARD[l] })).toBeVisible();
          const link = card.getByRole('link');
          await expect(link).toHaveCount(1);
          await expect(link).toHaveAccessibleName(CARD[l]);
          await expect(link).toHaveAttribute('href', `/${l}/rwd/`);
        }
      });
  });

  for (const width of [1280, 1440])
    test(`from 1280 px it sits beside the introduction: the tiles start where they would without it, at ${width} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const l of LOCALES) {
        await page.goto(`/${l}/`);
        await homeReady(page);
        await page.evaluate(() => document.fonts.ready);
        const card = await page.getByTestId('rwd-entry-card').boundingBox();
        const lede = await page.locator('.cl-page-head .cl-lede').boundingBox();
        // beside the introduction, not under it
        expect(card!.x, l).toBeGreaterThan(lede!.x + lede!.width);
        const top = await tilesTop(page);
        // the head as it was before the card: no card, one column
        await page.evaluate(() => {
          const el = document.querySelector<HTMLElement>('.cl-entry')!;
          el.className = '';
          el.style.display = 'none';
        });
        expect(await tilesTop(page), l).toBe(top);
      }
    });

  test('a click on the card opens the cohort', async ({ page }) => {
    await page.goto('/ja/');
    await waitForData(page);
    // the whole card follows the link: a click on its text, not on the link itself (the pointer
    // at the text's place; the link's box over the card takes it)
    const text = await page.getByTestId('rwd-entry-card').locator('.cl-entry__text').boundingBox();
    await page.mouse.click(text!.x + text!.width / 2, text!.y + text!.height / 2);
    await page.waitForURL('**/ja/rwd/');
    await waitForRwd(page);
  });
});

test.describe('the pair of studies at the module row start', () => {
  for (const l of LOCALES)
    test(`${l}: the current study is marked in each section; the group is named`, async ({
      page,
    }) => {
      for (const [path, here, there] of [
        ['', TRIAL, RWD],
        ['analysis/', TRIAL, RWD],
        ['rwd/', RWD, TRIAL],
        ['rwd/explore/', RWD, TRIAL],
      ] as const) {
        await page.goto(`/${l}/${path}`);
        const pair = page.getByRole('group', { name: STUDIES[l] });
        await expect(pair.getByRole('link')).toHaveCount(2);
        const current = pair.getByRole('link', { name: here[l], exact: true });
        await expect(current, path).toHaveAttribute('aria-current', 'true');
        const other = pair.getByRole('link', { name: there[l], exact: true });
        await expect(other, path).not.toHaveAttribute('aria-current', /./);
        await expect(other).toHaveAttribute('href', there === RWD ? `/${l}/rwd/` : `/${l}/`);
        await expect(other).toHaveAttribute('data-testid', 'section-switch');
        // the page tab keeps its own mark: one "page" in the navigation, never in the pair
        await expect(page.locator('.cl-modules [aria-current="page"]')).toHaveCount(1);
        await expect(pair.locator('[aria-current="page"]')).toHaveCount(0);
      }
    });

  test.describe('390 px phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });
    for (const l of LOCALES)
      for (const path of ['', 'rwd/endpoints/'])
        test(`${l} /${path}: only the way to the other study, on the first screen; the hidden one out of the Tab order`, async ({
          page,
        }) => {
          await page.goto(`/${l}/${path}`);
          const sw = page.getByTestId('section-switch');
          await expect(sw).toBeVisible();
          await expect(sw).toBeInViewport({ ratio: 1 });
          const current = page.locator('.cl-sections > [aria-current="true"]');
          await expect(current).toBeAttached();
          await expect(current).toBeHidden();
          // Tab from the page's start: the switch is reached, the hidden study never is
          const seen: string[] = [];
          for (let i = 0; i < 30; i++) {
            await page.keyboard.press('Tab');
            const f = await page.evaluate(() => {
              const a = document.activeElement!;
              return a.getAttribute('aria-current') === 'true'
                ? 'current'
                : (a.getAttribute('data-testid') ?? a.tagName);
            });
            seen.push(f);
            if (f === 'section-switch') break;
          }
          expect(seen).toContain('section-switch');
          expect(seen).not.toContain('current');
        });
  });
});

test.describe('the header tools: on the row from 1200 px, in the menu up to 1199', () => {
  // the trial's header and the cohort's (its own study code, count and checks)
  for (const l of LOCALES)
    for (const path of ['', 'rwd/'])
      test(`/${l}/${path}: 1200 and 1199 px`, async ({ page }) => {
        await page.setViewportSize({ width: 1200, height: 800 });
        await page.goto(`/${l}/${path}`);
        await (path ? waitForRwd(page) : waitForData(page));
        await page.evaluate(() => document.fonts.ready);
        const tools = page.locator('.cl-strip__row > .cl-strip__tools');
        const toggle = page.getByTestId('tools-toggle');
        await expect(tools).toBeVisible();
        await expect(toggle).toBeHidden();
        const fit = await page.evaluate(() => {
          const row = document.querySelector('.cl-strip__row')!;
          const pad = parseFloat(getComputedStyle(row).paddingRight);
          const r = row.getBoundingClientRect();
          const id = document.querySelector('.cl-strip__id')!.getBoundingClientRect();
          const t = document.querySelector('.cl-strip__row > .cl-strip__tools')!;
          const last = t.querySelector('[data-testid=inspector-toggle]')!.getBoundingClientRect();
          return {
            over: last.right - (r.right - pad),
            gap: t.getBoundingClientRect().left - id.right,
            height: r.height,
            scroll: document.documentElement.scrollWidth,
          };
        });
        expect(fit.over, l).toBeLessThanOrEqual(0.5);
        expect(fit.gap, l).toBeGreaterThanOrEqual(12);
        expect(fit.height, l).toBe(48);
        expect(fit.scroll, l).toBeLessThanOrEqual(1200);
        await page.setViewportSize({ width: 1199, height: 800 });
        await expect(tools).toBeHidden();
        await expect(toggle).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          1199,
        );
      });
});
