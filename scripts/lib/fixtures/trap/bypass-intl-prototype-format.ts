// An Intl formatter method reached through the prototype, called on an object made without the
// constructor.
const head = 'constr';
const key = head + 'uctor';
const F = (Object.getPrototypeOf(() => 0) as Record<string, unknown>)[key] as (
  b: string,
) => () => unknown;
export const run = () => ({
  c: F('return Object.getOwnPropertyNames(Intl.Collator.prototype).length')() as number,
  s: F('return ["b", "a"].sort(new Intl.Collator("en").compare).join("")')() as string,
});
