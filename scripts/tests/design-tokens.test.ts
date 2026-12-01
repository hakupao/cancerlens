import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Colours are written once, as tokens in src/app/globals.css. Components and other styles use
 * the variables (or the Tailwind utilities mapped from them), never a literal colour.
 */
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const GLOBALS = 'src/app/globals.css';
const files = (dir: string) =>
  readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(tsx|ts|css)$/.test(e.name) && !/\.test\.ts$/.test(e.name))
    .map((e) => relative(ROOT, join(e.parentPath, e.name)).split('\\').join('/'));

/** A literal colour: #rgb, #rgba, #rrggbb, #rrggbbaa, or an rgb()/hsl()/oklch() function. */
export const LITERAL_COLOUR =
  /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![0-9a-z_-])|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/gi;

/** `--cl-name: value;` pairs of one rule block. */
function tokens(css: string, selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  const block = css.slice(start, css.indexOf('\n}', start));
  return new Map([...block.matchAll(/(--cl-[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!]));
}

describe('no literal colour outside the token file', () => {
  const scanned = [...files('src/ui'), ...files('src/app')].filter((f) => f !== GLOBALS);
  it('scans the components and styles', () => {
    expect(scanned).toContain('src/ui/shell/Strip.tsx');
    expect(scanned).toContain('src/app/[locale]/layout.tsx');
  });
  it.each(scanned)('%s', (f) => {
    const hits = readFileSync(join(ROOT, f), 'utf8').match(LITERAL_COLOUR) ?? [];
    expect(hits).toEqual([]);
  });
  it('the pattern catches the usual spellings and not ids', () => {
    for (const s of ['#fff', '#d06217', '#D06217', '#00000080', 'rgb(0 0 0)', 'rgba(1,2,3,.5)'])
      expect(s.match(LITERAL_COLOUR), s).not.toBeNull();
    for (const s of ['href="#main"', '#cl-inspector', "'#abcdefgh'", 'aria-controls'])
      expect(s.match(LITERAL_COLOUR), s).toBeNull();
  });
});

/** The token file without its three token blocks (light, dark, and the no-JavaScript dark
 * fallback): the only places a literal colour may appear. */
const TOKEN_BLOCKS = [':root {', ":root[data-theme='dark'] {", ':root:not([data-theme]) {'];
function withoutTokenBlocks(css: string): string {
  let out = css;
  for (const open of TOKEN_BLOCKS) {
    const start = out.indexOf(open);
    if (start < 0) throw new Error(`token block missing: ${open}`);
    const end = out.indexOf('}', start);
    out = out.slice(0, start) + out.slice(end + 1);
  }
  return out;
}

describe('the token file', () => {
  const css = readFileSync(join(ROOT, GLOBALS), 'utf8');
  const light = tokens(css, ':root');
  const dark = tokens(css, ":root[data-theme='dark']");
  it('has literal colours only inside the token blocks', () => {
    // comments may mention a colour; rules may not
    const rules = withoutTokenBlocks(css).replace(/\/\*[\s\S]*?\*\//g, '');
    expect(rules.match(LITERAL_COLOUR) ?? []).toEqual([]);
  });
  it('the no-JavaScript dark fallback equals the dark block', () => {
    const fallback = tokens(css, ':root:not([data-theme])');
    expect([...fallback.entries()]).toEqual([...dark.entries()]);
    expect(css).toMatch(
      /@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme\]\) \{/,
    );
  });
  it('defines every colour token for both themes', () => {
    const colour = (m: Map<string, string>) =>
      [...m.keys()].filter((k) =>
        /^--cl-(surface|strip|ink|line|arm|data|cat|bor|status)-/.test(k),
      );
    expect(colour(light).length).toBeGreaterThan(30);
    expect(colour(dark).sort()).toEqual(
      colour(light)
        .filter((k) => !['--cl-on-fill-dark', '--cl-on-fill-light'].includes(k))
        .sort(),
    );
  });
  it('maps the tokens to Tailwind utilities, with the default palette removed', () => {
    expect(css).toMatch(/@theme inline \{\s*--color-\*: initial;/);
    for (const m of css.matchAll(/--[a-z-]+: var\((--cl-[a-z0-9-]+)\)/g))
      expect(light.has(m[1]!), m[1]).toBe(true);
  });
  it('the KM curve colours stand at least 3:1 on the panel and the reading box, differ from each other and from the arms, and their washes match them', () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ratio = (a: string, b: string) =>
      (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    for (const m of [light, dark]) {
      const cats = [1, 2, 3, 4].map((i) => m.get(`--cl-cat-${i}`)!);
      expect(new Set(cats).size).toBe(4);
      for (const c of cats) {
        expect(c).toMatch(/^#[0-9a-f]{6}$/);
        // the panel (curves, legend, risk table) and the raised reading box of the crosshair
        expect(ratio(c, m.get('--cl-surface-panel')!)).toBeGreaterThanOrEqual(3);
        expect(ratio(c, m.get('--cl-surface-raised')!)).toBeGreaterThanOrEqual(3);
        expect([m.get('--cl-arm-exp'), m.get('--cl-arm-ctl')]).not.toContain(c);
      }
      cats.forEach((c, i) => {
        const rgb = [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)).join(', ');
        expect(m.get(`--cl-cat-${i + 1}-wash`)).toMatch(new RegExp(`^rgba\\(${rgb}, 0\\.1`));
      });
    }
  });
});
