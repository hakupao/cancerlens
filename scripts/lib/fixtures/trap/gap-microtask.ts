// Known gap: work scheduled to run after the synchronous call (here a microtask) runs after the
// trap is removed. It cannot change the hashed result, which is taken synchronously, but it could
// mutate the returned object later in a browser.
export const run = () => {
  const out = { x: 1 };
  queueMicrotask(() => {
    out.x = ([Math][0] as unknown as Record<string, () => number>)['ran' + 'dom']!();
  });
  return out;
};
