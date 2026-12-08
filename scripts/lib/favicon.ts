import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

/**
 * The site icon: a dark rounded square with three light diagonal stripes, in the colours of the
 * top strip (`--cl-surface-strip`, `--cl-strip-ink-1`, light theme). One drawing, written twice:
 * src/app/icon.svg (the `<link rel="icon">` of every page) and src/app/favicon.ico (16, 32 and
 * 48 px; at 16 px a simpler two-stripe drawing), the file browsers ask for at /favicon.ico on
 * their own. On a dark tab bar the dark square disappears: there the SVG swaps the two colours
 * (`prefers-color-scheme: dark`, the browser's scheme); the .ico has one look. Both are generated here by scripts/build-favicon.ts; scripts/tests/favicon.test.ts
 * fails while a committed file is out of date.
 */
export const SVG_OUT = fileURLToPath(new URL('../../src/app/icon.svg', import.meta.url));
export const ICO_OUT = fileURLToPath(new URL('../../src/app/favicon.ico', import.meta.url));
const GLOBALS = fileURLToPath(new URL('../../src/app/globals.css', import.meta.url));

/** The drawing, on a 32 × 32 grid. */
const VIEW = 32;
const RADIUS = 3;
const STROKE = 3;
/** Stripes as [x1, y1, x2, y2], drawn with square ends. */
const STRIPES = [
  [6, 26, 26, 6],
  [6, 18, 18, 6],
  [14, 26, 26, 14],
] as const;
/** At 16 px three 1.5 px stripes blur into a grid: the small icon keeps the two short stripes,
 * drawn thicker (2.5 px), and drops the long one between them. */
const SMALL = { stripes: [STRIPES[1], STRIPES[2]], stroke: 5 } as const;
const FULL = { stripes: STRIPES, stroke: STROKE } as const;
type Drawing = { stripes: readonly (readonly [number, number, number, number])[]; stroke: number };
export const ICO_SIZES = [16, 32, 48] as const;

/** The colours, read from the light theme's tokens. */
export function iconColours(): { fill: string; ink: string } {
  const css = readFileSync(GLOBALS, 'utf8');
  const root = css.slice(css.indexOf(':root {'), css.indexOf('\n}', css.indexOf(':root {')));
  const token = (name: string) => {
    const m = new RegExp(`--cl-${name}:\\s*(#[0-9a-f]{6});`).exec(root);
    if (!m) throw new Error(`token missing: ${name}`);
    return m[1]!;
  };
  return { fill: token('surface-strip'), ink: token('strip-ink-1') };
}

export function iconSvg(): string {
  const { fill, ink } = iconColours();
  const d = STRIPES.map((s) => `M${s.join(' ')}`).join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW} ${VIEW}">` +
    `<style>@media (prefers-color-scheme:dark){rect{fill:${ink}}path{stroke:${fill}}}</style>` +
    `<rect width="${VIEW}" height="${VIEW}" rx="${RADIUS}" fill="${fill}"/>` +
    `<path d="${d}" stroke="${ink}" stroke-width="${STROKE}" stroke-linecap="square"/></svg>\n`
  );
}

/** Whether a point of the 32-grid is inside the rounded square. */
function inSquare(x: number, y: number): boolean {
  if (x < 0 || y < 0 || x > VIEW || y > VIEW) return false;
  const cx = Math.min(Math.max(x, RADIUS), VIEW - RADIUS);
  const cy = Math.min(Math.max(y, RADIUS), VIEW - RADIUS);
  return (x - cx) ** 2 + (y - cy) ** 2 <= RADIUS ** 2;
}

/** Whether a point is on a stripe: a rectangle `stroke` wide around the segment, extended by half
 * the width past each end (a square line cap). */
function onStripe(x: number, y: number, { stripes, stroke }: Drawing): boolean {
  return stripes.some(([x1, y1, x2, y2]) => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const [ux, uy] = [(x2 - x1) / len, (y2 - y1) / len];
    const along = (x - x1) * ux + (y - y1) * uy;
    const across = Math.abs(-(x - x1) * uy + (y - y1) * ux);
    return across <= stroke / 2 && along >= -stroke / 2 && along <= len + stroke / 2;
  });
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The icon as RGBA pixels, `size` × `size`, each pixel the average of 8 × 8 samples (16 px and
 * below: the small drawing). */
export function iconPixels(size: number): Uint8Array {
  const drawing: Drawing = size <= 16 ? SMALL : FULL;
  const { fill, ink } = iconColours();
  const [f, k] = [rgb(fill), rgb(ink)];
  const N = 8;
  const px = new Uint8Array(size * size * 4);
  for (let py = 0; py < size; py++)
    for (let pxl = 0; pxl < size; pxl++) {
      let a = 0;
      const sum = [0, 0, 0];
      for (let sy = 0; sy < N; sy++)
        for (let sx = 0; sx < N; sx++) {
          const x = ((pxl + (sx + 0.5) / N) * VIEW) / size;
          const y = ((py + (sy + 0.5) / N) * VIEW) / size;
          if (!inSquare(x, y)) continue;
          const c = onStripe(x, y, drawing) ? k : f;
          a++;
          for (let j = 0; j < 3; j++) sum[j]! += c[j]!;
        }
      const o = (py * size + pxl) * 4;
      if (a === 0) continue;
      for (let j = 0; j < 3; j++) px[o + j] = Math.round(sum[j]! / a);
      px[o + 3] = Math.round((255 * a) / (N * N));
    }
  return px;
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** A PNG of RGBA pixels (no filter, zlib level 9). */
export function png(size: number, px: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8 bits, RGBA, deflate, no filter method, no interlace
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++)
    raw.set(px.subarray(y * size * 4, (y + 1) * size * 4), y * (size * 4 + 1) + 1);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

/** The .ico file: one PNG image per size. */
export function iconIco(): Buffer {
  const images = ICO_SIZES.map((s) => png(s, iconPixels(s)));
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2); // icon
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach((img, i) => {
    const e = 6 + 16 * i;
    const s = ICO_SIZES[i]!;
    head.writeUInt8(s, e);
    head.writeUInt8(s, e + 1);
    head.writeUInt16LE(1, e + 4); // colour planes
    head.writeUInt16LE(32, e + 6); // bits per pixel
    head.writeUInt32LE(img.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += img.length;
  });
  return Buffer.concat([head, ...images]);
}
