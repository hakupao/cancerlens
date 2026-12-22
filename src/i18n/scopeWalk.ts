/**
 * Which namespaces of the dictionary the code under an entry file names or reads (for `scopes.test.ts`;
 * nothing else may import this module). It works on the syntax tree of each file, from a map of
 * paths to source text, so the tests can also give it small sources of their own.
 *
 * - Imports: every import and re-export that exists at run time is followed, dynamic ones too.
 * - Bindings: a name is looked up through the scopes around it, so a translator is followed
 *   under any name and a shadowing variable is not mistaken for one.
 * - Values: a translator of the whole dictionary (`useTranslations()`) and the message object
 *   (`useMessages()`) are followed through every use. A translator with a namespace is free: its
 *   namespace is already named.
 *
 * It fails closed: whatever is not recognised is an error (`fail`, each with a code of its own).
 * It does not check types: `README.md` lists what it cannot see.
 */
import { posix } from 'node:path';
import ts from 'typescript';

export interface Rules {
  /** The text of a file by its path from the repository's root; undefined: no such file. */
  read: (path: string) => string | undefined;
  /** Files that read from the root of the dictionary, with the namespaces they read. */
  rootReaders: Record<string, readonly string[]>;
  /** Functions that take the message object as first argument (`path#name`), with the namespaces
   * they read from it. */
  messageHelpers: Record<string, readonly string[]>;
  /** Functions (`path#name`) that return the message object they are given, or a copy of it with
   * other texts laid over. Their own reads are not checked. */
  passThrough: readonly string[];
  /** Files the walk stops at. */
  serverOnly: readonly string[];
}

const SCOPES = 'src/i18n/scopes.ts';
const SCOPED = 'src/app/[locale]/scoped.tsx';
const DICTIONARIES = ['src/i18n/en.json', 'src/i18n/ja.json', 'src/i18n/zh.json'];
/** The server's own loader of the dictionaries. */
const LOADER = 'src/i18n/request.ts';
const inApp = (path: string) => path.startsWith('src/app/');

/** What may be imported from the modules that give access to the dictionary. `hooks`: followed.
 * `free`: reads no message. Any other name is an error. */
const HOOKS: Record<string, readonly string[]> = {
  'next-intl': ['useTranslations', 'useMessages'],
  [SCOPES]: ['requireNamespaces'],
};
const FREE: Record<string, readonly string[]> = {
  'next-intl': [
    'NextIntlClientProvider',
    'hasLocale',
    'useFormatter',
    'useLocale',
    'useNow',
    'useTimeZone',
  ],
  'next-intl/server': ['getFormatter', 'getLocale', 'getNow', 'getTimeZone', 'setRequestLocale'],
  [SCOPES]: ['PAGE_MESSAGES', 'SHELL_MESSAGES', 'pickMessages'],
};
/** The server side reads the whole dictionary, in `src/app/` only. */
const SERVER_READS = ['getMessages', 'getTranslations'];
/** Parts of next-intl that carry no messages. */
const NO_MESSAGES = ['next-intl/navigation', 'next-intl/routing'];

const WITH_DEPS = ['useCallback', 'useEffect', 'useLayoutEffect', 'useMemo'];
const T_METHODS = ['has', 'markup', 'raw', 'rich'];

type Fn = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression;

interface File {
  path: string;
  sf: ts.SourceFile;
  /** Per scope, the declarations of each name. */
  scopes: Map<ts.Node, Map<string, ts.Node[]>>;
  /** Per declaration, the places that use it as a value. */
  uses: Map<ts.Node, ts.Identifier[]>;
}

interface Import {
  to: string;
  at: ts.Node;
}

/** What following one value found. */
interface Found {
  kind: 'translator' | 'messages';
  reads: Set<string>;
  /** Namespaces given to `requireNamespaces` with the value. */
  required: Set<string>;
  /** The helper whose parameter is followed, and whether it returns the message object. */
  helper?: Fn;
  returned: boolean;
}

const same = (a: Iterable<string>, b: Iterable<string>) =>
  [...new Set(a)].sort().join() === [...new Set(b)].sort().join();
const list = (a: Iterable<string>) => [...a].sort().join(', ') || 'none';

/** Brackets, a cast or `!` around an expression. */
const isWrapper = (n: ts.Node) =>
  ts.isParenthesizedExpression(n) ||
  ts.isAsExpression(n) ||
  ts.isTypeAssertionExpression(n) ||
  ts.isNonNullExpression(n) ||
  ts.isSatisfiesExpression(n);
/** The expression inside its wrappers. */
function bare(e: ts.Expression): ts.Expression {
  return isWrapper(e) ? bare(e.expression) : e;
}
/** The node with the wrappers around it. */
function wrapped(n: ts.Node): ts.Node {
  return isWrapper(n.parent) ? wrapped(n.parent) : n;
}

const isExported = (n: ts.Node) =>
  ts.canHaveModifiers(n) &&
  (ts.getModifiers(n) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

/** Whether an import or export of these names is gone after compilation. */
const allTypes = (names: ts.NodeArray<ts.ImportSpecifier | ts.ExportSpecifier>) =>
  names.length > 0 && names.every((n) => n.isTypeOnly);

function isScope(n: ts.Node): boolean {
  return (
    ts.isSourceFile(n) ||
    ts.isFunctionLike(n) ||
    ts.isBlock(n) ||
    ts.isCaseBlock(n) ||
    ts.isCatchClause(n) ||
    ts.isClassExpression(n) ||
    ts.isClassStaticBlockDeclaration(n) ||
    ts.isForStatement(n) ||
    ts.isForInStatement(n) ||
    ts.isForOfStatement(n)
  );
}
function above(n: ts.Node, is: (n: ts.Node) => boolean): ts.Node {
  let p = n.parent;
  while (!is(p)) p = p.parent;
  return p;
}

/** The scope a declaration's name belongs to; undefined: not a declaration of a value. */
function homeOf(n: ts.Node): ts.Node | undefined {
  if (ts.isFunctionExpression(n) || ts.isClassExpression(n)) return n;
  if (ts.isBindingElement(n)) return homeOf(n.parent.parent);
  if (ts.isVariableDeclaration(n) && ts.isVariableDeclarationList(n.parent))
    return n.parent.flags & ts.NodeFlags.BlockScoped
      ? above(n, isScope)
      : above(
          n,
          (p) => ts.isSourceFile(p) || ts.isFunctionLike(p) || ts.isClassStaticBlockDeclaration(p),
        );
  if (
    ts.isVariableDeclaration(n) ||
    ts.isParameter(n) ||
    ts.isFunctionDeclaration(n) ||
    ts.isClassDeclaration(n) ||
    ts.isImportClause(n) ||
    ts.isImportSpecifier(n) ||
    ts.isNamespaceImport(n) ||
    ts.isImportEqualsDeclaration(n)
  )
    return above(n, isScope);
  return undefined;
}

/** The `return` statements of a function, without those of functions inside it. */
function returnsOf(fn: Fn): ts.ReturnStatement[] {
  const out: ts.ReturnStatement[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isReturnStatement(n)) out.push(n);
    if (!ts.isFunctionLike(n)) ts.forEachChild(n, visit);
  };
  ts.forEachChild(fn.body!, visit);
  return out;
}

/** Whether an identifier stands for a variable's value (not a declaration's name, a property, an
 * attribute, a tag of HTML or a part of a type). */
function isUse(id: ts.Identifier): boolean {
  const p = id.parent;
  if (ts.isExportSpecifier(p))
    return !p.parent.parent.moduleSpecifier && (p.propertyName ?? p.name) === id;
  if (ts.isImportSpecifier(p) || ts.isMetaProperty(p) || ts.isJsxNamespacedName(p)) return false;
  if (ts.isShorthandPropertyAssignment(p)) return true;
  if (ts.isBindingElement(p) && p.propertyName === id) return false;
  if ('name' in p && p.name === id) return false; // `x.id`, `{ id: … }`, `<A id=…>`, `const id`
  if (ts.isLabeledStatement(p) || ts.isBreakOrContinueStatement(p)) return false;
  if (
    (ts.isJsxOpeningLikeElement(p) || ts.isJsxClosingElement(p)) &&
    p.tagName === id &&
    /^[a-z]/.test(id.text)
  )
    return false;
  for (let n: ts.Node = p; !ts.isSourceFile(n) && !ts.isStatement(n); n = n.parent)
    if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n)) return false;
  return true;
}

export function scopeWalk(rules: Rules) {
  const files = new Map<string, File>();
  const infos = new Map<string, { imports: Import[]; named: Set<string> }>();
  const helpers = new Map<string, Found | 'open'>();
  const visited = new Set<string>();

  function fail(code: string, path: string, at: ts.Node | null, text: string): never {
    const sf = at?.getSourceFile();
    const line = sf ? `:${sf.getLineAndCharacterOfPosition(at!.getStart(sf)).line + 1}` : '';
    throw new Error(`[${code}] ${path}${line}: ${text} (see src/i18n/README.md)`);
  }

  // ---------- files, imports and names ----------

  function open(path: string): File {
    const known = files.get(path);
    if (known) return known;
    const text = rules.read(path);
    if (text === undefined) fail('no-file', path, null, 'no such file');
    const { diagnostics } = ts.transpileModule(text, {
      fileName: path,
      reportDiagnostics: true,
      compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext },
    });
    if (diagnostics?.length)
      fail('syntax', path, null, ts.flattenDiagnosticMessageText(diagnostics[0]!.messageText, ' '));
    const kind = path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(path, text, ts.ScriptTarget.ESNext, true, kind);
    const file: File = { path, sf, scopes: new Map(), uses: new Map() };
    const declare = (n: ts.Node) => {
      const name = ts.getNameOfDeclaration(n as ts.Declaration);
      const home = name && ts.isIdentifier(name) ? homeOf(n) : undefined;
      if (home) {
        const names = file.scopes.get(home) ?? new Map<string, ts.Node[]>();
        const key = (name as ts.Identifier).text;
        names.set(key, [...(names.get(key) ?? []), n]);
        file.scopes.set(home, names);
      }
      ts.forEachChild(n, declare);
    };
    declare(sf);
    const collect = (n: ts.Node) => {
      if (ts.isIdentifier(n) && isUse(n)) {
        const at = lookup(file, n);
        if (at.length === 0 && (n.text === 'require' || n.text === 'arguments'))
          fail('unfollowed', path, n, `the walk cannot follow ${n.text}`);
        for (const d of at) file.uses.set(d, [...(file.uses.get(d) ?? []), n]);
      }
      ts.forEachChild(n, collect);
    };
    collect(sf);
    files.set(path, file);
    return file;
  }

  /** The declarations an identifier refers to (more than one: declared twice in its scope). */
  function lookup(file: File, id: ts.Identifier): ts.Node[] {
    for (let n: ts.Node | undefined = id.parent; n; n = n.parent) {
      const at = file.scopes.get(n)?.get(id.text);
      if (at) return at;
    }
    return [];
  }

  /** The file an import leads to, or null for a package. */
  function resolve(path: string, at: ts.StringLiteralLike): string | null {
    const spec = at.text;
    let base: string;
    if (spec.startsWith('@/')) base = posix.join('src', spec.slice(2));
    else if (spec.startsWith('.')) base = posix.join(posix.dirname(path), spec);
    else return null;
    for (const twin of [base, `${base}/index`])
      if (rules.read(`${twin}.ts`) !== undefined && rules.read(`${twin}.tsx`) !== undefined)
        fail('two-files', path, at, `${spec} is both ${twin}.ts and ${twin}.tsx`);
    for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`])
      if (rules.read(c) !== undefined) return c;
    return fail('unresolved', path, at, `cannot resolve ${spec}`);
  }

  /** The module of an import or re-export, by package name or path. */
  function moduleOf(path: string, n: ts.ImportDeclaration | ts.ExportDeclaration): string {
    const spec = n.moduleSpecifier as ts.StringLiteral;
    return resolve(path, spec) ?? spec.text;
  }

  /** Checks one name taken from a module (`*`: all of it) if the module gives access to the
   * dictionary. */
  function checkName(path: string, at: ts.Node, from: string, name: string, reexport: boolean) {
    const intl = /^(next-intl|use-intl)(\/|$)/.test(from) && !NO_MESSAGES.includes(from);
    if (!intl && from !== SCOPES) return;
    if (FREE[from]?.includes(name) && !reexport) return;
    if (HOOKS[from]?.includes(name) && !reexport) return;
    if (from === 'next-intl/server' && SERVER_READS.includes(name) && !reexport) {
      if (inApp(path)) return;
      fail('server-read', path, at, `${name} outside the server pages`);
    }
    fail(
      'intl-name',
      path,
      at,
      `${reexport ? 're-exports' : 'imports'} ${name === '*' ? 'everything' : name} from ${from}, which the walk does not follow${reexport ? '; import it where it is used' : '; a name that reads no message can be added to FREE in src/i18n/scopeWalk.ts'}`,
    );
  }

  /** The files `path` imports at run time. */
  function importsOf({ path, sf }: File): Import[] {
    const out: Import[] = [];
    const follow = (at: ts.StringLiteralLike) => {
      const to = resolve(path, at);
      if (!to) return;
      if (DICTIONARIES.includes(to) && path !== LOADER)
        fail('dictionary', path, at, `imports ${to}, the whole dictionary`);
      if (to === SCOPED && !inApp(path))
        fail('scoped-outside', path, at, '<Scoped> is for the pages in src/app/');
      out.push({ to, at });
    };
    const visit = (n: ts.Node) => {
      if (ts.isImportDeclaration(n)) {
        const clause = n.importClause;
        const names = clause?.namedBindings;
        const typeOnly =
          clause?.isTypeOnly ||
          (names && !clause.name && ts.isNamedImports(names) && allTypes(names.elements));
        if (!typeOnly) {
          const from = moduleOf(path, n);
          if (clause?.name) checkName(path, n, from, 'default', false);
          if (names && ts.isNamespaceImport(names)) checkName(path, n, from, '*', false);
          if (names && ts.isNamedImports(names))
            for (const e of names.elements)
              if (!e.isTypeOnly) checkName(path, e, from, (e.propertyName ?? e.name).text, false);
          follow(n.moduleSpecifier as ts.StringLiteral);
        }
      } else if (ts.isExportDeclaration(n) && n.moduleSpecifier) {
        const names = n.exportClause;
        if (!n.isTypeOnly && !(names && ts.isNamedExports(names) && allTypes(names.elements))) {
          const from = moduleOf(path, n);
          if (names && ts.isNamedExports(names)) {
            for (const e of names.elements)
              if (!e.isTypeOnly) checkName(path, e, from, (e.propertyName ?? e.name).text, true);
          } else checkName(path, n, from, '*', true);
          follow(n.moduleSpecifier as ts.StringLiteral);
        }
      } else if (ts.isImportEqualsDeclaration(n))
        fail('import-equals', path, n, 'an import = the walk cannot follow');
      else if (
        ts.isCallExpression(n) &&
        (n.expression.kind === ts.SyntaxKind.ImportKeyword || ts.isMetaProperty(n.expression))
      ) {
        const to = n.arguments[0];
        if (!to || !ts.isStringLiteral(to))
          fail('dynamic-import', path, n, 'an import() the walk cannot follow');
        checkName(path, n, resolve(path, to) ?? to.text, '*', false);
        follow(to);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
  }

  /** The module and name an imported binding comes from, one step back; null: not a named import. */
  function importedFrom(
    path: string,
    d: ts.Node | undefined,
  ): { from: string; name: string } | null {
    if (!d || !ts.isImportSpecifier(d)) return null;
    return {
      from: moduleOf(path, d.parent.parent.parent as ts.ImportDeclaration),
      name: (d.propertyName ?? d.name).text,
    };
  }

  /** Where a called function is declared (`path#name`), through imports and re-exports; null:
   * not a function at the top level of a file of this repository. */
  function originOf(file: File, d: ts.Node | undefined): string | null {
    const imported = importedFrom(file.path, d);
    if (imported) return exportOf(imported.from, imported.name, new Set());
    if (d && ts.isFunctionDeclaration(d) && ts.isSourceFile(d.parent))
      return `${file.path}#${d.name!.text}`;
    if (d && ts.isVariableDeclaration(d) && ts.isIdentifier(d.name) && isTopLevel(d))
      return `${file.path}#${d.name.text}`;
    return null;
  }
  const isTopLevel = (d: ts.VariableDeclaration) => ts.isSourceFile(d.parent.parent.parent);

  function exportOf(path: string, name: string, seen: Set<string>): string | null {
    if (seen.has(path) || !/\.tsx?$/.test(path)) return null;
    seen.add(path);
    const file = open(path);
    const stars: string[] = [];
    for (const s of file.sf.statements) {
      if (!ts.isExportDeclaration(s)) continue;
      const names = s.exportClause;
      if (!names) stars.push(moduleOf(path, s));
      else if (ts.isNamedExports(names))
        for (const e of names.elements) {
          if (e.name.text !== name) continue;
          const local = e.propertyName ?? e.name;
          if (s.moduleSpecifier) return exportOf(moduleOf(path, s), local.text, seen);
          return originOf(file, file.scopes.get(file.sf)?.get(local.text)?.[0]);
        }
    }
    const own = file.scopes.get(file.sf)?.get(name)?.[0];
    const statement = own && ts.isVariableDeclaration(own) ? own.parent.parent : own;
    if (statement && isExported(statement)) return originOf(file, own);
    for (const to of stars) {
      const at = exportOf(to, name, seen);
      if (at) return at;
    }
    return null;
  }

  // ---------- keys ----------

  /** The namespaces a key of the whole dictionary can start with. `open`: more text follows, so
   * the namespace must end within this part. */
  function keySpaces(path: string, key: ts.Expression | undefined, open = false): string[] {
    const e = key && bare(key);
    if (e && ts.isConditionalExpression(e))
      return [...keySpaces(path, e.whenTrue, open), ...keySpaces(path, e.whenFalse, open)];
    if (e && ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken)
      return keySpaces(path, e.left, true);
    let m: RegExpExecArray | null = null;
    if (e && ts.isStringLiteralLike(e)) m = (open ? /^(\w+)\./ : /^(\w+)(?:\.|$)/).exec(e.text);
    if (e && ts.isTemplateExpression(e)) m = /^(\w+)\./.exec(e.head.text);
    return m ? [m[1]!] : fail('key', path, e ?? null, 'a t() whose namespace cannot be read');
  }

  /** The names in the second argument of `requireNamespaces`. */
  function requiredNames(path: string, call: ts.CallExpression): string[] {
    const names = call.arguments[1];
    if (!names || !ts.isArrayLiteralExpression(names))
      fail('required-list', path, call, 'requireNamespaces needs a list written in place');
    return names.elements.map((e) =>
      ts.isStringLiteralLike(e)
        ? e.text
        : fail('required-name', path, e, 'requireNamespaces needs names written in place'),
    );
  }

  /** The namespaces of `messages[index]`: a literal, or a parameter typed as literals. */
  function indexSpaces(file: File, index: ts.Expression): string[] {
    const e = bare(index);
    if (ts.isStringLiteralLike(e)) return [e.text];
    const [d] = ts.isIdentifier(e) ? lookup(file, e) : [];
    if (d && ts.isParameter(d) && d.type) {
      const types = ts.isUnionTypeNode(d.type) ? [...d.type.types] : [d.type];
      const names = types.flatMap((x) =>
        ts.isLiteralTypeNode(x) && ts.isStringLiteral(x.literal) ? [x.literal.text] : [],
      );
      if (names.length === types.length) return names;
    }
    return fail('index', file.path, index, 'reads the messages by a name the walk cannot read');
  }

  // ---------- following a value ----------

  /** Whether an expression is one of these functions of React. */
  function isReact(file: File, e: ts.Expression, names: readonly string[]): boolean {
    const from = ts.isIdentifier(e) ? importedFrom(file.path, lookup(file, e)[0]) : null;
    return from?.from === 'react' && names.includes(from.name);
  }

  /** Follows every use of a variable or parameter that holds the value. */
  function followName(file: File, name: ts.BindingName, d: ts.Node, found: Found) {
    if (ts.isIdentifier(name)) {
      if (file.scopes.get(homeOf(d)!)!.get(name.text)!.length > 1)
        fail('declared-twice', file.path, name, `${name.text} is declared twice`);
      for (const id of file.uses.get(d) ?? []) follow(file, id, found);
      return;
    }
    if (found.kind === 'translator' || ts.isArrayBindingPattern(name))
      fail('unpacked', file.path, name, `takes the ${found.kind} apart`);
    for (const e of name.elements) {
      const key = e.propertyName ?? e.name;
      if (e.dotDotDotToken || !(ts.isIdentifier(key) || ts.isStringLiteral(key)))
        fail('unpacked-name', file.path, e, 'takes a part of the messages the walk cannot read');
      found.reads.add(key.text);
    }
  }

  /** Follows the value of an expression to where it goes; an unknown use is an error. */
  function follow(file: File, node: ts.Node, found: Found): void {
    const { path } = file;
    const n = wrapped(node);
    const p = n.parent;

    if (ts.isVariableDeclaration(p) && p.initializer === n) {
      if (isExported(p.parent.parent)) fail('exported', path, p, `exports the ${found.kind}`);
      return followName(file, p.name, p, found);
    }
    if (ts.isConditionalExpression(p) && p.condition !== n) return follow(file, p, found);
    if (ts.isArrayLiteralExpression(p) && ts.isCallExpression(p.parent)) {
      const call = p.parent;
      if (call.arguments.indexOf(p) === 1 && isReact(file, call.expression, WITH_DEPS)) return;
    }
    if (ts.isReturnStatement(p) || (ts.isArrowFunction(p) && p.body === n)) {
      const fn = ts.isArrowFunction(p) ? p : above(p, ts.isFunctionLike);
      if (fn === found.helper) {
        found.returned = true;
        return;
      }
      const memo = wrapped(fn).parent;
      if (
        ts.isCallExpression(memo) &&
        memo.arguments[0] === wrapped(fn) &&
        isReact(file, memo.expression, ['useMemo'])
      )
        return follow(file, memo, found);
    }

    if (found.kind === 'translator') {
      if (ts.isCallExpression(p) && p.expression === n) {
        for (const ns of keySpaces(path, p.arguments[0])) found.reads.add(ns);
        return;
      }
      if (ts.isPropertyAccessExpression(p) && T_METHODS.includes(p.name.text)) {
        const callee = wrapped(p);
        const call = callee.parent;
        if (ts.isCallExpression(call) && call.expression === callee) {
          for (const ns of keySpaces(path, call.arguments[0])) found.reads.add(ns);
          return;
        }
      }
    } else {
      if (ts.isPropertyAccessExpression(p)) {
        found.reads.add(p.name.text);
        return;
      }
      if (ts.isElementAccessExpression(p) && p.expression === n) {
        for (const ns of indexSpaces(file, p.argumentExpression)) found.reads.add(ns);
        return;
      }
      if (ts.isCallExpression(p) && p.arguments[0] === n) return given(file, p, found);
      if (ts.isJsxExpression(p) && ts.isJsxAttribute(p.parent)) {
        const tag = p.parent.parent.parent.tagName;
        const from = ts.isIdentifier(tag) ? importedFrom(path, lookup(file, tag)[0]) : null;
        if (
          from?.from === 'next-intl' &&
          from.name === 'NextIntlClientProvider' &&
          p.parent.name.getText() === 'messages'
        )
          return;
      }
    }
    fail('value', path, n, `uses the ${found.kind} in a way the walk cannot follow`);
  }

  /** The message object as the first argument of a call. */
  function given(file: File, call: ts.CallExpression, found: Found): void {
    const callee = bare(call.expression);
    const d = ts.isIdentifier(callee) ? lookup(file, callee)[0] : undefined;
    const to = originOf(file, d);
    if (to === `${SCOPES}#requireNamespaces`) {
      for (const ns of requiredNames(file.path, call)) found.required.add(ns);
      return;
    }
    if (to && rules.passThrough.includes(to)) return follow(file, call, found);
    if (!to || !rules.messageHelpers[to])
      fail(
        'helper',
        file.path,
        call,
        `gives the messages to ${to ?? callee.getText()}, which is not in MESSAGE_HELPERS`,
      );
    const helper = helperReads(to);
    for (const ns of helper.reads) found.reads.add(ns);
    if (helper.returned) follow(file, call, found);
  }

  /** What a helper reads from its first parameter, checked against its entry in the list. */
  function helperReads(key: string): Found {
    const known = helpers.get(key);
    const [path, name] = key.split('#') as [string, string];
    if (known === 'open') fail('helper-cycle', path, null, `${name} gives the messages to itself`);
    if (known) return known;
    helpers.set(key, 'open');
    const file = open(path);
    const at = file.scopes.get(file.sf)?.get(name) ?? [];
    const d = at[0];
    const init = d && ts.isVariableDeclaration(d) && d.initializer ? bare(d.initializer) : d;
    if (d && ts.isVariableDeclaration(d) && !(d.parent.flags & ts.NodeFlags.Const))
      fail('helper-const', path, d, `${name} can be given another function: make it a const`);
    const isFn = (n: ts.Node | undefined): n is Fn =>
      !!n && (ts.isFunctionDeclaration(n) || ts.isArrowFunction(n) || ts.isFunctionExpression(n));
    if (at.length !== 1 || !isFn(init) || !init.parameters[0] || init.parameters[0].dotDotDotToken)
      fail('helper-shape', path, d ?? null, `${name} is not a function the walk can read`);
    const found: Found = {
      kind: 'messages',
      reads: new Set(),
      required: new Set(),
      helper: init,
      returned: false,
    };
    followName(file, init.parameters[0].name, init.parameters[0], found);
    for (const ns of found.required) found.reads.add(ns);
    const listed = rules.messageHelpers[key] ?? [];
    if (!same(found.reads, listed))
      fail(
        'helper-list',
        path,
        init,
        `${name} reads ${list(found.reads)}; its MESSAGE_HELPERS entry has ${list(listed)}`,
      );
    helpers.set(key, found);
    return found;
  }

  /** Whether an expression is the message object on every path, nothing else in its place.
   * `param`: the parameter that holds it. */
  function isWhole(file: File, value: ts.Expression, param?: ts.Node): boolean {
    const e = bare(value);
    if (ts.isConditionalExpression(e))
      return isWhole(file, e.whenTrue, param) && isWhole(file, e.whenFalse, param);
    if (ts.isIdentifier(e)) {
      const d = lookup(file, e)[0];
      if (d && d === param) return true;
      return (
        !!d &&
        ts.isVariableDeclaration(d) &&
        ts.isIdentifier(d.name) &&
        !!d.initializer &&
        isWhole(file, d.initializer, param)
      );
    }
    if (!ts.isCallExpression(e)) return false;
    const callee = bare(e.expression);
    const d = ts.isIdentifier(callee) ? lookup(file, callee)[0] : undefined;
    const from = importedFrom(file.path, d);
    if (from?.from === 'next-intl' && from.name === 'useMessages') return true;
    const arg = e.arguments[0];
    if (!arg) return false;
    if (isReact(file, callee, ['useMemo'])) {
      const fn = bare(arg);
      return (
        (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && returnsWhole(file, fn, param)
      );
    }
    const to = originOf(file, d);
    if (!to || !isWhole(file, arg, param)) return false;
    if (rules.passThrough.includes(to)) return true;
    if (!rules.messageHelpers[to]) return false;
    const fn = helperReads(to).helper!;
    return returnsWhole(open(to.split('#')[0]!), fn, fn.parameters[0]);
  }
  function returnsWhole(file: File, fn: Fn, param?: ts.Node): boolean {
    if (!ts.isBlock(fn.body!)) return isWhole(file, fn.body!, param);
    const all = returnsOf(fn);
    return all.length > 0 && all.every((x) => !!x.expression && isWhole(file, x.expression, param));
  }

  /** A provider inside a component replaces the messages for what it renders, so it must be given
   * the whole message object. (Without `messages` it inherits them in the browser, but on the
   * server next-intl sends the whole dictionary: written out, both are clear.) */
  function checkProvider(file: File, id: ts.Identifier) {
    const p = id.parent;
    if (ts.isJsxClosingElement(p)) return;
    if (!ts.isJsxOpeningLikeElement(p))
      fail('provider-value', file.path, id, 'the provider is used other than as an element');
    const props = p.attributes.properties;
    const given = props.filter((a) => a.name?.getText() === 'messages');
    const value = given.length === 1 && ts.isJsxAttribute(given[0]!) && given[0].initializer;
    if (
      props.some(ts.isJsxSpreadAttribute) ||
      !value ||
      !ts.isJsxExpression(value) ||
      !value.expression ||
      !isWhole(file, value.expression)
    )
      fail(
        'provider-messages',
        file.path,
        p,
        "a provider outside src/app/ needs messages={…}, the component's whole message object",
      );
  }

  // ---------- one file ----------

  function info(path: string) {
    const known = infos.get(path);
    if (known) return known;
    const file = open(path);
    const imports = importsOf(file);
    const named = new Set<string>();
    const listed = rules.rootReaders[path];
    const root = new Set<string>();
    let rootAt: ts.Node | null = null;
    for (const [d, ids] of file.uses) {
      const from = importedFrom(path, d);
      if (!from || !HOOKS[from.from]?.includes(from.name)) continue;
      for (const id of ids) {
        const callee = wrapped(id);
        const call = callee.parent;
        if (!ts.isCallExpression(call) || call.expression !== callee)
          fail('hook-value', path, id, `${from.name} is used other than by calling it`);
        if (from.name === 'requireNamespaces') {
          for (const ns of requiredNames(path, call)) named.add(ns);
          continue;
        }
        const arg = call.arguments[0];
        if (from.name === 'useTranslations' && arg) {
          if (!ts.isStringLiteralLike(arg) || !/^\w+(\.\w+)*$/.test(arg.text))
            fail('namespace', path, call, `cannot read ${call.getText()}`);
          named.add(arg.text);
          continue;
        }
        const kind = from.name === 'useMessages' ? 'messages' : 'translator';
        if (kind === 'translator' && !listed)
          fail('root-translator', path, call, 'useTranslations() not in ROOT_READERS');
        rootAt ??= call;
        const found: Found = { kind, reads: new Set(), required: new Set(), returned: false };
        follow(file, call, found);
        if (listed) for (const ns of [...found.reads, ...found.required]) root.add(ns);
        else if (found.required.size === 0)
          fail(
            'undeclared',
            path,
            call,
            'useMessages() without requireNamespaces, not in ROOT_READERS',
          );
        else if (!same(found.reads, found.required))
          fail(
            'required-differs',
            path,
            call,
            `reads ${list(found.reads)} from the messages, requireNamespaces has ${list(found.required)}`,
          );
      }
    }
    if (listed && !same(root, listed))
      fail(
        'root-list',
        path,
        rootAt,
        `reads ${list(root)}; its ROOT_READERS entry has ${list(listed)}`,
      );
    for (const ns of root) named.add(ns);
    for (const [d, ids] of file.uses) {
      const from = importedFrom(path, d);
      if (from?.from === 'next-intl' && from.name === 'NextIntlClientProvider' && !inApp(path))
        for (const id of ids) checkProvider(file, id);
    }
    const out = { imports, named };
    infos.set(path, out);
    return out;
  }

  // ---------- the walk ----------

  /** The namespaces named under `entry`. `forbid`: files the walk must not reach. */
  function named(entry: string, forbid: (path: string) => boolean = () => false): Set<string> {
    const found = new Set<string>();
    const seen = new Set<string>();
    const stack = [entry];
    while (stack.length > 0) {
      const path = stack.pop()!;
      if (seen.has(path)) continue;
      seen.add(path);
      visited.add(path);
      if (rules.serverOnly.includes(path) || /\.(json|css)$/.test(path)) continue;
      if (!/\.tsx?$/.test(path)) fail('file-kind', path, null, 'a file the walk cannot read');
      const { imports, named } = info(path);
      for (const { to, at } of imports) {
        if (forbid(to))
          fail('forbidden', path, at, `imports ${to}: a page must not import a shell component`);
        stack.push(to);
      }
      for (const ns of named) found.add(ns);
    }
    return found;
  }

  /** Checks that a page's file renders one `<Scoped page="…">` with everything else inside it. */
  function checkScoped(path: string, page: string): void {
    const file = open(path);
    const outer: (ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment)[] = [];
    const visit = (n: ts.Node) => {
      if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) outer.push(n);
      else ts.forEachChild(n, visit);
    };
    visit(file.sf);
    const [el] = outer;
    if (outer.length !== 1 || !el || !ts.isJsxElement(el))
      fail(
        'scoped-one',
        path,
        outer[1] ?? el ?? null,
        'a page renders one <Scoped> with its content inside',
      );
    const { tagName, attributes } = el.openingElement;
    const from = ts.isIdentifier(tagName) ? importedFrom(path, lookup(file, tagName)[0]) : null;
    if (from?.name !== 'Scoped' || from.from !== SCOPED)
      fail('scoped-tag', path, el, 'the page is not wrapped in <Scoped>');
    const [attr] = attributes.properties;
    if (
      attributes.properties.length !== 1 ||
      !attr ||
      !ts.isJsxAttribute(attr) ||
      attr.name.getText() !== 'page' ||
      !attr.initializer ||
      !ts.isStringLiteral(attr.initializer) ||
      attr.initializer.text !== page
    )
      fail('scoped-page', path, el, `the page's <Scoped> does not have just page="${page}"`);
    if (!el.children.some((c) => ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c)))
      fail('scoped-empty', path, el, 'nothing is inside <Scoped>');
    const back = wrapped(el).parent;
    const fn = ts.isReturnStatement(back) ? above(back, ts.isFunctionLike) : undefined;
    const isDefault =
      fn &&
      ts.isFunctionDeclaration(fn) &&
      fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
    if (!isDefault) fail('scoped-return', path, el, 'the default export does not return <Scoped>');
    if (returnsOf(fn).length !== 1)
      fail('scoped-returns', path, fn, 'the default export returns something besides <Scoped>');
  }

  return { named, helperReads, checkScoped, visited };
}
