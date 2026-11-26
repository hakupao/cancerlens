// Fails if en/ja/zh dictionaries differ in key set or contain empty values.
import { readFileSync } from 'node:fs';
import { checkDictionaries } from './lib/i18n-keys.ts';

const locales = ['en', 'ja', 'zh'];
const dir = new URL('../src/i18n/', import.meta.url);
const dicts = Object.fromEntries(
  locales.map((l) => [l, JSON.parse(readFileSync(new URL(`${l}.json`, dir), 'utf8')) as unknown]),
);

const problems = checkDictionaries(dicts);
if (problems.length > 0) {
  console.error(`verify-i18n-keys: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`verify-i18n-keys: OK (${locales.join(', ')})`);
