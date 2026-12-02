// Write scripts/reference/response-inputs.json (the inputs of response_reference.py) from the
// current pipeline. Run after a change to the generated data, then rerun response_reference.py.
import { writeFileSync } from 'node:fs';
import { buildResponseInputs } from '../lib/response-reference-inputs.ts';

const path = new URL('./response-inputs.json', import.meta.url);
writeFileSync(path, `${JSON.stringify(await buildResponseInputs())}\n`);
console.log(`wrote ${path.pathname}`);
