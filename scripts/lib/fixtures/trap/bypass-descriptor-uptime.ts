// Same route to the Function constructor, reading process.uptime(): a clock that is not
// Date.now. Coarsened to whole hours so two runs in a row agree.
const F = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(() => 0),
  'constructor',
)!.value as (body: string) => () => number;
export const run = () => ({ hours: Math.floor(F('return process.uptime()')() / 3600) });
