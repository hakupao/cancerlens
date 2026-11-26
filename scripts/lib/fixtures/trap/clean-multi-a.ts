// Clean two-file module: a static import of b, top-level code in both. Must pass the trap.
import { lcg, TABLE } from './clean-multi-b.ts';
const START = TABLE.length;
export const run = () => ({ xs: [lcg(START), lcg(START + 1)], t: TABLE });
