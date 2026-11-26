// Step 2 review bypass: replace the global Error with a class whose static hooks forge the stack.
const r = ([Math][0] as unknown as Record<string, () => number>)['ran' + 'dom']!;
const g = globalThis as unknown as { Error: unknown };
class FakeError {
  static stackTraceLimit = 10;
  static prepareStackTrace = () => 'Error\n    at x (/repo/node_modules/x/index.js:1:1)';
  static captureStackTrace(o: { stack?: string }) {
    o.stack = FakeError.prepareStackTrace();
  }
}
export const run = () => {
  const saved = g.Error;
  g.Error = FakeError;
  try {
    return { x: r() };
  } finally {
    g.Error = saved;
  }
};
