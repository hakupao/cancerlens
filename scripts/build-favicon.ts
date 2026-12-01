// Writes the site icon (src/app/icon.svg and src/app/favicon.ico) from scripts/lib/favicon.ts.
// Run after changing the drawing or the strip colours; scripts/tests/favicon.test.ts fails while
// a committed file is out of date.
import { writeFileSync } from 'node:fs';
import { ICO_OUT, iconIco, iconSvg, SVG_OUT } from './lib/favicon.ts';

writeFileSync(SVG_OUT, iconSvg());
const ico = iconIco();
writeFileSync(ICO_OUT, ico);
console.log(`build-favicon: icon.svg, favicon.ico (${ico.length} bytes)`);
