// Write scripts/reference/page-inputs.json (the inputs of page_reference.py) from the current
// pipeline. Run after a change to the generated data, then rerun page_reference.py (README.md).
import { writeFileSync } from 'node:fs';
import { buildPageInputs } from '../lib/page-reference-inputs.ts';

const path = new URL('./page-inputs.json', import.meta.url);
writeFileSync(path, `${JSON.stringify(buildPageInputs())}\n`);
console.log(`wrote ${path.pathname}`);
