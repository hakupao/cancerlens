import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from './en.json';
import { PAGE_MESSAGES, pickMessages, SHELL_MESSAGES } from './scopes';

/**
 * Each provider's list in `scopes.ts` is exactly what its components name (Step 33). From the
 * layout and from each page, the walk follows every import (dynamic ones too) through `src/` and
 * collects the namespaces named in `useTranslations('…')` and `requireNamespaces(…, ['…'])`. It
 * reads source text, so it sees branches no browser test reaches (an error message, a timeout).
 * It fails closed: a `useTranslations` it cannot read, or a component that reads the dictionary
 * from its root without being listed below, is an error. A listed component is also scanned for
 * the namespaces its calls name, which must lie within its declaration. A page that imports a
 * component of the shell is an error too (the layout renders those, under its own provider).
 */
const ROOT = resolve(import.meta.dirname, '../..');

/** Components that read from the root of the dictionary (`useTranslations()` with keys such as
 * `pages.${key}`, or `useMessages()` handed to a helper), with the namespaces they read. */
const ROOT_READERS: Record<string, readonly string[]> = {
  // (each is also scanned in `rootReads`: the namespaces its literals name must lie in its list)
  'src/ui/pages/PageHead.tsx': ['pages', 'intro'],
  'src/ui/shell/Strip.tsx': ['common', 'shell'],
  'src/ui/shell/ModuleNav.tsx': ['shell', 'pages'],
  'src/ui/shell/InspectorDrawer.tsx': ['inspector', 'pages'],
  // useMessages() handed to readoutLabels (results.ts names `values`) and plainMessages (`plain`)
  'src/ui/home/Readout.tsx': ['values'],
  'src/ui/pages/AnalysisPage.tsx': ['plain'],
};

function resolveImport(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('@/')) base = resolve(ROOT, 'src', spec.slice(2));
  else if (spec.startsWith('.')) base = resolve(dirname(from), spec);
  else return null; // a package
  for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`])
    if (existsSync(c) && statSync(c).isFile()) return c;
  throw new Error(`cannot resolve ${spec} from ${relative(ROOT, from)}`);
}

/** Source without comments (a comment that shows a call is not one). */
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** The namespaces of the dictionary. */
const TOP = new Set(Object.keys(en));

/** The namespaces a root reader's own text names: every string literal that starts `ns.` for a
 * namespace of the dictionary (this covers `t('ns.k')`, `` t(`ns.${k}`) `` and a ternary of keys).
 * A `t(` whose argument starts with an interpolation or is a bare variable cannot be read: error. */
function rootReads(rel: string, src: string): Set<string> {
  if (/\bt\(\s*(?:`\$\{|[A-Za-z_$][\w$]*\s*[,)])/.test(src))
    throw new Error(`${rel}: a t() whose namespace cannot be read`);
  const found = new Set<string>();
  // the arguments of useTranslations / requireNamespaces are read apart (their own check)
  const calls = src.replace(/(?:useTranslations|requireNamespaces)\([^)]*\)/g, '');
  for (const m of calls.matchAll(/(['"`])(\w+)\.[^'"`\n]*\1/g))
    if (TOP.has(m[2]!)) found.add(m[2]!);
  return found;
}

/**
 * The namespaces named under `entry`. `forbid`: files a walk must not reach (the page walks may
 * not import the shell's components: the layout renders them, under its own provider).
 */
/**
 * Server-only modules whose imports the page walks do not follow. `metadata.ts` builds the pages'
 * <head> on the server and renders no client text; it imports `ALL_PAGES` through the `@/ui`
 * barrel, which re-exports the shell. Importing `@/ui/shell/pages` directly instead made the home
 * page's client JavaScript 1.9 KB larger (Step 46, measured), so the barrel stays.
 */
const SERVER_ONLY = new Set(['src/app/[locale]/metadata.ts']);

function named(entry: string, forbid: (file: string) => boolean = () => false): Set<string> {
  const found = new Set<string>();
  const seen = new Set<string>();
  const stack = [resolve(ROOT, entry)];
  while (stack.length > 0) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file)) continue;
    const rel = relative(ROOT, file);
    if (SERVER_ONLY.has(rel)) continue;
    const src = code(readFileSync(file, 'utf8'));
    if (/\bimport\(\s*[^'\s]/.test(src))
      throw new Error(`${rel}: an import() the walk cannot follow`);
    for (const m of src.matchAll(
      /^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+'([^']+)'|import\(\s*'([^']+)'\s*\)/gm,
    )) {
      const to = resolveImport(file, (m[1] ?? m[2])!);
      if (!to) continue;
      if (forbid(relative(ROOT, to)))
        throw new Error(
          `${rel} imports ${relative(ROOT, to)}: a page must not import a shell component`,
        );
      stack.push(to);
    }
    // the mechanism itself (requireNamespaces' own signature)
    if (rel.startsWith('src/i18n/')) continue;
    for (const m of src.matchAll(/useTranslations\(([^)]*)\)/g)) {
      const arg = m[1]!.trim();
      if (arg === '') {
        if (!ROOT_READERS[rel]) throw new Error(`${rel}: useTranslations() not in ROOT_READERS`);
      } else if (/^'[\w.]+'$/.test(arg)) found.add(arg.slice(1, -1));
      else throw new Error(`${rel}: cannot read useTranslations(${arg})`);
    }
    if (/\bgetTranslations\(/.test(src) && !rel.startsWith('src/app/'))
      throw new Error(`${rel}: getTranslations outside the server pages`);
    const required = [...src.matchAll(/requireNamespaces\([^,]+,\s*\[([^\]]*)\]\)/g)];
    for (const m of required) for (const n of m[1]!.matchAll(/'([\w.]+)'/g)) found.add(n[1]!);
    if (/\buseMessages\(\)/.test(src) && required.length === 0 && !ROOT_READERS[rel])
      throw new Error(`${rel}: useMessages() without requireNamespaces, not in ROOT_READERS`);
    const declared = ROOT_READERS[rel];
    if (declared) {
      for (const n of rootReads(rel, src))
        if (!declared.includes(n))
          throw new Error(
            `${rel}: reads '${n}', not in its ROOT_READERS list (${declared.join(', ')})`,
          );
      for (const n of declared) found.add(n);
    }
  }
  return found;
}

/** The smallest list that covers `paths`: a part whose namespace is listed whole is dropped. */
function cover(paths: Set<string>): string[] {
  return [...paths].filter((p) => ![...paths].some((q) => p.startsWith(`${q}.`))).sort();
}

const PAGE_ENTRY: Record<keyof typeof PAGE_MESSAGES, string> = {
  home: 'src/app/[locale]/page.tsx',
  data: 'src/app/[locale]/data/page.tsx',
  explore: 'src/app/[locale]/explore/page.tsx',
  charts: 'src/app/[locale]/charts/page.tsx',
  analysis: 'src/app/[locale]/analysis/page.tsx',
  dashboard: 'src/app/[locale]/dashboard/page.tsx',
  pipeline: 'src/app/[locale]/pipeline/page.tsx',
  rwd: 'src/app/[locale]/rwd/page.tsx',
  rwdExplore: 'src/app/[locale]/rwd/explore/page.tsx',
  rwdEndpoints: 'src/app/[locale]/rwd/endpoints/page.tsx',
};

describe('dictionary scopes', () => {
  it('the layout carries exactly what the shell and the inspector name', () => {
    expect([...SHELL_MESSAGES].sort()).toEqual(cover(named('src/app/[locale]/layout.tsx')));
  });

  for (const [page, entry] of Object.entries(PAGE_ENTRY)) {
    it(`${page}: wrapped in its own provider, which carries exactly what the page names`, () => {
      expect(readFileSync(resolve(ROOT, entry), 'utf8')).toContain(`<Scoped page="${page}">`);
      const used = named(entry, (f) => /^src\/ui\/shell\/.*\.tsx$/.test(f));
      expect([...PAGE_MESSAGES[page as keyof typeof PAGE_MESSAGES]].sort()).toEqual(cover(used));
    });
  }

  it('every listed part exists in the dictionary', () => {
    for (const path of [...SHELL_MESSAGES, ...Object.values(PAGE_MESSAGES).flat()])
      expect(
        path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], en),
        path,
      ).toBeDefined();
  });

  it('pickMessages keeps the listed parts by reference and nothing else', () => {
    const all = { a: { x: { deep: 1 }, y: 2 }, b: { z: 3 }, c: 4 };
    const picked = pickMessages(all, ['a.x', 'c', 'b', 'b.z']);
    expect(picked).toEqual({ a: { x: { deep: 1 } }, b: { z: 3 }, c: 4 });
    expect((picked.a as typeof all.a).x).toBe(all.a.x);
    expect(picked.b).toBe(all.b);
  });
});
