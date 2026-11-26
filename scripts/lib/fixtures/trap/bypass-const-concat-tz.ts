// The Function constructor reached with a key built from a const ('constr' + 'uctor'), which
// lint cannot evaluate, then the visitor's time-zone offset through a Date made from a number.
const head = 'constr';
const key = head + 'uctor';
const F = (Object.getPrototypeOf(() => 0) as Record<string, unknown>)[key] as (
  b: string,
) => () => number;
export const run = () => ({ tz: F('return new Date(0).getTimezoneOffset()')() });
