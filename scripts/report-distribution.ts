// Print the CDASH distribution table (study-design §5.1 / §6 targets) for one seed as Markdown.
// Usage: node scripts/report-distribution.ts [seed]   (default: the published seed)
import { generate } from '../src/pipeline/generate/index.ts';
import { PUBLISHED_SEED } from '../src/pipeline/published.ts';
import { distribution, toMarkdown } from './lib/cdash-stats.ts';

const seed = Number(process.argv[2] ?? PUBLISHED_SEED);
const rows = distribution(generate(seed));
console.log(
  `Seed ${seed}: ${rows.filter((r) => r.pass === true).length} in range, ${rows.filter((r) => r.pass === false).length} out of range, ${rows.filter((r) => r.pass === null).length} not judged at the CDASH layer.\n`,
);
console.log(toMarkdown(rows));
