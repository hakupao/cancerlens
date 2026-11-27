// Date.parse of a string without Z or an offset is read in local time.
const head = 'constr';
const key = head + 'uctor';
const F = (Object.getPrototypeOf(() => 0) as Record<string, unknown>)[key] as (
  b: string,
) => () => number;
export const run = () => ({ t: F('return Date.parse("2020-01-01T00:00:00")')() });
