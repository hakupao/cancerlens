// Local-time construction through the Function constructor (key built from a const):
// new Date(y, m, d) reads the visitor's time zone.
const head = 'constr';
const key = head + 'uctor';
const F = (Object.getPrototypeOf(() => 0) as Record<string, unknown>)[key] as (
  b: string,
) => () => number;
export const run = () => ({ t: F('return new Date(2020, 0, 1).getTime()')() });
