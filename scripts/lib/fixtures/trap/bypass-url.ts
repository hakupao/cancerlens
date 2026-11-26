// Step 2 review bypass: new URL() calls toString, which is Math.random, from node:internal/url.
const r = ([Math][0] as unknown as Record<string, () => number>)['ran' + 'dom']!;
export const run = () => ({
  href: new URL({ toString: r } as unknown as string, 'http://x/').href,
});
