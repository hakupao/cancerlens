// Rewrite spec/golden/rwd-src.json, rwd-cdm.json and rwd-anl.json (the published cohort seed)
// from the current code. Never touches the trial's golden files. Run only when a change to the
// cohort data is intended, and say why in the commit message.
import { writeFileSync } from 'node:fs';
import { currentRwd, RWD_GOLDEN_LAYERS, rwdGoldenOf, rwdGoldenPath } from './lib/rwd-golden.ts';

const data = currentRwd();
for (const layer of RWD_GOLDEN_LAYERS) {
  const g = rwdGoldenOf(data, layer);
  writeFileSync(rwdGoldenPath(layer), `${JSON.stringify(g, null, 2)}\n`);
  console.log(`golden: cohort ${layer.toUpperCase()} seed ${g.seed} sha256 ${g.sha256}`);
}
