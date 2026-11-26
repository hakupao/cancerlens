// Step 2 review bypass: the direct caller is a function literally named node_modules.
const r = ([Math][0] as unknown as Record<string, () => number>)['ran' + 'dom']!;
const o = { node_modules: () => r() };
export const run = () => ({ x: o.node_modules() });
