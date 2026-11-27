import { judgeSeed } from '../../src/engine/index.ts';
import { runPipeline } from '../../src/pipeline/index.ts';

/** pipeline -> seed-selection judge for one seed (the determinism trap test imports it fresh). */
export const run = (seed: number) => judgeSeed(runPipeline(seed));
