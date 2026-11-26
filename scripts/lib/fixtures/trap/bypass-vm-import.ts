// The vm entry points themselves, imported statically (the dependency rules forbid this in
// src/pipeline, but the trap must not rely on that): a new realm's Date.now, coarsened to days.
import { runInNewContext } from 'node:vm';
import vm from 'node:vm';
export const run = () => ({
  a: Math.floor((runInNewContext('Date.now()') as number) / 864e5),
  b: Math.floor((new vm.Script('Date.now()').runInNewContext() as number) / 864e5),
});
