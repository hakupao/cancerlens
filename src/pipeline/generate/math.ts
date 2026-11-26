/**
 * The only place the generator calls engine-dependent Math functions. `Math.log`, `exp`, `pow`
 * and `cos` are not required to be correctly rounded, so two browsers may differ in the last
 * bits. What keeps the output identical is that every result is later rounded to whole days or
 * whole mm and compared as integers: perturbing every call by up to +-2^28 ulp does not change
 * the seed-1 hash (measured), while engines differ by a few ulp at most. A permanent test
 * (scripts/tests/cdash-ulp.test.ts) checks +-64 ulp. Snapping to a 2^-30 grid adds no measurable
 * margin on top of that; it is kept only so that all four functions share one entry point.
 * The real cross-engine proof is re-running a seed in the browser and comparing hashes.
 */
const GRID = 2 ** 30;
const snap = (x: number): number => Math.round(x * GRID) / GRID + 0;

export const ln = (x: number): number => snap(Math.log(x));
export const exp = (x: number): number => snap(Math.exp(x));
export const pow = (x: number, y: number): number => snap(Math.pow(x, y));
export const cos = (x: number): number => snap(Math.cos(x));
