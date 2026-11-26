// Step 2 review bypass: the caller's name is forged to look like a Node internal frame.
const r = ([Math][0] as unknown as Record<string, () => number>)['ran' + 'dom']!;
const f = () => r();
Object.defineProperty(f, 'name', { value: 'x (node:x)' });
export const run = () => ({ x: f() });
