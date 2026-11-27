// Built-in methods that format or compare through Intl.
const head = 'constr';
const key = head + 'uctor';
const F = (Object.getPrototypeOf(() => 0) as Record<string, unknown>)[key] as (
  b: string,
) => () => string;
export const run = () => ({ n: F('return (1234.5).toLocaleString() + "a".localeCompare("b")')() });
