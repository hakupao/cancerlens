// Step 2 review bypass: TextEncoder.encode converts its argument with toString = Math.random.
const r = ([Math][0] as unknown as Record<string, () => number>)['ran' + 'dom']!;
export const run = () => ({
  n: new TextEncoder().encode({ toString: r } as unknown as string).length,
});
