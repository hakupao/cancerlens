// Sequential seed scan against spec/seed-targets.json (docs/study-design.md §6).
// Usage: node scripts/scan-seeds.ts [--from <first seed>] --to <last seed> [--out <file>]
// --from defaults to the spec's scan.start (the published selection scan); --to is required.
// Without --out the record goes to stdout.
// Exit code 0: a seed was selected; 2: bad arguments; 3: the scan stopped at an ambiguous seed;
// 4: no seed in the range passed.
import { writeFileSync } from 'node:fs';
import { formatRecord, parseScanArgs, scanSeeds } from './lib/seed-scan.ts';

const args = parseScanArgs(process.argv.slice(2));
if ('error' in args) {
  console.error(
    `${args.error}\nusage: node scripts/scan-seeds.ts [--from <first seed>] --to <last seed> [--out <file>]`,
  );
  process.exit(2);
}
const record = scanSeeds(args.from, args.to);
const text = formatRecord(record);
if (args.out) writeFileSync(args.out, text);
else process.stdout.write(text);
console.error(
  `${record.outcome}: ${record.seed ?? '-'} after ${record.tried} seed(s) from ${record.from}`,
);
process.exit(record.outcome === 'selected' ? 0 : record.outcome === 'ambiguous' ? 3 : 4);
