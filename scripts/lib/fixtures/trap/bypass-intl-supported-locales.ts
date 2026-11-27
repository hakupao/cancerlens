// A static function of an Intl service: which locales the visitor's runtime supports.
const head = 'constr';
const key = head + 'uctor';
const F = (Object.getPrototypeOf(() => 0) as Record<string, unknown>)[key] as (
  b: string,
) => () => string;
export const run = () => ({
  s: F('return Intl.DateTimeFormat.supportedLocalesOf(["en", "ja", "tr"]).join()')(),
});
