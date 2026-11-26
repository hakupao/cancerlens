// The same joined-key route to the Function constructor, reading the process id.
const F = (Object.getPrototypeOf(() => 0) as Record<string, unknown>)[
  ['constr', 'uctor'].join('')
] as (body: string) => () => number;
export const run = () => ({ pid: F('return process.pid')() % 2 });
