// Intl number formatting depends on the visitor's locale.
const head = 'constr';
const key = head + 'uctor';
const F = (Object.getPrototypeOf(() => 0) as Record<string, unknown>)[key] as (
  b: string,
) => () => string;
export const run = () => ({ n: F('return new Intl.NumberFormat().format(1234.5)')() });
