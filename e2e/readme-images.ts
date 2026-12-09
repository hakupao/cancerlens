/**
 * The README images, taken from the built site (run `pnpm build` first): English, 1280 × 800
 * viewport crops at device scale 2 (2560 × 1600 PNG), motion reduced, every chart drawn and the
 * fingerprints reproduced. docs/images/ holds them as 1600 px wide WebP
 * (`cwebp -q 82 -resize 1600 0`).
 * Usage: node e2e/readme-images.ts <output directory>
 */
import { chromium, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { serve } from './static-server.ts';

const out = process.argv[2];
if (!out) {
  console.error('usage: node e2e/readme-images.ts <output directory>');
  process.exit(2);
}
mkdirSync(out, { recursive: true });
const PORT = 4175;
const server = serve('out', PORT);
const browser = await chromium.launch({ channel: 'chrome', headless: true });

const shots: {
  name: string;
  path: string;
  theme: 'light' | 'dark';
  prepare?: (page: Page) => Promise<void>;
}[] = [
  { name: 'overview-light', path: '/en/', theme: 'light' },
  { name: 'overview-dark', path: '/en/', theme: 'dark' },
  {
    name: 'analysis',
    path: '/en/analysis/',
    theme: 'light',
    prepare: async (page) => {
      // the Kaplan–Meier tile and its neighbour, with a little room above
      await page.evaluate(() => {
        const km = document.querySelector('[data-testid=view-analysis-km]');
        if (km) window.scrollTo(0, km.getBoundingClientRect().top + window.scrollY - 130);
      });
      await page.mouse.move(0, 0);
    },
  },
  { name: 'data', path: '/en/data/', theme: 'light' },
  { name: 'pipeline', path: '/en/pipeline/', theme: 'light' },
  {
    name: 'inspector',
    path: '/en/charts/',
    theme: 'light',
    prepare: async (page) => {
      const first = page.locator('[data-testid^=view-]').first();
      await first.hover();
      await first.getByTestId('tile-inspect').click();
      await page.getByTestId('tab-request').click();
      await page.waitForTimeout(400);
    },
  },
];

for (const s of shots) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    colorScheme: s.theme,
    reducedMotion: 'reduce',
  });
  await page.goto(`http://127.0.0.1:${PORT}${s.path}`);
  await page.waitForFunction(() =>
    /\d/.test(document.querySelector('[data-testid=group-current]')?.textContent ?? ''),
  );
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.cl-chart')].every((c) => c.hasAttribute('data-rendered')),
  );
  // the footer's fingerprint check has finished and every layer was reproduced
  await page.waitForSelector('[data-testid=foot-fingerprints][data-state=reproduced]', {
    state: 'attached',
  });
  if (s.prepare) await s.prepare(page);
  else await page.mouse.move(0, 0);
  await page.screenshot({ path: `${out}/${s.name}.png` });
  await page.close();
  console.log(`readme-images: ${s.name}.png`);
}
await browser.close();
server.close();
