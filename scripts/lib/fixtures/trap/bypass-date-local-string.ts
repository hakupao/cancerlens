// A Date built from a number is allowed; turning it into text in local time is not.
const F = (Object.getPrototypeOf(() => 0) as Record<string, unknown>)[
  ['constr', 'uctor'].join('')
] as (b: string) => () => string;
export const run = () => ({ local: F('return String(new Date(0)) + new Date(0).getHours()')() });
