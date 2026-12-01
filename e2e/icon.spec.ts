import { readFileSync } from 'node:fs';
import { expect, LOCALES, PAGES, test } from './fixtures';

/**
 * The site icon (scripts/lib/favicon.ts): browsers ask for /favicon.ico on their own, whatever the
 * page links, so the file must be at the root of the export (a 404 there showed up as a stray
 * console error); every page links icons that exist. Favicon requests are not reliably seen as
 * page network events, so the files are fetched explicitly.
 */
const ICO = readFileSync(new URL('../src/app/favicon.ico', import.meta.url));
const SVG = readFileSync(new URL('../src/app/icon.svg', import.meta.url), 'utf8');

test('/favicon.ico is served from the root, the generated file byte for byte', async ({
  request,
}) => {
  const r = await request.get('/favicon.ico');
  expect(r.status()).toBe(200);
  expect(r.headers()['content-type']).toBe('image/x-icon');
  expect((await r.body()).equals(ICO)).toBe(true);
});

const urls = ['/', ...LOCALES.flatMap((l) => PAGES.map((p) => `/${l}/${p.path}`))];
for (const url of urls)
  test(`${url}: links a .ico and an .svg icon that exist, and nothing the page loads is missing`, async ({
    page,
    request,
  }) => {
    const missing: string[] = [];
    page.on('response', (r) => {
      if (r.status() >= 400) missing.push(`${r.status()} ${r.url()}`);
    });
    const res = await page.goto(url);
    expect(res!.status()).toBe(200);
    await page.waitForLoadState('networkidle');
    const links = await page
      .locator('link[rel="icon"]')
      .evaluateAll((els) =>
        els.map((e) => [e.getAttribute('href'), e.getAttribute('type')] as const),
      );
    expect(links.map(([, type]) => type).sort()).toEqual(['image/svg+xml', 'image/x-icon']);
    for (const [href, type] of links) {
      expect(href, url).toMatch(/^\//); // site-absolute: the same file under every language prefix
      const r = await request.get(href!);
      expect(r.status(), href!).toBe(200);
      if (type === 'image/x-icon') expect((await r.body()).equals(ICO)).toBe(true);
      else expect(await r.text()).toBe(SVG);
    }
    expect(missing).toEqual([]);
  });
