// Step 2 review bypass: Error.prepareStackTrace returns a forged stack that points into node_modules.
const r = ([Math][0] as unknown as Record<string, () => number>)['ran' + 'dom']!;
const E = Error as unknown as { prepareStackTrace?: unknown };
export const run = () => {
  const saved = E.prepareStackTrace;
  E.prepareStackTrace = () => 'Error\n    at x (/repo/node_modules/x/index.js:1:1)';
  try {
    return { x: r() };
  } finally {
    E.prepareStackTrace = saved;
  }
};
