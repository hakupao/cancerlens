/**
 * Screenshots of the built site (run `pnpm build` first): the overview in three languages ×
 * light / dark at 1440 wide, plus 1280 and 375 wide.
 * Usage: node e2e/screenshots.ts <output directory>
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { serve } from './static-server.ts';

const out = process.argv[2];
if (!out) {
  console.error('usage: node e2e/screenshots.ts <output directory>');
  process.exit(2);
}
mkdirSync(out, { recursive: true });
const PORT = 4174;
const server = serve('out', PORT);
const browser = await chromium.launch({ channel: 'chrome', headless: true });

const shots: { name: string; path: string; theme: 'light' | 'dark'; width: number }[] = [];
for (const locale of ['en', 'ja', 'zh'])
  for (const theme of ['light', 'dark'] as const)
    shots.push({ name: `${theme}-${locale}`, path: `/${locale}/`, theme, width: 1440 });
shots.push({ name: 'light-en-1280', path: '/en/', theme: 'light', width: 1280 });
shots.push({ name: 'light-en-375', path: '/en/', theme: 'light', width: 375 });
shots.push({ name: 'dark-ja-data-inspector', path: '/ja/data/', theme: 'dark', width: 1440 });

for (const s of shots) {
  const page = await browser.newPage({
    viewport: { width: s.width, height: s.width < 500 ? 740 : 900 },
    deviceScaleFactor: 2,
    colorScheme: s.theme,
  });
  await page.goto(`http://127.0.0.1:${PORT}${s.path}`);
  await page.waitForFunction(() =>
    /\d/.test(document.querySelector('[data-testid=group-current]')?.textContent ?? ''),
  );
  await page.evaluate(() => document.fonts.ready);
  if (s.name.endsWith('inspector')) await page.keyboard.press('i');
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${out}/${s.name}.png`, fullPage: true });
  await page.close();
  console.log(`screenshots: ${s.name}.png`);
}
await browser.close();
server.close();
