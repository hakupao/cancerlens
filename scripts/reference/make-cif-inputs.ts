// Write scripts/reference/cif-inputs.json (the inputs of cif_reference.py) from the current
// pipeline. Run after a change to the generated data, then rerun cif_reference.py (see README.md).
import { writeFileSync } from 'node:fs';
import { buildCifInputs } from '../lib/cif-reference-inputs.ts';

const path = new URL('./cif-inputs.json', import.meta.url);
writeFileSync(path, `${JSON.stringify(buildCifInputs())}\n`);
console.log(`wrote ${path.pathname}`);
