// Write scripts/reference/inputs.json (the inputs of reference.py) from the current pipeline.
// Run after a change to the generated data, then rerun reference.py (see README.md).
import { writeFileSync } from 'node:fs';
import { buildInputs } from '../lib/reference-inputs.ts';

const path = new URL('./inputs.json', import.meta.url);
writeFileSync(path, `${JSON.stringify(buildInputs())}\n`);
console.log(`wrote ${path.pathname}`);
