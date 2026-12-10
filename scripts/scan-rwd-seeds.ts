// Sequential seed scan of the OSKELAN-RW cohort (docs/rwd-data-spec.md §11). Writes
// spec/rwd-seed-scan.json. Usage: node scripts/scan-rwd-seeds.ts --to <seed> [--from <seed>]
import { writeFileSync } from 'node:fs';
import { RWD_TARGETS } from '../src/pipeline/rwd/targets.ts';
import { formatRwdRecord, RWD_SCAN_RECORD, scanRwdSeeds } from './lib/rwd-seed-scan.ts';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
};
const from = Number(arg('from') ?? RWD_TARGETS.scan.start);
const to = Number(arg('to'));
if (!Number.isInteger(from) || !Number.isInteger(to) || to < from) {
  console.error('usage: node scripts/scan-rwd-seeds.ts --to <seed> [--from <seed>]');
  process.exit(1);
}
const r = scanRwdSeeds(from, to);
for (const s of r.seeds) console.log(s.seed, s.failed.length ? s.failed.join(' ') : 'PASS');
writeFileSync(RWD_SCAN_RECORD, formatRwdRecord(r));
console.log(`outcome ${r.outcome}, seed ${r.seed}, tried ${r.tried}`);
