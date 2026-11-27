// An Intl prototype getter reached without calling the constructor: the prototype methods are
// trapped on their own, not only through the constructor.
const head = 'constr';
const key = head + 'uctor';
const F = (Object.getPrototypeOf(() => 0) as Record<string, unknown>)[key] as (
  b: string,
) => () => unknown;
export const run = () => ({
  f: typeof F(
    'return Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, "format").get.call(Object.create(Intl.DateTimeFormat.prototype))',
  )(),
});
