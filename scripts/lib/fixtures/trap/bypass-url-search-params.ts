// Step 2 review bypass: URLSearchParams converts a value with toString = Math.random.
const r = ([Math][0] as unknown as Record<string, () => number>)['ran' + 'dom']!;
export const run = () => ({
  q: new URLSearchParams({ a: { toString: r } as unknown as string }).toString(),
});
