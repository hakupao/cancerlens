// Write scripts/reference/safety-inputs.json (the inputs of safety_reference.py) from the current
// pipeline. Run after a change to the generated data, then rerun safety_reference.py.
import { writeFileSync } from 'node:fs';
import { buildSafetyInputs } from '../lib/safety-reference-inputs.ts';

const path = new URL('./safety-inputs.json', import.meta.url);
writeFileSync(path, `${JSON.stringify(await buildSafetyInputs())}\n`);
console.log(`wrote ${path.pathname}`);
