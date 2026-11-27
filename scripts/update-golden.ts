// Rewrite spec/golden/cdash.json, sdtm.json and adam.json (the published seed) from the current code. Run only
// when a change to the generated data is intended, and say why in the commit message.
import { writeFileSync } from 'node:fs';
import {
  ADAM_GOLDEN_PATH,
  currentAdamGolden,
  currentGolden,
  currentSdtmGolden,
  GOLDEN_PATH,
  SDTM_GOLDEN_PATH,
} from './lib/golden.ts';

const g = currentGolden();
writeFileSync(GOLDEN_PATH, `${JSON.stringify(g, null, 2)}\n`);
console.log(`golden: CDASH seed ${g.seed} sha256 ${g.sha256}`);
const s = currentSdtmGolden();
writeFileSync(SDTM_GOLDEN_PATH, `${JSON.stringify(s, null, 2)}\n`);
console.log(`golden: SDTM seed ${s.seed} sha256 ${s.sha256}`);
const a = currentAdamGolden();
writeFileSync(ADAM_GOLDEN_PATH, `${JSON.stringify(a, null, 2)}\n`);
console.log(`golden: ADaM seed ${a.seed} sha256 ${a.sha256}`);
