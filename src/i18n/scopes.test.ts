import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from './en.json';
import { PAGE_MESSAGES, pickMessages, SHELL_MESSAGES } from './scopes';
import { scopeWalk, type Rules } from './scopeWalk';

/**
 * Each provider's list in `scopes.ts` is exactly what its components name (Step 33). From the
 * layout and from each page, `scopeWalk.ts` follows every import through `src/` on the syntax
 * tree and collects the namespaces the code names or reads: `useTranslations('…')`,
 * `requireNamespaces(…, ['…'])`, the keys given to a translator of the whole dictionary, and what
 * is taken from the message object, by the component or by a helper it is given to. It sees
 * branches no browser test reaches (an error message, a timeout). It fails closed: what it cannot
 * read is an error. A page that imports a component of the shell is an error too (the layout
 * renders those, under its own provider).
 *
 * The second part of this file runs the walk on small sources, one or more per rule, so that a
 * rule taken out of `scopeWalk.ts` fails here even when no component breaks it today.
 */
const ROOT = resolve(import.meta.dirname, '../..');

/** Components that read from the root of the dictionary (`useTranslations()` with keys such as
 * `pages.${key}`, or `useMessages()` handed to a helper), with the namespaces they read. Each
 * list must be exactly what the walk finds read from the root in the file (the namespaces named in
 * `useTranslations('…')` are not listed). */
const ROOT_READERS: Record<string, readonly string[]> = {
  'src/ui/pages/PageHead.tsx': ['pages', 'intro'],
  'src/ui/shell/Strip.tsx': ['common', 'shell'],
  'src/ui/shell/ModuleNav.tsx': ['shell', 'pages'],
  'src/ui/shell/InspectorDrawer.tsx': ['inspector', 'pages'],
  'src/ui/home/Readout.tsx': ['values'],
  'src/ui/pages/AnalysisPage.tsx': ['plain'],
};

/** Functions a component may give its message object to (as the first argument), with the
 * namespaces they read from it. Each list must be exactly what the walk finds in the function. */
const MESSAGE_HELPERS: Record<string, readonly string[]> = {
  'src/ui/charts/labels.ts#makeLabels': ['fields', 'values'],
  'src/ui/components/fieldNames.ts#fieldNames': ['fields', 'values'],
  'src/ui/components/Term.tsx#termEntries': ['term'],
  'src/ui/home/results.ts#readoutLabels': ['values'],
  'src/ui/analysis/plain.ts#plainMessages': ['plain'],
};

/** Functions that return the message object they are given, or a copy of it with other texts laid
 * over. Declared by hand, not checked: `merge` copies the whole dictionary and lays other texts
 * over it key by key, so it uses computed keys without naming a namespace. */
const PASS_THROUGH = ['src/ui/analysis/plain.ts#merge'];

/**
 * Server-only modules whose imports the page walks do not follow. `metadata.ts` builds the pages'
 * <head> on the server and renders no client text; it imports `ALL_PAGES` through the `@/ui`
 * barrel, which re-exports the shell. Importing `@/ui/shell/pages` directly instead made the home
 * page's client JavaScript 1.9 KB larger (Step 46, measured), so the barrel stays.
 */
const SERVER_ONLY = ['src/app/[locale]/metadata.ts'];

const texts = new Map<string, string | undefined>();
function read(path: string): string | undefined {
  if (!texts.has(path)) {
    const file = resolve(ROOT, path);
    const isFile = existsSync(file) && statSync(file).isFile();
    texts.set(path, isFile ? readFileSync(file, 'utf8') : undefined);
  }
  return texts.get(path);
}

const site = scopeWalk({
  read,
  rootReaders: ROOT_READERS,
  messageHelpers: MESSAGE_HELPERS,
  passThrough: PASS_THROUGH,
  serverOnly: SERVER_ONLY,
});
const isShellComponent = (path: string) => /^src\/ui\/shell\/.*\.tsx$/.test(path);

/** The smallest list that covers `paths`: a part whose namespace is listed whole is dropped. */
function cover(paths: Set<string>): string[] {
  return [...paths].filter((p) => ![...paths].some((q) => p.startsWith(`${q}.`))).sort();
}

const LAYOUT = 'src/app/[locale]/layout.tsx';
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
    expect([...SHELL_MESSAGES].sort()).toEqual(cover(site.named(LAYOUT)));
  });

  for (const [page, entry] of Object.entries(PAGE_ENTRY)) {
    it(`${page}: wrapped in its own provider, which carries exactly what the page names`, () => {
      site.checkScoped(entry, page);
      const used = site.named(entry, isShellComponent);
      expect([...PAGE_MESSAGES[page as keyof typeof PAGE_MESSAGES]].sort()).toEqual(cover(used));
    });
  }

  it('every page is walked, and no other file that Next.js renders by its name is there', () => {
    const dir = 'src/app/[locale]';
    const files = readdirSync(resolve(ROOT, dir), { recursive: true, encoding: 'utf8' })
      .map((f) => `${dir}/${f.replaceAll('\\', '/')}`)
      .filter((f) =>
        /\/(page|layout|template|loading|error|not-found|forbidden|unauthorized|default)\.[jt]sx?$/.test(
          f,
        ),
      );
    const isPage = (f: string) => /\/page\.\w+$/.test(f);
    expect(
      files.filter(isPage).sort(),
      'register a page in PAGE_ENTRY (scopes.test.ts) and PAGE_MESSAGES (scopes.ts); see src/i18n/README.md',
    ).toEqual(Object.values(PAGE_ENTRY).sort());
    expect(
      files.filter((f) => !isPage(f)),
      'only the layout is walked: before adding another such file, walk it in scopes.test.ts against the list of the provider around it, and name it here; see src/i18n/README.md',
    ).toEqual([LAYOUT]);
  });

  it('the lists of this file name only what is used', () => {
    for (const helper of Object.keys(MESSAGE_HELPERS)) site.helperReads(helper);
    for (const entry of [LAYOUT, ...Object.values(PAGE_ENTRY)]) site.named(entry);
    for (const path of [...Object.keys(ROOT_READERS), ...SERVER_ONLY])
      expect(site.visited, path).toContain(path);
    // skipping one more file would hide what it reads
    expect(SERVER_ONLY).toEqual(['src/app/[locale]/metadata.ts']);
    // the walk itself is for tests only
    expect(site.visited).not.toContain('src/i18n/scopeWalk.ts');
  });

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

// ---------- the rules of the walk, on small sources ----------

const X = 'src/ui/x.tsx';
const SCOPES_TS = 'export function requireNamespaces(m: object, names: string[]) {}';

type Lists = Partial<Omit<Rules, 'read'>>;
/** A walk over these files (`src/i18n/scopes.ts` is there too). */
const over = (files: Record<string, string>, lists: Lists = {}) =>
  scopeWalk({
    read: (path) => ({ 'src/i18n/scopes.ts': SCOPES_TS, ...files })[path],
    rootReaders: {},
    messageHelpers: {},
    passThrough: [],
    serverOnly: [],
    ...lists,
  });
/** What the walk finds from `x.tsx`: the namespaces, or the code of the error and its text. */
function result(files: string | Record<string, string>, lists?: Lists): string {
  const all = typeof files === 'string' ? { [X]: files } : files;
  try {
    return [...over(all, lists).named(X)].sort().join(' ');
  } catch (e) {
    return (e as Error).message;
  }
}

const T = "import { useTranslations } from 'next-intl';\n";
const M = `import { useMessages } from 'next-intl';
import { useEffect, useMemo } from 'react';
import { requireNamespaces } from '../i18n/scopes';\n`;
/** A root translator `t`, then `body`, in a file listed with these namespaces. */
const root = (body: string, ...listed: string[]) =>
  result(
    `${T}function A(k: string, c: boolean, obj: { key: string }) {
    const t = useTranslations();
    ${body}
  }`,
    { rootReaders: { [X]: listed } },
  );
/** The message object `m`, declared with these namespaces, then `body`. */
const messages = (names: string, body: string, lists?: Lists, files = {}) =>
  result(
    {
      [X]: `${M}import { help } from './help';
      function A(k: string, c: boolean) {
        const m = useMessages() as Record<string, unknown>;
        requireNamespaces(m, [${names}]);
        ${body}
      }`,
      'src/ui/help.ts': 'export const help = 1;',
      ...files,
    },
    lists,
  );

describe('the walk: imports', () => {
  const NAMES_B = `${T}useTranslations('b');`;
  const follows = (statement: string, name = 'b.tsx') =>
    result({ [X]: statement, [`src/ui/${name}`]: NAMES_B });

  it('follows every form that exists at run time', () => {
    for (const s of [
      "import { b } from './b';",
      'import { b } from "./b";',
      "import {\n  a,\n  b,\n} from './b';",
      "import './b';",
      "import b from './b';",
      "import * as b from './b';",
      "import {} from './b';",
      "import { type A, b } from './b';",
      "import d, { type A } from './b';",
      "import { b } from '@/ui/b';",
      "import { b } from './b.tsx';",
      "import b from './b' with { type: 'x' };",
      "const a = 1; import { b } from './b';",
      "export { b } from './b';",
      "export * from './b';",
      "export * as b from './b';",
      "const b = () => import('./b');",
      "const b = () => import.defer('./b');",
      "const b = () => import(\n  './b',\n  { with: { type: 'x' } }\n);",
    ])
      expect(follows(s), s).toBe('b');
    expect(follows("import { b } from './b';", 'b.ts')).toBe('b');
    expect(follows("import { b } from './b';", 'b/index.ts')).toBe('b');
    expect(follows("import { b } from './b';", 'b/index.tsx')).toBe('b');
  });

  it('leaves out types, comments, strings and text', () => {
    for (const s of [
      "import type { B } from './b';",
      "import { type B, type C } from './b';",
      "export type { B } from './b';",
      "export { type B } from './b';",
      "type B = typeof import('./b');",
      "// import './b';",
      "const a = 1; // import('./b')",
      "/* import './b'; */",
      'const a = "import(\'./b\')";',
      "const a = <p>import('./b') useTranslations('b')</p>;",
    ])
      expect(follows(s), s).toBe('');
  });

  it('stops at an import it cannot follow', () => {
    expect(follows("import './c';")).toMatch(/^\[unresolved\] src\/ui\/x\.tsx:1: .*\.\/c/);
    for (const s of ['import(k)', 'import(`./${k}`)', 'import(`./b`)', "import('./' + k)"])
      expect(follows(`const a = (k: string) => ${s};`), s).toMatch(/^\[dynamic-import\]/);
    expect(follows("import b = require('./b');")).toMatch(/^\[import-equals\]/);
    expect(follows("const b = require('./b');")).toMatch(/^\[unfollowed\]/);
    expect(result({ [X]: "import './b.js';", 'src/ui/b.js': '' })).toMatch(/^\[file-kind\]/);
    expect(result({})).toMatch(/^\[no-file\]/);
  });

  it('reads data files as having no namespaces, and stops only at the listed server modules', () => {
    expect(result({ [X]: "import './b.css';", 'src/ui/b.css': 'p {}' })).toBe('');
    const files = { [X]: "import './b';", 'src/ui/b.tsx': NAMES_B };
    expect(result(files, { serverOnly: ['src/ui/b.tsx'] })).toBe('');
    expect(result(files, { serverOnly: ['src/ui/c.tsx'] })).toBe('b');
    // the folder of the dictionary is read like any other
    expect(result({ [X]: "import '../i18n/b';", 'src/i18n/b.ts': NAMES_B })).toBe('b');
  });

  it('walks a circle of imports once', () => {
    const walk = over({ [X]: "import './b';", 'src/ui/b.tsx': `import './x'; ${NAMES_B}` });
    expect([...walk.named(X)]).toEqual(['b']);
    expect([...walk.visited]).toEqual([X, 'src/ui/b.tsx']);
  });

  it('names both files when a page imports a forbidden one', () => {
    const walk = over({ [X]: "import './b';", 'src/ui/b.tsx': '' });
    expect(() => walk.named(X, (path) => path === 'src/ui/b.tsx')).toThrow(
      /^\[forbidden\] src\/ui\/x\.tsx:1: imports src\/ui\/b\.tsx/,
    );
  });

  it('stops at a dictionary file, except in the loader of the server', () => {
    const json = Object.fromEntries(['en', 'ja', 'zh'].map((l) => [`src/i18n/${l}.json`, '{}']));
    for (const l of ['en', 'ja', 'zh'])
      for (const s of [
        `import d from '../i18n/${l}.json';`,
        `import('@/i18n/${l}.json');`,
        `import d from '@/ui/../i18n/${l}.json';`,
        `import d from '@/i18n/./${l}.json';`,
      ])
        expect(result({ [X]: s, ...json }), s).toMatch(/^\[dictionary\] src\/ui\/x\.tsx:1/);
    const loader = "import('./en.json');";
    expect(
      result({ [X]: "import '../i18n/request';", 'src/i18n/request.ts': loader, ...json }),
    ).toBe('');
  });

  it('stops at a name that is both a .ts and a .tsx file', () => {
    const b = { 'src/ui/b.ts': '', 'src/ui/b.tsx': NAMES_B };
    expect(result({ [X]: "import './b';", ...b })).toMatch(/^\[two-files\]/);
    expect(result({ [X]: "import './b.tsx';", ...b })).toBe('b');
    const index = { 'src/ui/b/index.ts': '', 'src/ui/b/index.tsx': NAMES_B };
    expect(result({ [X]: "import './b';", ...index })).toMatch(/^\[two-files\]/);
  });

  it('a file with a syntax error is an error, by the kind of its name', () => {
    expect(result(`${T}useTranslations('a'`)).toMatch(/^\[syntax\]/);
    expect(result('const a = <p>text</p>;')).toBe('');
    expect(result({ [X]: "import './b';", 'src/ui/b.ts': 'const a = <p>text</p>;' })).toMatch(
      /^\[syntax\] src\/ui\/b\.ts/,
    );
  });
});

describe('the walk: hooks', () => {
  it('reads the namespace of a translator, under any name of the hook', () => {
    expect(result(`${T}useTranslations('a.b'); useTranslations(\`c\`);`)).toBe('a.b c');
    expect(result("import { useTranslations as u } from 'next-intl'; u('a');")).toBe('a');
  });

  it('stops at a namespace it cannot read', () => {
    for (const s of ['k', '`a${k}`', "'a' + k", 'undefined', "''", "...['a']"])
      expect(result(`${T}(k: string) => useTranslations(${s});`), s).toMatch(/^\[namespace\]/);
  });

  it('stops at a hook that is not called where it stands', () => {
    for (const s of [
      'const h = useTranslations;',
      'const o = { useTranslations };',
      'export { useTranslations };',
      'export default useTranslations;',
      'help(useTranslations);',
      'class B extends useTranslations {}',
    ])
      expect(result(T + s), s).toMatch(/^\[hook-value\]/);
  });

  it('stops at any other way to the dictionary', () => {
    for (const s of [
      "import * as intl from 'next-intl';",
      "import intl from 'next-intl';",
      "import { createTranslator } from 'next-intl';",
      "import { useTranslations } from 'use-intl';",
      "export { useTranslations } from 'next-intl';",
      "export { useMessages as m } from 'next-intl';",
      "export { NextIntlClientProvider as P } from 'next-intl';",
      "export * from 'next-intl';",
      "export * as intl from 'next-intl';",
      "export { getTranslations } from 'next-intl/server';",
      "export { requireNamespaces } from '../i18n/scopes';",
      "import * as scopes from '../i18n/scopes';",
      "const intl = import('next-intl');",
    ])
      expect(result(s), s).toMatch(/^\[intl-name\]/);
    expect(result("import { type Locale, useLocale } from 'next-intl';")).toBe('');
    expect(result("import { Link } from 'next-intl/navigation';")).toBe('');
  });

  it('getTranslations and getMessages only in the server pages', () => {
    for (const name of ['getTranslations', 'getMessages']) {
      const s = `import { ${name} } from 'next-intl/server';`;
      expect(result(s), name).toMatch(/^\[server-read\]/);
      expect(result({ [X]: "import '../app/p';", 'src/app/p.tsx': s }), name).toBe('');
    }
    const other = "import { getExtracted } from 'next-intl/server';";
    expect(result({ [X]: "import '../app/p';", 'src/app/p.tsx': other })).toMatch(/^\[intl-name\]/);
    expect(result("import { getLocale } from 'next-intl/server';")).toBe('');
    const wrong = "import { getTranslations } from 'next-intl';";
    expect(result({ [X]: "import '../app/p';", 'src/app/p.tsx': wrong })).toMatch(/^\[intl-name\]/);
  });

  it('a type that mentions the hook, or a variable that hides it, is not a call', () => {
    expect(result(`${T}type A = ReturnType<typeof useTranslations<'a'>>;`)).toBe('');
    expect(result(`${T}(useTranslations: () => void) => useTranslations();`)).toBe('');
  });

  it('requireNamespaces takes a list of names written in place', () => {
    expect(result(`${M}requireNamespaces({}, ['a', 'b']);`)).toBe('a b');
    expect(result(`${M}requireNamespaces({}, k);`)).toMatch(/^\[required-list\]/);
    expect(result(`${M}requireNamespaces({});`)).toMatch(/^\[required-list\]/);
    expect(result(`${M}requireNamespaces({}, ['a', k]);`)).toMatch(/^\[required-name\]/);
  });
});

describe('the walk: translators of the whole dictionary', () => {
  it('only in the listed files, whose lists are exact', () => {
    expect(result(`${T}useTranslations()('a.b');`)).toMatch(/^\[root-translator\]/);
    expect(root("t('a.b');", 'a')).toBe('a');
    expect(root("t('a.b');", 'a', 'b')).toMatch(
      /^\[root-list\] .*reads a;.* has a, b \(see src\/i18n\/README\.md\)$/,
    );
    expect(root("t('a.b'); t('b.c');", 'a')).toMatch(/^\[root-list\]/);
    expect(result('const a = 1;', { rootReaders: { [X]: ['a'] } })).toMatch(/^\[root-list\]/);
  });

  it('reads literal keys, their beginnings and both sides of a choice', () => {
    expect(root("t('a.b', { n: 1 });", 'a')).toBe('a');
    expect(root("t('a');", 'a')).toBe('a');
    expect(root('t(`a.b`); t(`b.${k}.c`);', 'a', 'b')).toBe('a b');
    expect(root("t('a.' + k + '.c');", 'a')).toBe('a');
    expect(root("t(c ? 'a.b' : `b.${k}`);", 'a', 'b')).toBe('a b');
    expect(root("t((c ? 'a.' : 'b.') + k);", 'a', 'b')).toBe('a b');
    expect(
      root("t.rich('a.b'); t.has('b.c'); t.raw('c'); t.markup('d.e');", 'a', 'b', 'c', 'd'),
    ).toBe('a b c d');
  });

  it('stops at a computed key', () => {
    for (const s of [
      't(k)',
      't(obj.key)',
      "t(k + '.x')",
      't(`${k}.x`)',
      't(`a${k}.x`)',
      "t('a' + k)",
      "t(c ? 'a.b' : k)",
      "t(c && 'a.b')",
      "t('a.b' || k)",
      't()',
      't.rich(k)',
    ])
      expect(root(`${s};`, 'a'), s).toMatch(/^\[key\]/);
  });

  it('follows the translator under another name', () => {
    expect(
      result(`${T}const tr = useTranslations(); tr('other.x');`, {
        rootReaders: { [X]: ['other'] },
      }),
    ).toBe('other');
    expect(root("const u = c ? t : t; const f = () => u!('a.b');", 'a')).toBe('a');
    expect(root("const u = t; u('b.c');", 'a')).toMatch(/^\[root-list\]/);
    expect(root("(t satisfies object as never)('a.b');", 'a')).toBe('a');
  });

  it('does not take another variable of the same name for it', () => {
    const inner = `${T}function B(k: string) { const t = useTranslations('b'); t(k); }
      function C(t: (k: string) => string, k: string) { t(k); { const t = String; t(k); } }
      function A() { const t = useTranslations(); t('a.b'); return <t>{t('a.c')}</t>; }`;
    expect(result(inner, { rootReaders: { [X]: ['a'] } })).toBe('a b');
    // a var belongs to its function, not to its block
    const hoisted = `${T}function A(c: boolean, k: string) { if (c) { var t = useTranslations(); } t(k); }`;
    expect(result(hoisted, { rootReaders: { [X]: ['a'] } })).toMatch(/^\[key\]/);
  });

  it('knows the scopes of every kind of block', () => {
    for (const s of [
      '{ const t = String; t(k); }',
      'for (let t = String; ; ) t(k);',
      'for (const t of [String]) t(k);',
      'for (const t in obj) t(k);',
      'try {} catch (t) { t(k); }',
      'switch (k) { case k: const t = String; t(k); }',
      '(function t() { t(k); });',
      '(class t { a = t(k); });',
      '{ class t {} t(k); }',
      '{ function t() {} t(k); }',
      '(({ t }) => t(k));',
      '(([t]) => t(k));',
      '(() => { if (c) { var t = String; } t(k); });',
      'class B { static { if (c) { var t = String; } t(k); } }',
    ])
      expect(root(`${s} t('a.b');`, 'a'), s).toBe('a');
    // not told apart (the compiler does not allow them here), so an error
    expect(root("{ enum t {} t(k); } t('a.b');", 'a')).toMatch(/^\[key\]/);
    const inNamespace = `${T}namespace N { var t = String; t(k); } const t = useTranslations();`;
    expect(result(inNamespace, { rootReaders: { [X]: ['a'] } })).toMatch(/^\[declared-twice\]/);
    for (const s of ["import t from './b';", "import * as t from './b';"]) {
      const files = { [X]: `${s} t(k);`, 'src/ui/b.tsx': '' };
      expect(result(files), s).toBe('');
    }
  });

  it('a property, an attribute, a label or a type of the same name is not a use', () => {
    for (const s of [
      'const o = { t: 1, m: obj.t };',
      'const { t: other } = obj;',
      'const o = <A t="x" t:b="y" />;',
      't: for (;;) { if (c) continue t; break t; }',
      'type B = { t: typeof t };',
    ])
      expect(root(`${s} t('a.b');`, 'a'), s).toBe('a');
  });

  it('stops where the translator is used as a value', () => {
    for (const s of [
      'help(t);',
      'const o = { t };',
      'const o = { a: t };',
      'const o = [t];',
      'const o = { ...t };',
      'const o = <A t={t} />;',
      'const o = <A messages={t} />;',
      'return t;',
      'const f = () => t;',
      'let u; u = t;',
      "t['rich']('a.b');",
      "t.bind(null)('a.b');",
      'const f = t.rich;',
      'help(t.rich);',
      'const n = t ? 1 : 2;',
      'const { a = t } = obj;',
      'export { t };',
      't`a.b`;',
      'useEffect(() => {}, [t]);', // not React's: nothing is imported here
    ])
      expect(root(s, 'a'), s).toMatch(/^\[value\]/);
    expect(root('const { rich } = t;', 'a')).toMatch(/^\[unpacked\]/);
    const tag = `${T}const A = useTranslations(); const o = <A />;`;
    expect(result(tag, { rootReaders: { [X]: [] } })).toMatch(/^\[value\]/);
    const twice = `${T}var t = useTranslations(); var t = useTranslations('b'); t('a.b');`;
    expect(result(twice, { rootReaders: { [X]: ['a'] } })).toMatch(/^\[declared-twice\]/);
    const out = `${T}export const t = useTranslations();`;
    expect(result(out, { rootReaders: { [X]: [] } })).toMatch(/^\[exported\]/);
  });

  it('a translator with a namespace may go anywhere', () => {
    expect(result(`${T}const t = useTranslations('a'); help(t); const o = { t }; t(k);`)).toBe('a');
  });
});

describe('the walk: the message object', () => {
  it('is declared, and the declaration is exactly what is read', () => {
    expect(result(`${M}const m = useMessages(); m['a'];`)).toMatch(/^\[undeclared\]/);
    expect(messages("'a'", "m['a'];")).toBe('a');
    expect(result(`${M}const m = useMessages('a'); m['a'];`)).toMatch(/^\[undeclared\]/);
    expect(messages("'a', 'b'", "m['a'];")).toMatch(/^\[required-differs\]/);
    expect(messages("'a'", "m['a']; m['b'];")).toMatch(/^\[required-differs\]/);
    const listed = `${M}const m = useMessages(); m['a'];`;
    expect(result(listed, { rootReaders: { [X]: ['a'] } })).toBe('a');
    expect(result(listed, { rootReaders: { [X]: ['b'] } })).toMatch(/^\[root-list\]/);
    const both = `${M}const m = useMessages(); requireNamespaces(m, ['b']); m['a'];`;
    expect(result(both, { rootReaders: { [X]: ['a', 'b'] } })).toBe('a b');
  });

  it('reads a part by its name, in every notation', () => {
    expect(messages("'a', 'b'", "(m['a'] as object); m?.b;")).toBe('a b');
    expect(messages("'a', 'b', 'c'", "const { a, b: x, 'c': y } = m;")).toBe('a b c');
    expect(messages("'a'", "const f = (ns: 'a') => m[ns];")).toBe('a');
    expect(messages("'a', 'b'", "const f = (ns: 'a' | 'b') => m[ns];")).toBe('a b');
  });

  it('stops at a part it cannot name', () => {
    for (const s of [
      'm[k];',
      'm[`${k}`];',
      'const f = (ns) => m[ns];',
      "const f = (ns: 'a' | string) => m[ns];",
      "const ns = 'a'; m[ns];",
      "const ns: 'a' = k as 'a'; m[ns];",
      'const f = (ns: 1) => m[ns];',
    ])
      expect(messages("'a'", s), s).toMatch(/^\[index\]/);
    expect(messages("'a'", 'const { a, ...rest } = m;')).toMatch(/^\[unpacked-name\]/);
    expect(messages("'a'", 'const { [k]: x } = m;')).toMatch(/^\[unpacked-name\]/);
    expect(messages("'a'", 'const [x] = m;')).toMatch(/^\[unpacked\]/);
  });

  it('may be a dependency, a memo, or the messages of a provider', () => {
    expect(messages("'a'", "useEffect(() => { m['a']; }, [m]);")).toBe('a');
    expect(messages("'a'", "const n = useMemo(() => (c ? m : m), [m]); n['a'];")).toBe('a');
    expect(messages("'a'", "const n = useMemo(() => { return m; }, [m]); n['b'];")).toMatch(
      /^\[required-differs\]/,
    );
    const provider = "import { NextIntlClientProvider as P } from 'next-intl';\n";
    const use = (jsx: string) =>
      result(
        `${provider}${M}const m = useMessages(); requireNamespaces(m, ['a']); m['a']; ${jsx};`,
      );
    expect(use('<P messages={m as never} />')).toBe('a');
    expect(use('<P other={m} />')).toMatch(/^\[value\]/);
    expect(use('<Q messages={m} />')).toMatch(/^\[value\]/);
    expect(
      result(`import { useLocale as Q } from 'next-intl';
      ${M}const m = useMessages(); requireNamespaces(m, ['a']); m['a']; <Q messages={m} />;`),
    ).toMatch(/^\[value\]/);
  });

  it('stops where it is used as a value', () => {
    for (const s of [
      'const o = { m };',
      'const o = { ...m };',
      'return m;',
      'const f = () => m;',
      'help(k, m);',
      'for (const k in m) {}',
      'k[m];',
      'useEffect([m]);',
      'useMemo(k, () => m);',
      'useMemo(() => k, () => m);',
      "useMemo(() => k, () => m)['a'];",
      'const { a = m } = k;',
      'const o = <A>{m}</A>;',
    ])
      expect(messages("'a'", s), s).toMatch(/^\[value\]/);
    for (const s of ['Object.keys(m);', 'useMemo(m, []);', 'k(m);'])
      expect(messages("'a'", s), s).toMatch(/^\[helper\]/);
    expect(messages("'a'", 'const f = useEffect(() => m, []);')).toMatch(/^\[value\]/);
  });

  it('a provider inside a component is given all of it', () => {
    const H = 'src/ui/help.ts';
    const lists = {
      messageHelpers: { [`${H}#lay`]: ['a'], [`${H}#part`]: ['a'], [`${H}#none`]: ['a'] },
      passThrough: [`${H}#merge`],
    };
    const help = `export function merge(m) { return { ...m }; }
      export const lay = (m, c) => { if (c) return m; m['a']; return merge(m); };
      export function part(m, c) { m['a']; if (c) return {}; return m; }
      export function none(m) { m['a']; }`;
    const use = (jsx: string, before = '') =>
      result(
        {
          [X]: `import { NextIntlClientProvider as P } from 'next-intl';
            import { lay, merge, none, other, part } from './help';
            ${M}const m = useMessages(); requireNamespaces(m, ['a']); m['a']; ${before} ${jsx};`,
          [H]: help,
        },
        lists,
      );
    for (const value of [
      'm as never',
      'c ? m : m',
      'lay(m)',
      'merge(m)',
      'useMemo(() => (c ? lay(m) : m), [m])',
      'useMemo(function () { return m; }, [m])',
    ]) {
      expect(use(`<P locale="en" messages={${value}}>text</P>`), value).toBe('a');
      expect(use('<P messages={n} />', `const n = ${value};`), value).toBe('a');
    }
    expect(use('<P messages={useMessages()} />')).toMatch(/^\[undeclared\]/);
    for (const value of [
      '{}',
      'k',
      'c ? m : {}',
      'c ? {} : m',
      "m['a']",
      'part(m)',
      'none(m)',
      'lay({})',
      'merge({})',
      'merge()',
      'other(k)',
      'useMemo(k, [m])',
      'useMemo(() => {}, [m])',
      'useMemo(() => { if (c) return; return m; }, [m])',
      'useMemo(() => { if (c) return {}; return m; }, [m])',
    ])
      expect(use(`<P messages={${value}} />`), value).toMatch(/^\[provider-messages\]/);
    expect(use('<P messages={n} />', 'const n = {};')).toMatch(/^\[provider-messages\]/);
    const locale = "import { NextIntlClientProvider as P, useLocale } from 'next-intl';\n";
    expect(result(`${locale}<P messages={useLocale()} />;`)).toMatch(/^\[provider-messages\]/);
    expect(use('<P messages={a} />', 'const { a } = m;')).toMatch(/^\[provider-messages\]/);
    for (const jsx of [
      '<P />',
      '<P messages />',
      '<P messages="" />',
      '<P messages={m} {...k} />',
      '<P messages={m} messages={m} />',
    ])
      expect(use(jsx), jsx).toMatch(/^\[provider-messages\]/);
    expect(use('createElement(P, {})')).toMatch(/^\[provider-value\]/);
    // the pages' own providers carry a part each
    const app = "import { NextIntlClientProvider as P } from 'next-intl'; <P messages={{}} />;";
    expect(result({ [X]: "import '../app/p';", 'src/app/p.tsx': app })).toBe('');
  });

  describe('given to a helper', () => {
    const H = 'src/ui/help.ts';
    const lists = (...names: string[]) => ({ messageHelpers: { [`${H}#help`]: names } });
    const given = (help: string, listed: string[], required = "'a'", body = 'help(m);') =>
      messages(required, body, lists(...listed), { [H]: help });
    const READS_A = "export function help(m: object) { return { x: m['a'] }; }";

    it('the helper is listed, with exactly what it reads', () => {
      expect(given(READS_A, ['a'])).toBe('a');
      expect(messages("'a'", 'help(m);', {}, { [H]: READS_A })).toMatch(
        /^\[helper\].*help\.ts#help/,
      );
      expect(given(READS_A, ['a', 'b'])).toMatch(/^\[helper-list\]/);
      expect(given("export function help(m) { m['a']; m['b']; }", ['a'])).toMatch(
        /^\[helper-list\]/,
      );
      expect(given(READS_A, ['a'], "'a', 'b'")).toMatch(/^\[required-differs\]/);
    });

    it('its own requireNamespaces counts as reading, wherever it is called from', () => {
      const s = `import { requireNamespaces } from '../i18n/scopes';
        export const help = (m: object) => { requireNamespaces(m, ['a']); };`;
      expect(given(s, ['a'])).toBe('a');
      expect(given(s, [])).toMatch(/^\[helper-list\]/);
    });

    it('is found through imports and re-exports, and in the same file', () => {
      const at = { messageHelpers: { 'src/ui/deep.ts#real': ['a'] } };
      const deep = { 'src/ui/deep.ts': "export function real(m) { m['a']; }" };
      for (const s of [
        "export { real as help } from './deep';",
        "import { real } from './deep'; export { real as help };",
      ])
        expect(messages("'a'", 'help(m);', at, { ...deep, [H]: s }), s).toBe('a');
      const star = {
        'src/ui/deep.ts': READS_A,
        [H]: "export * from './none'; export * from './deep';",
        'src/ui/none.ts': '',
      };
      expect(
        messages("'a'", 'help(m);', { messageHelpers: { 'src/ui/deep.ts#help': ['a'] } }, star),
      ).toBe('a');
      const own = `${M}function own(m) { m['a']; }
        const m = useMessages(); requireNamespaces(m, ['a']); own(m);`;
      expect(result(own, { messageHelpers: { [`${X}#own`]: ['a'] } })).toBe('a');
      // a function inside another is not the listed one of the same name
      const inner = own.replace('own(m);', "{ function own(m) { m['b']; } own(m); }");
      expect(result(inner, { messageHelpers: { [`${X}#own`]: ['a'] } })).toMatch(/^\[helper\]/);
      const arrow = inner.replace("function own(m) { m['b']; }", "const own = (m) => m['b'];");
      expect(result(arrow, { messageHelpers: { [`${X}#own`]: ['a'] } })).toMatch(/^\[helper\]/);
      // one that is not exported, not at the top level, or in a circle of re-exports is not found
      expect(given('function help(m) {}', [])).toMatch(/^\[helper\]/);
      expect(messages("'a'", 'const f = (m) => {}; f(m);')).toMatch(/^\[helper\]/);
      expect(given("export * from './help';", [])).toMatch(/^\[helper\]/);
    });

    it('that returns the object hands it on', () => {
      const s = "export function help(m, c) { return c ? m : (m['a'], null); }";
      expect(given(s, ['a'], "'a', 'b'", "help(m)['b'];")).toBe('a b');
      expect(given(s, ['a'], "'a'", 'const o = { x: help(m) };')).toMatch(/^\[value\]/);
      const pass = { passThrough: [`${H}#help`] };
      expect(messages("'a'", "help(m)['a'];", pass, { [H]: 'export function help(m) {}' })).toBe(
        'a',
      );
      expect(
        messages("'a'", 'const f = () => help(m);', pass, { [H]: 'export const help = 1;' }),
      ).toMatch(/^\[value\]/);
    });

    it('stops at a helper it cannot read', () => {
      for (const s of [
        'export const help = other;',
        'export function help() {}',
        'export function help(...m) {}',
        'export function help(m: 1): void; export function help(m) {}',
      ])
        expect(given(s, []), s).toMatch(/^\[helper-shape\]/);
      for (const kind of ['let', 'var'])
        expect(given(`export ${kind} help = (m) => {};`, []), kind).toMatch(/^\[helper-const\]/);
      expect(given('export function help(m) { arguments[0]; }', [])).toMatch(/^\[unfollowed\]/);
      expect(given('export function help(m) { help(m); }', [])).toMatch(/^\[helper-cycle\]/);
      expect(given('export function help(m) { return () => m; }', [])).toMatch(/^\[value\]/);
      expect(given('export function help({ a }) {}', ['a'])).toBe('a');
      expect(given("export const help = function (m) { (<any>m)['a']; };", ['a'])).toBe('a');
    });

    it('an object that is not the message object is not followed', () => {
      expect(result({ [X]: `import { help } from './help'; help({ a: 1 });`, [H]: READS_A })).toBe(
        '',
      );
    });
  });
});

describe('the walk: the provider of a page', () => {
  const page = (body: string, imports = "import { Scoped } from './scoped';") => {
    const path = 'src/app/[locale]/page.tsx';
    const walk = over({
      [path]: `${imports}\n${body}`,
      'src/app/[locale]/scoped.tsx': '',
      'src/app/[locale]/metadata.ts': '',
    });
    try {
      walk.checkScoped(path, 'home');
      return 'ok';
    } catch (e) {
      return (e as Error).message;
    }
  };
  const returns = (jsx: string) => page(`export default async function Page() { return ${jsx}; }`);

  it('is not used outside src/app/', () => {
    const scoped = { 'src/app/[locale]/scoped.tsx': '' };
    const s = "import { Scoped as S } from '../app/[locale]/scoped';";
    expect(result({ [X]: s, ...scoped })).toMatch(/^\[scoped-outside\]/);
    const inside = { [X]: "import '../app/p';", 'src/app/p.tsx': "import './[locale]/scoped';" };
    expect(result({ ...inside, ...scoped })).toBe('');
  });

  it('is one <Scoped> of that page, returned by the default export, around the content', () => {
    expect(returns('(<Scoped page="home"><Home /></Scoped>)')).toBe('ok');
    expect(returns('<Scoped page="data"><Home /></Scoped>')).toMatch(/^\[scoped-page\]/);
    expect(returns('<Scoped page={x}><Home /></Scoped>')).toMatch(/^\[scoped-page\]/);
    expect(returns('<Scoped page="home" {...x}><Home /></Scoped>')).toMatch(/^\[scoped-page\]/);
    for (const s of ['page', 'pages="home"', '{...x}', ''])
      expect(returns(`<Scoped ${s}><Home /></Scoped>`), s).toMatch(/^\[scoped-page\]/);
    expect(returns('<Scoped page="home"><main>text</main></Scoped>')).toBe('ok');
    expect(returns('<Scoped page="home"></Scoped>')).toMatch(/^\[scoped-empty\]/);
    expect(returns('<Scoped page="home" />')).toMatch(/^\[scoped-one\]/);
    expect(returns('<><Scoped page="home"><A /></Scoped><Home /></>')).toMatch(/^\[scoped-one\]/);
    expect(returns('<Other page="home"><Home /></Other>')).toMatch(/^\[scoped-tag\]/);
    const local = 'function Scoped() {}';
    const jsx = '<Scoped page="home"><Home /></Scoped>';
    expect(page(`export default function Page() { return ${jsx}; }`, local)).toMatch(
      /^\[scoped-tag\]/,
    );
    const good = `export default function Page() { return ${jsx}; }`;
    expect(page(good, "import { Scoped } from './metadata';")).toMatch(/^\[scoped-tag\]/);
    for (const other of ['<Home />', '<>text</>', '<p>text</p>'])
      expect(page(`${good} const a = ${other};`), other).toMatch(/^\[scoped-one\]/);
    expect(page(`const a = ${jsx}; export default function Page() { return Home(); }`)).toMatch(
      /^\[scoped-return\]/,
    );
    expect(page(`export function Other() { return ${jsx}; }`)).toMatch(/^\[scoped-return\]/);
    expect(page(`export default function Page() { if (x) return Home(); return ${jsx}; }`)).toMatch(
      /^\[scoped-returns\]/,
    );
    // the text of the element in a comment or a string is not the element
    expect(page(`export default function Page() { return Home(); } // ${jsx}`)).toMatch(
      /^\[scoped-one\]/,
    );
  });
});
