import { describe, expect, it } from 'vitest';
import { closure, closureProblems, graphProblems, type ModuleLike } from './dep-closure.ts';

const dep = (resolved: string) => ({ resolved, dependencyTypes: ['local'] });
const MODULES: ModuleLike[] = [
  {
    source: 'src/pipeline/index.ts',
    dependencies: [dep('src/pipeline/run.ts'), dep('spec/sdtm.json')],
  },
  { source: 'src/pipeline/run.ts', dependencies: [] },
  { source: 'spec/sdtm.json', dependencies: [] },
  { source: 'src/ui/data/pipeline.worker.ts', dependencies: [dep('src/pipeline/index.ts')] },
  { source: 'src/ui/other.tsx', dependencies: [] },
];
const ENTRIES = ['src/pipeline/index.ts', 'src/ui/data/pipeline.worker.ts'];
const linted = (f: string) => f.startsWith('src/pipeline/');
const ALLOW = [
  { path: '^spec/[^/]+\\.json$', reason: 'data' },
  { path: 'src/ui/data/pipeline.worker.ts', reason: 'entry' },
];

describe('closure / closureProblems', () => {
  it('follows imports from the entry points only', () => {
    expect(closure(MODULES, ENTRIES)).toEqual([
      'spec/sdtm.json',
      'src/pipeline/index.ts',
      'src/pipeline/run.ts',
      'src/ui/data/pipeline.worker.ts',
    ]);
  });
  it('passes when every file is linted or allowed', () => {
    const r = closureProblems(closure(MODULES, ENTRIES), ENTRIES, linted, ALLOW);
    expect(r.problems).toEqual([]);
    expect(r.inspected).toEqual({ entries: 2, files: 4, linted: 2, allowed: 2 });
  });
  it('reports a helper from outside the lint scope that the pipeline imports', () => {
    const m = MODULES.map((x) =>
      x.source === 'src/pipeline/run.ts' ? { ...x, dependencies: [dep('src/ui/other.tsx')] } : x,
    );
    expect(closureProblems(closure(m, ENTRIES), ENTRIES, linted, ALLOW).problems).toEqual([
      'src/ui/other.tsx is imported by the generation path (src/pipeline/index.ts, src/ui/data/pipeline.worker.ts) but is outside the determinism lint scope and not on the allow-list',
    ]);
  });
  it('fails when it enumerates nothing or reads no lint scope', () => {
    expect(closureProblems([], ENTRIES, linted, ALLOW).problems).toContain(
      'the closure is empty: the entry points were not found',
    );
    expect(
      closureProblems(closure(MODULES, ENTRIES), ENTRIES, () => false, ALLOW).problems,
    ).toContain('no file of the closure is in the lint scope: the scope was not read');
  });
});

describe('graphProblems', () => {
  const NEEDS = {
    files: ['src/ui/data/pipeline.worker.ts'],
    prefixes: ['src/'],
    extensions: ['.ts', '.tsx'],
  };
  it('passes on a graph that covers the workers and .tsx and has no cycle', () => {
    const r = graphProblems(MODULES, NEEDS);
    expect(r.problems).toEqual([]);
    expect(r.inspected.modules).toBe(5);
  });
  it('reports a cycle', () => {
    // found from the edges themselves: dependency-cruiser's `circular` flag is not read
    const m = [
      ...MODULES,
      { source: 'src/ui/a.ts', dependencies: [dep('src/ui/b.ts')] },
      { source: 'src/ui/b.ts', dependencies: [dep('src/ui/c.ts')] },
      { source: 'src/ui/c.ts', dependencies: [dep('src/ui/a.ts')] },
      { source: 'src/ui/self.ts', dependencies: [dep('src/ui/self.ts')] },
    ];
    expect(graphProblems(m, NEEDS).problems).toEqual([
      'cycle: src/ui/a.ts -> src/ui/b.ts -> src/ui/c.ts',
      'cycle: src/ui/self.ts',
    ]);
  });
  it('reports a graph that misses the worker or every .tsx', () => {
    const m = MODULES.filter((x) => !x.source.endsWith('.tsx') && !x.source.includes('worker'));
    expect(graphProblems(m, NEEDS).problems).toEqual([
      'src/ui/data/pipeline.worker.ts is not in the graph: a cycle through it would not be seen',
      'no .tsx module in the graph',
    ]);
  });
});
