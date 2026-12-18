import type { Page } from '@playwright/test';
import { expect, openPick, switchLanguage, test, waitForData } from './fixtures';

const DARK_BG = 'rgb(25, 25, 24)'; // --cl-surface-page, dark
const LIGHT_BG = 'rgb(230, 230, 227)'; // --cl-surface-page, light

/**
 * The no-flash criterion, measured in the page from its very first script:
 * - every animation frame (each chance the browser has to paint) records the theme attribute on
 *   <html> and the computed page background;
 * - a MutationObserver records when the attribute was first written, and the paint timing
 *   entries give the first paint. The theme must be written before the first paint, and no frame
 *   may show another theme.
 */
async function installSampler(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const frames: { theme: string | null; bg: string | null; path: string }[] = [];
    w.__frames = frames;
    w.__themeAt = null;
    const mark = () => {
      if (w.__themeAt === null && document.documentElement?.hasAttribute('data-theme'))
        w.__themeAt = performance.now();
    };
    new MutationObserver(mark).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    const sample = () => {
      mark();
      frames.push({
        theme: document.documentElement?.getAttribute('data-theme') ?? null,
        bg: document.body ? getComputedStyle(document.body).backgroundColor : null,
        path: location.pathname,
      });
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
}

async function readSampler(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    const fp = performance.getEntriesByName('first-paint')[0]?.startTime ?? null;
    return {
      frames: w.__frames as { theme: string | null; bg: string | null; path: string }[],
      themeAt: w.__themeAt as number | null,
      firstPaint: fp,
    };
  });
}

test.describe('system dark, nothing saved', () => {
  test.use({ colorScheme: 'dark' });
  test('the theme is dark before the first paint and in every frame', async ({ page }) => {
    await installSampler(page);
    await page.goto('/en/');
    await waitForData(page);
    const s = await readSampler(page);
    expect(s.firstPaint).not.toBeNull();
    expect(s.themeAt).not.toBeNull();
    expect(s.themeAt!).toBeLessThanOrEqual(s.firstPaint!);
    expect(s.frames.length).toBeGreaterThan(0);
    for (const f of s.frames) {
      expect(f.theme).toBe('dark');
      if (f.bg) expect(f.bg).toBe(DARK_BG);
    }
  });

  test('switching language keeps the theme, the styles and the data in every frame', async ({
    page,
  }) => {
    let workers = 0;
    page.on('worker', () => workers++);
    await installSampler(page);
    await page.goto('/en/data/');
    await waitForData(page);
    await page.evaluate(() => ((window as unknown as { __frames: unknown[] }).__frames.length = 0));
    await switchLanguage(page, '日本語');
    await page.waitForURL('**/ja/data/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
    await expect(page.locator('h1')).toHaveText('データ');
    await switchLanguage(page, '中文');
    await page.waitForURL('**/zh/data/');
    await expect(page.locator('h1')).toHaveText('数据');
    await page.waitForTimeout(300);
    const s = await readSampler(page);
    expect(s.frames.length).toBeGreaterThan(0);
    for (const f of s.frames) {
      expect(f.theme, f.path).toBe('dark');
      expect(f.bg, f.path).toBe(DARK_BG);
    }
    expect(workers).toBe(1);
    await expect(page.getByTestId('group-current')).toHaveText('467');
  });
});

test.describe('system dark, light saved', () => {
  test.use({ colorScheme: 'dark' });
  test('the first frame is already light', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('cl-theme', 'light'));
    await installSampler(page);
    await page.goto('/ja/');
    await waitForData(page);
    const s = await readSampler(page);
    expect(s.themeAt!).toBeLessThanOrEqual(s.firstPaint!);
    for (const f of s.frames) {
      expect(f.theme).toBe('light');
      if (f.bg) expect(f.bg).toBe(LIGHT_BG);
    }
  });
});

test.describe('the theme switch', () => {
  test.use({ colorScheme: 'light' });
  test('three states; a choice is remembered; System follows the system', async ({ page }) => {
    await page.goto('/zh/');
    const html = page.locator('html');
    const group = page.getByRole('group', { name: '主题' });
    await expect(html).toHaveAttribute('data-theme', 'light');
    await openPick(page, 'theme');
    await expect(group.getByRole('button', { name: '跟随系统' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await group.getByRole('button', { name: '深色' }).click();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    // a choice closes the popover
    await expect(group).toBeHidden();
    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await openPick(page, 'theme');
    await expect(group.getByRole('button', { name: '深色' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await group.getByRole('button', { name: '跟随系统' }).click();
    await expect(html).toHaveAttribute('data-theme', 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(html).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => localStorage.getItem('cl-theme'))).toBe('system');
  });
  test('?theme= wins for that view', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('cl-theme', 'light'));
    await page.goto('/en/?theme=dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });
});
