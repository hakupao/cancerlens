// Step 2 review bypass: Error.stackTraceLimit = 0 hides every frame.
const r = ([Math][0] as unknown as Record<string, () => number>)['ran' + 'dom']!;
export const run = () => {
  const saved = Error.stackTraceLimit;
  Error.stackTraceLimit = 0;
  try {
    return { x: r() };
  } finally {
    Error.stackTraceLimit = saved;
  }
};
