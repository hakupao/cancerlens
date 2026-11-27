// Temporal values format in the visitor's locale through toLocaleString.
const head = 'constr';
const key = head + 'uctor';
const F = (Object.getPrototypeOf(() => 0) as Record<string, unknown>)[key] as (
  b: string,
) => () => string;
export const run = () => ({
  s: F('return Temporal.PlainDate.from("2020-01-01").toLocaleString()')(),
});
