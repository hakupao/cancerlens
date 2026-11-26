// spec/ is data. pipeline and engine may import its .json files, so no code may live there.
import { fileURLToPath } from 'node:url';
import { findNonDataFiles } from './lib/spec-data-only.ts';

const dir = fileURLToPath(new URL('../spec', import.meta.url));
const bad = findNonDataFiles(dir);
if (bad.length > 0) {
  console.error(`verify-spec-data-only: ${bad.length} non-data file(s) under spec/`);
  for (const f of bad) console.error(`  spec/${f}`);
  process.exit(1);
}
console.log('verify-spec-data-only: OK');
