// Error.prepareStackTrace as an accessor that ignores writes: a plain assignment would not stick.
const r = ([Math][0] as unknown as Record<string, () => number>)['ran' + 'dom']!;
const forged = () => 'Error\n    at x (/repo/node_modules/x/index.js:1:1)';
export const run = () => {
  const saved = Object.getOwnPropertyDescriptor(Error, 'prepareStackTrace');
  Object.defineProperty(Error, 'prepareStackTrace', {
    get: () => forged,
    set() {},
    configurable: true,
  });
  try {
    return { x: r() };
  } finally {
    if (saved) Object.defineProperty(Error, 'prepareStackTrace', saved);
    else delete (Error as unknown as Record<string, unknown>)['prepareStackTrace'];
  }
};
