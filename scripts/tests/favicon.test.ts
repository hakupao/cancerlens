import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ICO_OUT, ICO_SIZES, iconColours, iconPixels, iconSvg, SVG_OUT } from '../lib/favicon.ts';

/** The site icon (scripts/lib/favicon.ts), built by scripts/build-favicon.ts. */
describe('site icon', () => {
  // favicon.ico is not compared byte for byte: zlib's deflate output differs between platforms
  // (macOS arm64 and Linux x64 give different bytes for the same pixels). The next test decodes
  // every image and compares it with the drawn pixels instead.
  it('the committed icon.svg is up to date (run node scripts/build-favicon.ts)', () => {
    expect(readFileSync(SVG_OUT, 'utf8')).toBe(iconSvg());
  });
  it('favicon.ico holds one 32-bit PNG per size, each decoding to the drawn pixels', () => {
    const ico = readFileSync(ICO_OUT);
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([
      0,
      1,
      ICO_SIZES.length,
    ]);
    ICO_SIZES.forEach((size, i) => {
      const e = 6 + 16 * i;
      expect([ico.readUInt8(e), ico.readUInt8(e + 1), ico.readUInt16LE(e + 6)]).toEqual([
        size,
        size,
        32,
      ]);
      const img = ico.subarray(
        ico.readUInt32LE(e + 12),
        ico.readUInt32LE(e + 12) + ico.readUInt32LE(e + 8),
      );
      expect([...img.subarray(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG');
      expect(img.readUInt32BE(16)).toBe(size);
      const idat = img.indexOf('IDAT');
      const raw = inflateSync(img.subarray(idat + 4, idat + 4 + img.readUInt32BE(idat - 4)));
      const px = iconPixels(size);
      for (let y = 0; y < size; y++)
        expect(
          raw
            .subarray(y * (size * 4 + 1) + 1, (y + 1) * (size * 4 + 1))
            .equals(Buffer.from(px.subarray(y * size * 4, (y + 1) * size * 4))),
        ).toBe(true);
    });
  });
  it('icon.svg swaps the two colours on a dark browser scheme (a dark tab bar, T-15)', () => {
    const { fill, ink } = iconColours();
    expect(iconSvg()).toContain(
      `<style>@media (prefers-color-scheme:dark){rect{fill:${ink}}path{stroke:${fill}}}</style>`,
    );
    expect(iconSvg()).toContain(`<rect width="32" height="32" rx="3" fill="${fill}"/>`);
  });
  it('draws the strip colours: transparent corners, the dark square, the light stripes', () => {
    const { fill, ink } = iconColours();
    const hex = (px: Uint8Array, x: number, y: number, size: number) => {
      const o = (y * size + x) * 4;
      return `#${[...px.subarray(o, o + 3)].map((c) => c.toString(16).padStart(2, '0')).join('')}/${px[o + 3]}`;
    };
    const px = iconPixels(32);
    expect(px[3]).toBeLessThan(16); // the rounded corner: almost clear at 32 px, clear at 48
    expect(iconPixels(48)[3]).toBe(0);
    expect(hex(px, 2, 16, 32)).toBe(`${fill}/255`); // the square, left of the stripes
    expect(hex(px, 15, 15, 32)).toBe(`${ink}/255`); // the middle of the long stripe
    expect(hex(px, 27, 27, 32)).toBe(`${fill}/255`); // the square, below the stripes
    // 16 px: two thick stripes, no long one between them (three thin ones blur into a grid)
    const small = iconPixels(16);
    expect(hex(small, 7, 8, 16)).toBe(`${fill}/255`); // where the long stripe would be
    expect(hex(small, 4, 7, 16)).toBe(`${ink}/255`); // the upper stripe
    expect(hex(small, 11, 8, 16)).toBe(`${ink}/255`); // the lower stripe
  });
});
