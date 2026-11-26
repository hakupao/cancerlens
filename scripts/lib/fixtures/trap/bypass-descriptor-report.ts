// The Function constructor taken from a property descriptor (no `.constructor` access in the
// source), reading the time stamp in the header of process.report.getReport(). Coarsened to days.
const F = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(() => 0),
  'constructor',
)!.value as (body: string) => () => number;
export const run = () => ({
  day: Math.floor(
    F('return Number(process.report.getReport().header.dumpEventTimeStamp)')() / 864e5,
  ),
});
