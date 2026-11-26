// Rewrite spec/golden/cdash-seed1.json from the current generator. Run only when a change to the
// generated data is intended, and say why in the commit message.
import { writeFileSync } from 'node:fs';
import { currentGolden, GOLDEN_PATH } from './lib/golden.ts';

const g = currentGolden();
writeFileSync(GOLDEN_PATH, `${JSON.stringify(g, null, 2)}\n`);
console.log(`golden: seed ${g.seed} sha256 ${g.sha256}`);
