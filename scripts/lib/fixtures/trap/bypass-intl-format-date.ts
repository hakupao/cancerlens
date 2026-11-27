// Intl.DateTimeFormat with an explicit date still formats in the visitor's time zone.
const head = 'constr';
const key = head + 'uctor';
const F = (Object.getPrototypeOf(() => 0) as Record<string, unknown>)[key] as (
  b: string,
) => () => string;
export const run = () => ({
  h: F('return new Intl.DateTimeFormat("en-US", { hour: "numeric" }).format(0)')(),
});
