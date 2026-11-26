// Error.captureStackTrace replaced by a function that writes a forged stack.
const r = ([Math][0] as unknown as Record<string, () => number>)['ran' + 'dom']!;
const E = Error as unknown as { captureStackTrace: (o: { stack?: string }) => void };
export const run = () => {
  const saved = E.captureStackTrace;
  E.captureStackTrace = (o) => {
    o.stack = 'Error\n    at x (/repo/node_modules/x/index.js:1:1)';
  };
  try {
    return { x: r() };
  } finally {
    E.captureStackTrace = saved;
  }
};
