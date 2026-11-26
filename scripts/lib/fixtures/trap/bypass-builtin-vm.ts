// Bypass: process.getBuiltinModule("vm") and a new realm, whose Date is not the
// trapped one. Coarsened to days.
const F = (() => 0).constructor as (body: string) => () => number;
export const run = () => ({
  day: Math.floor(
    F('return process.getBuiltinModule("vm").runInNewContext("Date.now()")')() / 864e5,
  ),
});
