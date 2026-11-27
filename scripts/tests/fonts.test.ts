import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FONTS_DIR, LATIN_OUT, latinCss } from '../lib/font-css.ts';

/** The vendored IBM Plex files (public/fonts/README.md) and the @font-face rules built from
 * them by scripts/build-font-css.ts. */
describe('self-hosted fonts', () => {
  it('the committed @font-face file is up to date (run node scripts/build-font-css.ts)', () => {
    expect(readFileSync(LATIN_OUT, 'utf8')).toBe(latinCss().css);
  });
  it('every rule points at a vendored file, every vendored file has a rule', () => {
    const used = new Set(latinCss().files);
    const present = readdirSync(FONTS_DIR, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.woff2'))
      .map((e) => `${e.parentPath.slice(FONTS_DIR.length).replace(/\/$/, '')}/${e.name}`);
    expect([...used].sort()).toEqual(present.sort());
    for (const f of used) expect(existsSync(`${FONTS_DIR}${f}`)).toBe(true);
  });
  it('only IBM Plex Sans 400/500/600 and IBM Plex Mono 400/500 are shipped', () => {
    const css = latinCss().css;
    const families = [...new Set([...css.matchAll(/font-family: '([^']+)'/g)].map((m) => m[1]))];
    expect(families.sort()).toEqual(['IBM Plex Mono', 'IBM Plex Sans']);
    const weights = (family: string) =>
      [
        ...new Set(
          [
            ...css.matchAll(
              new RegExp(`'${family}';\\s*font-style: normal;\\s*font-weight: (\\d+)`, 'g'),
            ),
          ].map((m) => m[1]),
        ),
      ].sort();
    expect(weights('IBM Plex Sans')).toEqual(['400', '500', '600']);
    expect(weights('IBM Plex Mono')).toEqual(['400', '500']);
  });
  it('the licence ships next to the fonts and names the reserved font name', () => {
    const text = readFileSync(`${FONTS_DIR}LICENSE.txt`, 'utf8');
    expect(text).toMatch(/Copyright © 2017 IBM Corp\. with Reserved Font Name "Plex"/);
    expect(text).toMatch(/SIL OPEN FONT LICENSE Version 1\.1/);
  });
  it('no rule loads from another site or from a local copy', () => {
    const css = latinCss().css;
    expect(css).not.toMatch(/url\((?!'\/fonts\/)/);
    expect(css).not.toMatch(/local\(/);
  });
});
