// Writes the site's @font-face rules (src/app/fonts.css) from the upstream IBM Plex CSS in
// public/fonts/. Run after changing the vendored fonts; scripts/tests/fonts.test.ts fails while
// the committed file is out of date.
import { writeFileSync } from 'node:fs';
import { LATIN_OUT, latinCss } from './lib/font-css.ts';

const latin = latinCss();
writeFileSync(LATIN_OUT, latin.css);
console.log(`build-font-css: ${latin.files.length} faces`);
