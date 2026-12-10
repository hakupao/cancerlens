import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './fixtures';

/**
 * Static check of every exported page (no browser): the script that sets the theme is a
 * synchronous inline script inside <head> (no src, async, defer or type=module, not in <body>).
 * The parser runs it before it reaches <body>, and rendering is blocked by the stylesheets anyway,
 * so the theme is on <html> before the first paint wherever it sits in <head>.
 */
const OUT = new URL('../out/', import.meta.url).pathname;
const pages = readdirSync(OUT, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile() && e.name.endsWith('.html'))
  .map((e) => join(e.parentPath, e.name).slice(OUT.length));
const THEME =
  /<script\b([^>]*)>(\(function\(\)\{try\{var d=document\.documentElement[^<]*)<\/script>/g;

test('every exported page is checked', () => {
  expect(pages.length).toBe(34); // 30 pages (10 × 3 languages), the root, 404.html, 404/index.html, _not-found
});

for (const page of pages) {
  test(`${page}: the theme script is a synchronous inline script in <head>`, () => {
    const html = readFileSync(join(OUT, page), 'utf8');
    const headEnd = html.indexOf('</head>');
    const found = [...html.matchAll(THEME)];
    expect(found).toHaveLength(1);
    const m = found[0]!;
    expect(m[2]).toContain("setAttribute('data-theme'");
    expect(m.index!).toBeGreaterThan(html.indexOf('<head>'));
    expect(m.index!).toBeLessThan(headEnd);
    expect(m[1]).not.toMatch(/\b(src|async|defer)\b|type=["']?module/);
  });
}
