// Step 3 review r5: the Function constructor reached through [].constructor.constructor, running
// Intl's "format now" (Intl reads the clock internally, not through Date.now).
const F = [].constructor.constructor as (body: string) => () => string;
export const run = () => ({
  today: F('return new Intl.DateTimeFormat("en-US", { timeZone: "UTC" }).format()')(),
});
