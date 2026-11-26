import type { Linter } from 'eslint';

/**
 * First line of defence for determinism in src/pipeline/**: AST rules that block the common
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

export const engineImportConfig: Linter.Config = {
  files: ['src/engine/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}'],
  rules: { 'no-restricted-syntax': ['error', DYNAMIC_IMPORT] },
};

const message = (what: string) =>
  `${what} is non-deterministic. Derive values from the seed (and fixed epochs) instead.`;

export const pipelineDeterminismConfig: Linter.Config = {
  files: ['src/pipeline/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}'],
  // An eslint-disable comment must not be able to switch these rules off.
  linterOptions: { noInlineConfig: true },
  rules: {
    'no-eval': 'error',
    'no-new-func': 'error',
    'no-implied-eval': 'error',
    'no-restricted-globals': [
      'error',
      ...['globalThis', 'window', 'self'].map((name) => ({
        name,
        message: `${name} can reach Math/Date/crypto without naming them; import what you need.`,
      })),
      ...['Reflect', 'Function', 'Intl', 'Temporal', 'process'].map((name) => ({
        name,
        message: `${name} is reflection, the clock or the environment: not allowed in the pipeline.`,
      })),
    ],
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
