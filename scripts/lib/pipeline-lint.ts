import type { ESLint, Linter, Rule, Scope } from 'eslint';

/**
 * First line of defence for determinism in src/pipeline/** and src/engine/**: AST rules that block the common
 * spellings of "read the clock / a random source / the environment". Comments and strings
 * never trigger them. Static rules cannot catch every obfuscation (for example
 * `[Math][0]['ran' + 'dom']()`); those are left to the runtime trap in determinism-trap.ts,
 * which the generator's test must run. That trap is the real guarantee.
 */
const CLOCK_OR_RANDOM_NAMES = 'random|now|getRandomValues|randomUUID|hrtime';
// Cross-environment rule: results must not depend on the visitor's time zone or locale.
const LOCAL_TIME_OR_LOCALE =
  'getYear|getFullYear|getMonth|getDate|getDay|getHours|getMinutes|getSeconds|getMilliseconds|getTimezoneOffset|' +
  'setYear|setFullYear|setMonth|setDate|setHours|setMinutes|setSeconds|setMilliseconds|' +
  'toDateString|toTimeString|toLocaleString|toLocaleDateString|toLocaleTimeString|toLocaleUpperCase|toLocaleLowerCase|' +
  'localeCompare';
const AMBIENT_OBJECTS = 'Math|Date|performance|crypto|process|globalThis|window|self';

// engine (and pipeline) must not hide imports from dependency-cruiser behind a variable.
const DYNAMIC_IMPORT = {
  selector: "ImportExpression[source.type!='Literal']",
  message: 'import() needs a string literal, otherwise the dependency rules cannot see it.',
};

const message = (what: string) =>
  `${what} is non-deterministic. Derive values from the seed (and fixed epochs) instead.`;

// A date string without `Z` or a `+hh:mm` / `-hh:mm` offset. Date-only strings ('2020-01-01')
// are parsed as UTC by the spec, but they are blocked too: one rule is easier to trust.
const NO_ZONE = '/^(?!.*(Z|[+-]\\d\\d:?\\d\\d)$)/';
const HAS_ZONE = '/(Z|[+-]\\d\\d:?\\d\\d)$/';
const localTime = (what: string) =>
  `${what} is read in the visitor's local time zone. Use Date.UTC(...), a number, or an ISO string ending in Z.`;

type Node = Rule.Node;
const isDateCtor = (n: Node | null | undefined): boolean =>
  !!n &&
  n.type === 'NewExpression' &&
  ((n.callee.type === 'Identifier' && n.callee.name === 'Date') ||
    (n.callee.type === 'MemberExpression' &&
      n.callee.property.type === 'Identifier' &&
      n.callee.property.name === 'Date'));

/** `Date` written as a TypeScript annotation (`d: Date`, `let d: Date | null`). */
function annotatedAsDate(id: unknown): boolean {
  const ann = (id as { typeAnnotation?: { typeAnnotation?: unknown } } | null)?.typeAnnotation
    ?.typeAnnotation as
    { type?: string; typeName?: { name?: string }; types?: unknown[] } | undefined;
  if (!ann) return false;
  const isDate = (t: unknown) => {
    const x = t as { type?: string; typeName?: { name?: string } };
    return x.type === 'TSTypeReference' && x.typeName?.name === 'Date';
  };
  return isDate(ann) || (ann.type === 'TSUnionType' && (ann.types ?? []).some(isDate));
}

/** True when `n` is statically known to be a Date: `new Date(...)`, or a variable or parameter
 * declared as one (`const d = new Date(0)`, `(d: Date) => ...`). Without type information,
 * anything else (`obj.when`, an untyped parameter) cannot be judged and is not reported. */
function knownDate(n: Node, scope: Scope.Scope): boolean {
  if (isDateCtor(n)) return true;
  if (n.type !== 'Identifier') return false;
  for (let s: Scope.Scope | null = scope; s; s = s.upper) {
    const v = s.set.get(n.name);
    if (!v) continue;
    return v.defs.some(
      (d) =>
        (d.type === 'Variable' &&
          (isDateCtor(d.node.init as Node) || annotatedAsDate(d.node.id))) ||
        (d.type === 'Parameter' && annotatedAsDate(d.name)),
    );
  }
  return false;
}

const isStringy = (n: Node) =>
  (n.type === 'Literal' && typeof n.value === 'string') || n.type === 'TemplateLiteral';

/** Date -> string conversions that use the local time zone: String(d), `${d}`, d.toString(), d + ''. */
const noLocalDateString: Rule.RuleModule = {
  meta: { type: 'problem', schema: [] },
  create(context) {
    const scopeOf = (n: Node) => context.sourceCode.getScope(n);
    const report = (node: Node, how: string) =>
      context.report({
        node,
        message: `${how} formats a Date in the visitor's local time zone. Use toISOString(), or integer days.`,
      });
    return {
      CallExpression(node) {
        const [arg] = node.arguments;
        if (node.callee.type === 'Identifier' && node.callee.name === 'String' && arg) {
          if (knownDate(arg as Node, scopeOf(node))) report(node, 'String(date)');
        }
        const c = node.callee;
        if (
          c.type === 'MemberExpression' &&
          !c.computed &&
          c.property.type === 'Identifier' &&
          c.property.name === 'toString' &&
          knownDate(c.object as Node, scopeOf(node))
        ) {
          report(node, 'date.toString()');
        }
      },
      TemplateLiteral(node) {
        for (const e of node.expressions) {
          if (knownDate(e as Node, scopeOf(node))) report(node, 'A template literal with a Date');
        }
      },
      BinaryExpression(node) {
        if (node.operator !== '+') return;
        const l = node.left as Node;
        const r = node.right as Node;
        if (
          (isStringy(l) && knownDate(r, scopeOf(node))) ||
          (isStringy(r) && knownDate(l, scopeOf(node)))
        ) {
          report(node, "date + ''");
        }
      },
    };
  },
};

/** Resolves an identifier to the initializer of the `const` it names, or null. */
type ConstResolver = (id: Node) => Node | null;

/** The value of a string expression lint can work out without running it: a literal, a template
 * whose parts are all such strings, `a + b`, `[...].join(sep)`, `s.concat(...)` and (with
 * `resolve`) an identifier bound by `const` to one of these. Else null. */
function staticString(n: Node, resolve?: ConstResolver, depth = 0): string | null {
  if (depth > 32) return null;
  const sub = (x: Node) => staticString(x, resolve, depth + 1);
  if (n.type === 'Identifier' && resolve) {
    const init = resolve(n);
    return init ? sub(init) : null;
  }
  if (n.type === 'Literal') return typeof n.value === 'string' ? n.value : null;
  if (n.type === 'TemplateLiteral') {
    let out = n.quasis[0]?.value.cooked ?? '';
    for (let i = 0; i < n.expressions.length; i += 1) {
      const e = sub(n.expressions[i] as Node);
      if (e === null) return null;
      out += e + (n.quasis[i + 1]?.value.cooked ?? '');
    }
    return out;
  }
  if (n.type === 'BinaryExpression' && n.operator === '+') {
    const l = sub(n.left as Node);
    const r = sub(n.right as Node);
    return l === null || r === null ? null : l + r;
  }
  if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression') {
    const c = n.callee;
    const name =
      c.property.type === 'Identifier' && !c.computed
        ? c.property.name
        : c.property.type === 'Literal'
          ? c.property.value
          : null;
    const args = n.arguments.map((a) => (a.type === 'SpreadElement' ? null : sub(a as Node)));
    if (args.some((a) => a === null)) return null;
    if (name === 'join' && c.object.type === 'ArrayExpression' && args.length <= 1) {
      const parts = c.object.elements.map((e) =>
        e && e.type !== 'SpreadElement' ? sub(e as Node) : null,
      );
      return parts.some((x) => x === null)
        ? null
        : parts.join((args[0] as string | undefined) ?? ',');
    }
    if (name === 'concat') {
      const base = sub(c.object as Node);
      return base === null ? null : base.concat(...(args as string[]));
    }
  }
  return null;
}

/** A string that adds up to 'constructor' (`'constr' + 'uctor'`, `['constr', 'uctor'].join('')`,
 * a template, `.concat`): the same Function-constructor exit as the literal, which
 * no-restricted-syntax already blocks. */
const noBuiltConstructorString: Rule.RuleModule = {
  meta: { type: 'problem', schema: [] },
  create(context) {
    // `const head = 'constr'; const key = head + 'uctor'`: follow const bindings too.
    const resolve: ConstResolver = (id) => {
      if (id.type !== 'Identifier') return null;
      for (let sc: Scope.Scope | null = context.sourceCode.getScope(id); sc; sc = sc.upper) {
        const v = sc.set.get(id.name);
        if (!v) continue;
        const d = v.defs[0];
        if (v.defs.length !== 1 || d?.type !== 'Variable' || d.parent?.kind !== 'const')
          return null;
        return (d.node.init as Node | null) ?? null;
      }
      return null;
    };
    const check = (node: Node) => {
      const parent = (node as { parent?: Node }).parent;
      // Report the outermost expression once; a plain literal is the other rule's job.
      if (parent && staticString(parent, resolve) !== null) return;
      if (node.type !== 'Literal' && staticString(node, resolve) === 'constructor') {
        context.report({
          node,
          message:
            "A string built to spell 'constructor' reaches the Function constructor (eval): not allowed in the pipeline.",
        });
      }
    };
    return { TemplateLiteral: check, BinaryExpression: check, CallExpression: check };
  },
};

const pipelinePlugin: ESLint.Plugin = {
  rules: {
    'no-local-date-string': noLocalDateString,
    'no-built-constructor-string': noBuiltConstructorString,
  },
};

const RESTRICTED_GLOBALS = [
  ...['globalThis', 'window', 'self'].map((name) => ({
    name,
    message: `${name} can reach Math/Date/crypto without naming them; import what you need.`,
  })),
  ...['Reflect', 'Function', 'Intl', 'Temporal', 'process', 'performance'].map((name) => ({
    name,
    message: `${name} is reflection, the clock or the environment: not allowed in the pipeline.`,
  })),
];

/** The engine (query, aggregation, statistics) must be as reproducible as the pipeline: a seed
 * scan runs the whole chain through it, so it gets the same rules (DYNAMIC_IMPORT included). */
export const pipelineDeterminismConfig: Linter.Config = {
  files: [
    'src/pipeline/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}',
    'src/engine/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}',
    // the data worker's message types and issue cap: part of the generation path in the site
    'src/ui/data/protocol.ts',
    // the same for the cohort worker (rwd.worker.ts)
    'src/ui/data/rwd-protocol.ts',
    // the summary of SDTM and CDASH the trial worker sends with ADaM (Step 56b)
    'src/ui/data/summary.ts',
  ],
  // An eslint-disable comment must not be able to switch these rules off.
  linterOptions: { noInlineConfig: true },
  plugins: { cancerlens: pipelinePlugin },
  rules: {
    'cancerlens/no-local-date-string': 'error',
    'cancerlens/no-built-constructor-string': 'error',
    // `Error = class {...}` would let code forge the stack the runtime trap reads.
    'no-global-assign': 'error',
    'no-eval': 'error',
    'no-new-func': 'error',
    'no-implied-eval': 'error',
    'no-restricted-globals': ['error', ...RESTRICTED_GLOBALS],
    'no-restricted-syntax': [
      'error',
      DYNAMIC_IMPORT,
      {
        selector: `MemberExpression[computed=false][property.name=/^(${LOCAL_TIME_OR_LOCALE})$/]`,
        message:
          'Local-time and locale methods depend on the visitor time zone / locale. Use getUTC*, Date.UTC, ISO strings and an explicit comparison function.',
      },
      {
        selector: `MemberExpression[computed=true][property.value=/^(${LOCAL_TIME_OR_LOCALE})$/]`,
        message: 'Local-time and locale methods are not allowed (see the non-computed form).',
      },
      {
        selector: "NewExpression[callee.name='Date'][arguments.length>1]",
        message: localTime('new Date(year, month, ...)'),
      },
      {
        selector: "NewExpression[callee.property.name='Date'][arguments.length>1]",
        message: localTime('new X.Date(year, month, ...)'),
      },
      {
        selector:
          "CallExpression[callee.object.name='Date'][callee.computed=true][callee.property.value='parse']",
        message: localTime("Date['parse']"),
      },
      {
        selector: `NewExpression[callee.name='Date'] > Literal[value=${NO_ZONE}]`,
        message: localTime('new Date(string without Z or offset)'),
      },
      {
        selector: "NewExpression[callee.name='Date'] > TemplateLiteral",
        message: localTime('new Date(`template`)'),
      },
      {
        selector: `CallExpression[callee.object.name='Date'][callee.property.name='parse']:not([arguments.0.type='Literal'][arguments.0.value=${HAS_ZONE}])`,
        message: localTime('Date.parse of anything but a string literal ending in Z or an offset'),
      },
      {
        selector:
          "MemberExpression[object.object.name='Date'][object.property.name='prototype'][property.name='toString']",
        message: localTime('Date.prototype.toString'),
      },
      {
        selector:
          'MemberExpression[property.name=/^(prepareStackTrace|stackTraceLimit|captureStackTrace)$/], MemberExpression[property.value=/^(prepareStackTrace|stackTraceLimit|captureStackTrace)$/], Literal[value=/^(prepareStackTrace|stackTraceLimit|captureStackTrace)$/]',
        message:
          'Error.prepareStackTrace / stackTraceLimit / captureStackTrace control the stack the runtime trap reads: not allowed in the pipeline.',
      },
      {
        // Any `.constructor`: `(() => 0).constructor` is already the Function constructor (eval),
        // `new Date(0).constructor` is Date. Pipeline code never needs it.
        selector: [
          "MemberExpression[property.name='constructor']",
          "MemberExpression[property.value='constructor']",
          "MemberExpression[computed=true][property.type='TemplateLiteral'][property.quasis.0.value.cooked='constructor']",
          "Property[key.name='constructor']",
          "Property[key.value='constructor']",
          // a string 'constructor' anywhere, e.g. getOwnPropertyDescriptor(proto, 'constructor')
          "Literal[value='constructor']",
        ].join(', '),
        message:
          '.constructor reaches the Function constructor (eval) or Date: not allowed in the pipeline.',
      },
      {
        selector:
          'MemberExpression[object.name=/^(Object|Reflect)$/][property.name=/^getOwnPropertyDescriptors?$/]',
        message:
          'Property descriptors reach getters and constructors without naming them: not allowed in the pipeline.',
      },
      {
        selector:
          'CallExpression[callee.object.name=/^(Object|Reflect)$/][callee.property.name=/^(getOwnPropertyDescriptors?|getOwnPropertyNames|keys|values|entries|ownKeys)$/][arguments.0.name=/^(Math|Date|performance|crypto|process|Intl|Temporal)$/]',
        message:
          'Reading the properties of Math / Date / performance / crypto by reflection hides which one is used.',
      },
      {
        selector: "NewExpression[callee.name='Date'] > SpreadElement",
        message: message('new Date(...spread)'),
      },
      {
        selector: "MemberExpression[object.name='Date'][property.name=/^(apply|call|bind)$/]",
        message: message('Date.apply / call / bind'),
      },
      {
        selector: `MemberExpression[computed=false][property.name=/^(${CLOCK_OR_RANDOM_NAMES})$/]`,
        message: message('.random / .now / .getRandomValues / .randomUUID / .hrtime'),
      },
      {
        selector: `MemberExpression[computed=true][property.value=/^(${CLOCK_OR_RANDOM_NAMES})$/]`,
        message: message('Computed access to random / now / getRandomValues / randomUUID / hrtime'),
      },
      {
        selector: `MemberExpression[computed=true][object.name=/^(${AMBIENT_OBJECTS})$/][property.type!='Literal']`,
        message: message('Dynamic property access on Math/Date/performance/crypto/process'),
      },
      {
        selector: `Property[key.name=/^(${CLOCK_OR_RANDOM_NAMES})$/]`,
        message: message('Destructuring random / now / getRandomValues / randomUUID / hrtime'),
      },
      {
        selector: `Property[key.value=/^(${CLOCK_OR_RANDOM_NAMES})$/]`,
        message: message('Destructuring random / now / getRandomValues / randomUUID / hrtime'),
      },
      {
        selector: `VariableDeclarator[init.type='MemberExpression'][init.object.name=/^(${AMBIENT_OBJECTS})$/][init.property.name!=/^(PI|E|LN2|LN10|LOG2E|LOG10E|SQRT2|SQRT1_2)$/], AssignmentExpression[right.type='MemberExpression'][right.object.name=/^(${AMBIENT_OBJECTS})$/]`,
        message:
          'Do not alias a method of Math/Date/performance/crypto/process (`const P = Date.parse`): call it where it is used, so the rules above can see it.',
      },
      {
        selector: `VariableDeclarator[init.name=/^(${AMBIENT_OBJECTS})$/], AssignmentExpression[right.name=/^(${AMBIENT_OBJECTS})$/]`,
        message: 'Do not alias or destructure Math/Date/performance/crypto/process.',
      },
      {
        selector: "NewExpression[callee.name='Date'][arguments.length=0]",
        message: message('new Date() with no argument'),
      },
      {
        selector: "NewExpression[callee.property.name='Date'][arguments.length=0]",
        message: message('new Date() with no argument'),
      },
      {
        selector: "CallExpression[callee.name='Date'], CallExpression[callee.property.name='Date']",
        message: message('Date() called as a function'),
      },
    ],
  },
};

/** What the data worker (src/ui/data/pipeline.worker.ts) needs beyond the pipeline's rules, and
 * nothing more: `self`, to post its messages, and `performance.now()`, to time the stages it
 * reports (`timing`; the data, conformance and hashes do not depend on it). */
const WORKER_GLOBALS = ['self', 'performance'];
const NOW_SELECTOR = `MemberExpression[computed=false][property.name=/^(${CLOCK_OR_RANDOM_NAMES})$/]`;
const pipelineSyntax = (
  pipelineDeterminismConfig.rules!['no-restricted-syntax'] as [string, ...unknown[]]
).slice(1) as { selector: string; message: string }[];

/** The worker runs the pipeline in the site: every determinism rule of src/pipeline, except that
 * `self` may be used and `performance` may be used as `performance.now()` only.
 * performance.now() is for timing only: its value must never reach the data (seed, records,
 * conformance, hashes). Lint cannot tell the two uses apart; code review keeps it so. */
export const pipelineWorkerConfig: Linter.Config = {
  files: ['src/ui/data/pipeline.worker.ts', 'src/ui/data/rwd.worker.ts'],
  linterOptions: { noInlineConfig: true },
  plugins: { cancerlens: pipelinePlugin },
  rules: {
    ...pipelineDeterminismConfig.rules,
    'no-restricted-globals': [
      'error',
      ...RESTRICTED_GLOBALS.filter((g) => !WORKER_GLOBALS.includes(g.name)),
    ],
    'no-restricted-syntax': [
      'error',
      ...pipelineSyntax.map((x) =>
        x.selector === NOW_SELECTOR
          ? {
              ...x,
              selector: `${NOW_SELECTOR}:not([object.name='performance'][property.name='now'])`,
            }
          : x,
      ),
      {
        selector: "MemberExpression[object.name='performance'][property.name!='now']",
        message: 'The worker reads performance.now() only, to time its stages.',
      },
      {
        selector:
          "Identifier[name='performance']:not(MemberExpression[object.name='performance'][property.name='now'] > Identifier)",
        message: 'The worker reads performance.now() only, to time its stages.',
      },
      {
        selector: "MemberExpression[object.name='self']",
        message: 'The worker uses self to post messages only: self can reach Math / Date / crypto.',
      },
    ],
  },
};

/** The generator, the SDTM mapping, the ADaM derivation, the conformance rules and the cohort
 * pipeline (rwd/) work in integer days only (generate/dates.ts), so they may not touch Date at all: no time zone can leak in. */
export const generatorNoDateConfig: Linter.Config = {
  files: [
    'src/pipeline/generate/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}',
    'src/pipeline/sdtm/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}',
    'src/pipeline/adam/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}',
    'src/pipeline/conformance/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}',
    'src/pipeline/rwd/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}',
    'src/pipeline/run.ts',
  ],
  rules: {
    'no-restricted-globals': [
      'error',
      ...RESTRICTED_GLOBALS,
      {
        name: 'Date',
        message:
          'generate/, sdtm/, adam/, conformance/ and rwd/ use integer days (generate/dates.ts), never Date objects: no time zone can leak in.',
      },
      ...[
        'crypto',
        'queueMicrotask',
        'setTimeout',
        'setInterval',
        'setImmediate',
        'WeakRef',
        'FinalizationRegistry',
      ].map((name) => ({
        name,
        message: `${name} is entropy or deferred work; the generator is synchronous and seeded only.`,
      })),
    ],
  },
};
