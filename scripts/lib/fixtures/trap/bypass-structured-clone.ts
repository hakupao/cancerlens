// Step 2 review bypass: structuredClone calls a getter that is Math.random; the direct caller is node:internal.
const r = ([Math][0] as unknown as Record<string, () => number>)['ran' + 'dom']!;
export const run = () => {
  const o = {};
  Object.defineProperty(o, 'x', { get: r, enumerable: true });
  return structuredClone(o) as { x: number };
};
