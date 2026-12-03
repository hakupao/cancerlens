/**
 * Two checks over the module graph dependency-cruiser builds (its `output.modules`); pure, the
 * caller runs the cruise.
 *
 * - `closureProblems`: the import closure of the generation entry points (the pipeline and the
 *   worker the site runs it in) stays inside the files the determinism lint covers
 *   (scripts/lib/pipeline-lint.ts `pipelineDeterminismConfig`), apart from an explicit allow-list
 *   of files, each with its reason. A helper imported from outside that scope would run in the
 *   generation path unlinted, so it turns the check red. Type-only imports count too: one edit
 *   turns them into value imports.
 * - `graphProblems`: the graph the cycle rule runs on covers what it must (the workers, the .tsx
 *   components, the scripts) and has no cycle. The cycles are found here (strongly connected
 *   components of the import edges), not read from dependency-cruiser's `circular` flag, so the
 *   check still works if the `no-circular` rule is taken out of the configuration.
 */

export interface Dep {
  resolved: string;
  dependencyTypes: readonly string[];
  circular?: boolean;
}
export interface ModuleLike {
  source: string;
  dependencies: readonly Dep[];
  coreModule?: boolean;
  couldNotResolve?: boolean;
}

/** Every module reachable from `entries` (entries included), sorted. */
export function closure(modules: readonly ModuleLike[], entries: readonly string[]): string[] {
  const bySource = new Map(modules.map((m) => [m.source, m]));
  const seen = new Set<string>();
  const todo = [...entries];
  while (todo.length > 0) {
    const s = todo.pop()!;
    if (seen.has(s)) continue;
    seen.add(s);
    for (const d of bySource.get(s)?.dependencies ?? []) todo.push(d.resolved);
  }
  return [...seen].sort();
}

/** Files of the closure that are allowed outside the linted scope, by exact path or pattern. */
export interface AllowEntry {
  /** an exact path, or a RegExp source when it starts with `^` */
  path: string;
  reason: string;
}

export function closureProblems(
  files: readonly string[],
  entries: readonly string[],
  isLinted: (file: string) => boolean,
  allow: readonly AllowEntry[],
): {
  inspected: { entries: number; files: number; linted: number; allowed: number };
  problems: string[];
} {
  const problems: string[] = [];
  let linted = 0;
  let allowed = 0;
  for (const e of entries)
    if (!files.includes(e)) problems.push(`entry point ${e} is not in the module graph`);
  for (const f of files) {
    if (isLinted(f)) {
      linted += 1;
      continue;
    }
    const a = allow.find((x) =>
      x.path.startsWith('^') ? new RegExp(x.path).test(f) : x.path === f,
    );
    if (a) {
      allowed += 1;
      continue;
    }
    problems.push(
      `${f} is imported by the generation path (${entries.join(', ')}) but is outside the determinism lint scope and not on the allow-list`,
    );
  }
  if (files.length === 0) problems.push('the closure is empty: the entry points were not found');
  if (linted === 0)
    problems.push('no file of the closure is in the lint scope: the scope was not read');
  return { inspected: { entries: entries.length, files: files.length, linted, allowed }, problems };
}

/** Every import cycle, as the modules of one strongly connected component (sorted; a module
 * that imports itself is a cycle of one). Tarjan's algorithm, iterative. */
export function cycles(modules: readonly ModuleLike[]): string[][] {
  const edges = new Map(modules.map((m) => [m.source, m.dependencies.map((d) => d.resolved)]));
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const on = new Set<string>();
  const out: string[][] = [];
  let next = 0;
  for (const root of [...edges.keys()].sort()) {
    if (index.has(root)) continue;
    const work: [string, number][] = [[root, 0]];
    index.set(root, next);
    low.set(root, next);
    next += 1;
    stack.push(root);
    on.add(root);
    while (work.length > 0) {
      const top = work[work.length - 1]!;
      const [v, i] = top;
      const targets = (edges.get(v) ?? []).filter((t) => edges.has(t));
      if (i < targets.length) {
        top[1] = i + 1;
        const w = targets[i]!;
        if (!index.has(w)) {
          index.set(w, next);
          low.set(w, next);
          next += 1;
          stack.push(w);
          on.add(w);
          work.push([w, 0]);
        } else if (on.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
        continue;
      }
      work.pop();
      if (work.length > 0) {
        const u = work[work.length - 1]![0];
        low.set(u, Math.min(low.get(u)!, low.get(v)!));
      }
      if (low.get(v) === index.get(v)) {
        const scc: string[] = [];
        let w: string;
        do {
          w = stack.pop()!;
          on.delete(w);
          scc.push(w);
        } while (w !== v);
        if (scc.length > 1 || (edges.get(v) ?? []).includes(v)) out.push(scc.sort());
      }
    }
  }
  return out.sort((a, b) => a[0]!.localeCompare(b[0]!));
}

export interface GraphNeeds {
  /** files that must be in the graph (the workers) */
  files: readonly string[];
  /** path prefixes that must each have at least one module (src/, scripts/) */
  prefixes: readonly string[];
  /** extensions that must each have at least one module (.ts, .tsx) */
  extensions: readonly string[];
}

export function graphProblems(
  modules: readonly ModuleLike[],
  needs: GraphNeeds,
): {
  inspected: { modules: number; edges: number; byExtension: Record<string, number> };
  problems: string[];
} {
  const problems: string[] = [];
  const own = modules.filter((m) => !m.coreModule && !m.source.includes('node_modules/'));
  const byExtension: Record<string, number> = {};
  for (const m of own) {
    const ext = /\.[a-z]+$/.exec(m.source)?.[0] ?? '(none)';
    byExtension[ext] = (byExtension[ext] ?? 0) + 1;
  }
  for (const f of needs.files)
    if (!own.some((m) => m.source === f))
      problems.push(`${f} is not in the graph: a cycle through it would not be seen`);
  for (const p of needs.prefixes)
    if (!own.some((m) => m.source.startsWith(p)))
      problems.push(`no module under ${p} in the graph`);
  for (const e of needs.extensions)
    if (!byExtension[e]) problems.push(`no ${e} module in the graph`);
  let edges = 0;
  for (const m of own) edges += m.dependencies.length;
  for (const c of cycles(own)) problems.push(`cycle: ${c.join(' -> ')}`);
  return { inspected: { modules: own.length, edges, byExtension }, problems };
}
