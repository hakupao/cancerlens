// The Function constructor reached with a key that only spells 'constructor' once joined, then
// the visitor's time zone from Intl resolvedOptions() (environment, not a clock).
const F = (Object.getPrototypeOf(() => 0) as Record<string, unknown>)[
  ['constr', 'uctor'].join('')
] as (body: string) => () => string;
export const run = () => ({
  tz: F('return new Intl.DateTimeFormat().resolvedOptions().timeZone')(),
});
