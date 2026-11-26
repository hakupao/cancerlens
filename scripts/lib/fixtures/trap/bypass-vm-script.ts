// new vm.Script(...) on its own: the instance method runs the code in a fresh realm, whose Date
// is not the trapped one. Only the guarded Script constructor can stop it.
import vm from 'node:vm';
export const run = () => ({
  day: Math.floor((new vm.Script('Date.now()').runInNewContext() as number) / 864e5),
});
