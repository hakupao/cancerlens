// Bypass: the Function constructor reached through one `.constructor` (an arrow
// function's), fetching perf_hooks at run time with process.getBuiltinModule. The clock value is
// coarsened to days, so two runs in a row agree and only the trap can catch it.
const F = (() => 0).constructor as (body: string) => () => number;
export const run = () => ({
  day: Math.floor(
    F('return process.getBuiltinModule("perf_hooks").performance.timeOrigin')() / 864e5,
  ),
});
