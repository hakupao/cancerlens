/**
 * Screenshots of the built site (run `pnpm build` first): the overview, Charts and Analysis pages
 * in three languages × light / dark at 1440 wide, plus 1280 and 375 wide; the Inspector with each
 * of its tabs; a method popover.
 * Usage: node e2e/screenshots.ts <output directory> [name filter]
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

const filter = process.argv[3] ?? '';
type Action = 'inspector' | 'popover' | null;
const shots: {
  name: string;
  path: string;
  theme: 'light' | 'dark';
  width: number;
  action?: Action;
  tab?: string;
}[] = [];
for (const page of ['', 'charts/', 'analysis/'])
  for (const locale of ['en', 'ja', 'zh'])
    for (const theme of ['light', 'dark'] as const)
      shots.push({
        name: `${page ? page.slice(0, -1) : 'home'}-${theme}-${locale}`,
        path: `/${locale}/${page}`,
        theme,
        width: 1440,
      });
for (const page of ['', 'charts/', 'analysis/'])
  for (const width of [1280, 1024, 375])
    shots.push({
      name: `${page ? page.slice(0, -1) : 'home'}-light-en-${width}`,
      path: `/en/${page}`,
      theme: 'light',
      width,
    });
for (const tab of ['request', 'result', 'performance', 'lineage'])
  shots.push({
    name: `inspector-${tab}-light-en`,
    path: '/en/analysis/',
    theme: 'light',
    width: 1440,
    action: 'inspector',
    tab,
  });
shots.push({
  name: 'inspector-request-dark-ja',
  path: '/ja/charts/',
  theme: 'dark',
  width: 1440,
  action: 'inspector',
  tab: 'request',
});
shots.push({
  name: 'method-popover-light-en',
  path: '/en/analysis/',
  theme: 'light',
  width: 1440,
  action: 'popover',
});

for (const s of shots.filter((x) => x.name.includes(filter))) {
  const page = await browser.newPage({
    viewport: { width: s.width, height: s.width < 500 ? 740 : 900 },
    deviceScaleFactor: s.width < 500 ? 2 : 1,
    colorScheme: s.theme,
  });
  await page.goto(`http://127.0.0.1:${PORT}${s.path}`);
  await page.waitForFunction(() =>
    /\d/.test(document.querySelector('[data-testid=group-current]')?.textContent ?? ''),
  );
  await page.evaluate(() => document.fonts.ready);
  // every chart on the page has finished drawing
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.cl-chart')].every((c) => c.hasAttribute('data-rendered')),
  );
  const first = page.locator('[data-testid^=view-]').first();
  if (s.action === 'inspector') {
    await first.hover();
    await first.getByTestId('tile-inspect').click();
    await page.getByTestId(`tab-${s.tab}`).click();
    await page.waitForTimeout(400);
  } else if (s.action === 'popover') {
    await first.getByTestId('tile-method').click();
    await page.getByTestId('method-popover').waitFor();
    await page.waitForTimeout(300);
  }
  if (s.action !== 'popover') await page.mouse.move(0, 0);
  await page.screenshot({ path: `${out}/${s.name}.png`, fullPage: !s.action });
  await page.close();
  console.log(`screenshots: ${s.name}.png`);
}
await browser.close();
server.close();
