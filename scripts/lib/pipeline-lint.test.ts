import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

// Lint fixtures with the project's real eslint.config.mjs, as if they lived in src/pipeline.
const eslint = new ESLint({ overrideConfigFile: 'eslint.config.mjs' });

async function messages(code: string, filePath = 'src/pipeline/fixture.ts') {
  const [result] = await eslint.lintText(code, { filePath });
  return result?.messages.filter((m) => m.severity === 2) ?? [];
}

const MUST_FAIL: Record<string, string> = {
  'Math.random': 'export const x = Math.random();',
  "Math['random']": "export const x = Math['random']();",
  'Math["random"]': 'export const x = Math["random"]();',
  'template-literal key': 'export const x = Math[`random`]();',
  'dynamic key': "const k = 'random'; export const x = Math[k]();",
  'destructure from Math': 'const { random } = Math; export const x = random();',
  'destructure with rename': 'const { random: r } = Math; export const x = r();',
  'alias Math': 'const M = Math; export const x = M.random();',
  'assign alias': 'let M; M = Math; export const x = M;',
  'globalThis.Math.random': 'export const x = globalThis.Math.random();',
  'window.crypto': 'export const x = window.crypto;',
  'Date.now': 'export const x = Date.now();',
  "Date['now']": "export const x = Date['now']();",
  'alias Date': 'const D = Date; export const x = D.now();',
  'new Date()': 'export const x = new Date();',
  'new Date (no parens)': 'export const x = new Date;',
  'new Date( ) spaced': 'export const x = new Date( );',
  'new Date(/* c */)': 'export const x = new Date(/* c */);',
  'new Date(\\n)': 'export const x = new Date(\n);',
  'Date() as function': 'export const x = Date();',
  'Date(x) as function': 'export const x = Date(0);',
  'globalThis.Date()': 'export const x = new globalThis.Date();',
  'performance.now': 'export const x = performance.now();',
  'crypto.getRandomValues': 'export const x = crypto.getRandomValues(new Uint8Array(1));',
  'crypto.randomUUID': 'export const x = crypto.randomUUID();',
  'process.hrtime': 'export const x = process.hrtime();',
  'process["hrtime"]': "export const x = process['hrtime']();",
  'eslint-disable cannot bypass':
    '// eslint-disable-next-line no-restricted-syntax\nexport const x = Math.random();',
};

Object.assign(MUST_FAIL, {
  getFullYear: 'export const f = (d: Date) => d.getFullYear();',
  getHours: 'export const f = (d: Date) => d.getHours();',
  getDay: 'export const f = (d: Date) => d.getDay();',
  getTimezoneOffset: 'export const f = (d: Date) => d.getTimezoneOffset();',
  setDate: 'export const f = (d: Date) => d.setDate(1);',
  setHours: 'export const f = (d: Date) => d.setHours(0);',
  toLocaleString: 'export const f = (d: Date) => d.toLocaleString();',
  toLocaleDateString: "export const f = (d: Date) => d.toLocaleDateString('en');",
  toLocaleString_number: 'export const f = (n: number) => n.toLocaleString();',
  "d['getHours']": "export const f = (d: Date) => d['getHours']();",
  localeCompare: 'export const f = (a: string, b: string) => a.localeCompare(b);',
  "a['localeCompare']": "export const f = (a: string, b: string) => a['localeCompare'](b);",
  eval: "export const x = eval('1');",
  'new Function': "export const x = new Function('return 1')();",
  'Function()': "export const x = Function('return 1')();",
  'setTimeout string': "setTimeout('1', 0);",
  'Reflect.get': "export const x = Reflect.get(Math, 'random');",
  'Reflect.construct': 'export const x = Reflect.construct(Date, []);',
  'import(variable)': "const p = '../ui'; export const x = import(p);",
  'import(template with expr)': 'const p = 1; export const x = import(`../${p}`);',
  'Intl.DateTimeFormat': 'export const x = new Intl.DateTimeFormat().format();',
  'Temporal.Now': 'export const x = Temporal.Now.instant();',
  'process.uptime': 'export const x = process.uptime();',
  'process.env': 'export const x = process.env;',
  'new Date(...[])': 'export const x = new Date(...[]);',
  'Date.call': 'export const x = Date.call(null);',
  'Date.apply': 'export const x = Date.apply(null, []);',
});

// Local-time Date construction and Date -> string conversions.
Object.assign(MUST_FAIL, {
  'new Date(y, m, d)': 'export const x = new Date(2020, 0, 1);',
  'new Date(y, m)': 'export const x = new Date(2020, 0);',
  'new Date(string, no zone)': "export const x = new Date('2020-01-01T00:00');",
  'new Date(string, seconds, no zone)': "export const x = new Date('2020-01-01T00:00:00');",
  'new Date(date-only string)': "export const x = new Date('2020-01-01');",
  'new Date(`template`)': 'export const x = new Date(`2020-01-01T00:00:00Z`);',
  'Date.parse(string, no zone)': "export const x = Date.parse('2020-01-01T00:00:00');",
  'Date.parse(variable)': 'export const f = (s: string) => Date.parse(s);',
  'Date.parse()': 'export const x = Date.parse();',
  'String(new Date(0))': 'export const x = String(new Date(0));',
  '`${new Date(0)}`': 'export const x = `${new Date(0)}`;',
  'new Date(0).toString()': 'export const x = new Date(0).toString();',
  "new Date(0) + ''": "export const x = new Date(0) + '';",
  "'' + new Date(0)": "export const x = '' + new Date(0);",
  'String(d), const d = new Date(0)': 'const d = new Date(0); export const x = String(d);',
  '`${d}`, let d = new Date(0)': 'let d = new Date(0); d = new Date(1); export const x = `${d}`;',
  '(d: Date) => String(d)': 'export const f = (d: Date) => String(d);',
  '(d: Date) => `${d}`': 'export const f = (d: Date) => `at ${d}`;',
  '(d: Date) => d.toString()': 'export const f = (d: Date) => d.toString();',
  "(d: Date | null) => d + ''": "export const f = (d: Date | null) => d + '';",
  'function f(d: Date) { return String(d) }': 'export function f(d: Date) { return String(d); }',
  'Date.prototype.toString': 'export const x = Date.prototype.toString.call(new Date(0));',
  'Error = class {}': 'Error = class {} as unknown as ErrorConstructor;',
  'Error.prepareStackTrace =': 'Error.prepareStackTrace = () => "";',
  'Error.stackTraceLimit =': 'Error.stackTraceLimit = 0;',
  "Error['stackTraceLimit'] =": "Error['stackTraceLimit'] = 0;",
  'Error.captureStackTrace': 'export const f = (o: object) => Error.captureStackTrace(o);',
  'performance.timeOrigin': 'export const x = performance.timeOrigin;',
  "performance.mark('x')": "export const x = performance.mark('x').startTime;",
  'performance as a value': 'export const p = [performance][0];',
  '[].constructor.constructor': "export const x = [].constructor.constructor('return 1')();",
  "(() => 0)['constructor']['constructor']":
    "export const x = (() => 0)['constructor']['constructor']('return 1')();",
  // Any .constructor, also a single one (an arrow function's is Function).
  '(() => 0).constructor + process.getBuiltinModule("perf_hooks")':
    'export const x = (() => 0).constructor(\'return process.getBuiltinModule("perf_hooks").performance.timeOrigin\')();',
  '(() => 0).constructor + process.getBuiltinModule("vm")':
    'export const x = (() => 0).constructor(\'return process.getBuiltinModule("vm").runInNewContext("Date.now()")\')();',
  "(() => 0)['constructor']": "export const F = (() => 0)['constructor'];",
  'getOwnPropertyDescriptor(proto, "constructor") + process.report':
    "export const F = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(() => 0), 'constructor')!.value;",
  'getOwnPropertyDescriptor of anything':
    'export const d = (o: object) => Object.getOwnPropertyDescriptors(o);',
  "Reflect.getOwnPropertyDescriptor(x, 'y')":
    "export const d = (o: object) => Reflect.getOwnPropertyDescriptor(o, 'y');",
  "the string 'constructor'": "const k = 'constructor'; export const x = k;",
  '(() => 0)[`constructor`]': 'export const F = (() => 0)[`constructor`];',
  'new Date(0).constructor': 'export const D = new Date(0).constructor;',
  'const { constructor } = ...': 'const { constructor: F } = () => 0; export const x = F;',
  'getOwnPropertyDescriptor(Math, ...)':
    "export const x = Object.getOwnPropertyDescriptor(Math, 'floor');",
  'Object.getOwnPropertyNames(Date)': 'export const x = Object.getOwnPropertyNames(Date);',
  // A string that only adds up to 'constructor' once evaluated.
  "[['constr','uctor'].join('')] -> Intl resolvedOptions().timeZone":
    "export const F = (Object.getPrototypeOf(() => 0))[['constr', 'uctor'].join('')];",
  "'constr' + 'uctor'": "export const F = (() => 0)['constr' + 'uctor'];",
  "('con' + 'str') + 'uctor'": "const k = ('con' + 'str') + 'uctor'; export const x = k;",
  '`constr${"uctor"}`': "export const F = (() => 0)[`constr${'uctor'}`];",
  "['c','o','nstructor'].join('')": "export const k = ['c', 'o', 'nstructor'].join('');",
  "'constr'.concat('uctor')": "export const k = 'constr'.concat('uctor');",
  "['constructor'].join()": "export const k = ['constructor'].join();",
  // A key built from consts that adds up to 'constructor' (the route to the Function constructor
  // used to reach local-time Date construction, Date.parse and Intl formatting).
  "const head = 'constr'; head + 'uctor'":
    "const head = 'constr'; const key = head + 'uctor'; export const F = (() => 0)[key];",
  "const a = 'constr'; `${a}uctor`":
    "const a = 'constr'; const b = `${a}uctor`; export const F = (() => 0)[b];",
  'new X.Date(2020, 0, 1)': 'const X = { Date: 0 }; export const x = new X.Date(2020, 0, 1);',
  "Date['parse'](s)": "export const f = (s: string) => Date['parse'](s);",
  'Intl.DateTimeFormat format(0)':
    "export const x = new Intl.DateTimeFormat('en-US', { hour: 'numeric' }).format(0);",
  'Intl.NumberFormat': 'export const x = new Intl.NumberFormat().format(1);',
  'const P = Date.parse': 'const P = Date.parse; export const f = (s: string) => P(s);',
  'let P; P = Date.parse': 'let P; P = Date.parse; export const x = P;',
  'const f = Math.floor (an alias hides the call)':
    'const f = Math.floor; export const x = f(1.5);',
  "defineProperty(Error, 'prepareStackTrace')":
    "Object.defineProperty(Error, 'prepareStackTrace', { value: () => '' });",
});

// Not caught by lint on purpose: the runtime trap (determinism-trap.test.ts) is the guarantee.
const LEFT_TO_RUNTIME_TRAP: Record<string, string> = {
  "[Math][0]['ran'+'dom']()": "export const x = [Math][0]['ran' + 'dom']();",
  // Without type information lint cannot know these values are Dates. The generator does not
  // use Date objects at all, and the two-time-zone golden hash test is the backstop.
  'String(x) on an untyped value': 'export const f = (x: unknown) => String(x);',
  'obj.when.toString()': 'export const f = (o: { when: Date }) => o.when.toString();',
  'new Date(variable string)': 'export const f = (s: string) => new Date(s);',
};

const MUST_PASS: Record<string, string> = {
  getUTCFullYear: 'export const f = (d: Date) => d.getUTCFullYear();',
  getUTCHours: 'export const f = (d: Date) => d.getUTCHours();',
  setUTCDate: 'export const f = (d: Date) => d.setUTCDate(1);',
  toISOString: 'export const f = (d: Date) => d.toISOString();',
  getTime: 'export const f = (d: Date) => d.getTime();',
  'explicit comparison function':
    'export const f = (a: string[]) => a.sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));',
  'new Date(number)': 'export const x = new Date(0);',
  'new Date(string)': "export const x = new Date('2020-01-01T00:00:00Z');",
  'new Date(variable)': 'export const f = (t: number) => new Date(t);',
  'new Date(string with +09:00)': "export const x = new Date('2020-01-01T00:00:00+09:00');",
  'Date.parse(string with -05:00)': "export const x = Date.parse('2020-01-01T00:00:00-05:00');",
  'new Date(0).toISOString()': 'export const x = new Date(0).toISOString();',
  'String(number)': 'export const x = String(1);',
  'n.toString() on a number': 'export const f = (n: number) => n.toString(16);',
  '`${n}` on a number': 'export const f = (n: number) => `${n} mm`;',
  "(d: Date) => d.toISOString() + ''": "export const f = (d: Date) => d.toISOString() + '';",
  'Error as a value': "export const f = () => new Error('x');",
  'Date.UTC': 'export const x = Date.UTC(2020, 0, 1);',
  'Date.parse': "export const x = Date.parse('2020-01-01T00:00:00Z');",
  'comment mentions': '// never use Math.random, Date.now or new Date()\nexport const x = 1;',
  'block comment mentions': '/* performance.now() crypto.randomUUID() */\nexport const x = 1;',
  'string mentions': "export const x = 'Math.random() and Date.now()';",
  'template string mentions': 'export const x = `new Date()`;',
  'Math.floor': 'export const x = Math.floor(1.5);',
  'const tau = 2 * Math.PI (a constant, not a method)':
    'const tau = Math.PI; export const x = 2 * tau;',
  'join and + of other strings': "export const k = ['a', 'b'].join('-') + 'c' + `d${'e'}`;",
  "'constructor' only with a run-time part": 'export const f = (x: string) => `constr${x}`;',
  "a let that only starts as 'constr'": "let h = 'constr'; h = 'x'; export const k = h + 'uctor';",
  'a class constructor (not a .constructor access)':
    'export class R { s: number; constructor(s: number) { this.s = s; } }',
};

describe('src/pipeline determinism rules', () => {
  for (const [name, code] of Object.entries(MUST_FAIL)) {
    it(`blocks: ${name}`, async () => {
      expect((await messages(code)).length).toBeGreaterThan(0);
    });
  }

  for (const [name, code] of Object.entries(MUST_PASS)) {
    it(`allows: ${name}`, async () => {
      expect(await messages(code)).toEqual([]);
    });
  }

  for (const [name, code] of Object.entries(LEFT_TO_RUNTIME_TRAP)) {
    it(`documented gap (runtime trap covers it): ${name}`, async () => {
      expect(await messages(code)).toEqual([]);
    });
  }

  it('src/engine gets every determinism rule of src/pipeline (blocked and allowed alike)', async () => {
    for (const file of ['src/engine/fixture.ts', 'src/engine/query/nested/fixture.tsx']) {
      for (const [name, code] of Object.entries(MUST_FAIL))
        expect((await messages(code, file)).length, `${file}: ${name}`).toBeGreaterThan(0);
      for (const [name, code] of Object.entries(MUST_PASS))
        expect(await messages(code, file), `${file}: ${name}`).toEqual([]);
    }
  });

  it('rejects import(variable) in src/engine too', async () => {
    const m = await messages("const p = '../ui'; export const x = import(p);", 'src/engine/f.ts');
    expect(m.length).toBeGreaterThan(0);
  });

  it('allows import("literal") and import with a template in src/i18n', async () => {
    expect(await messages("export const x = import('./a.json');", 'src/engine/f.ts')).toEqual([]);
    expect(
      await messages('const l = 1; export const x = import(`./${l}.json`);', 'src/i18n/f.ts'),
    ).toEqual([]);
  });

  it('does not apply outside src/pipeline', async () => {
    expect(await messages('export const x = Math.random();', 'src/ui/fixture.ts')).toEqual([]);
  });

  it('src/pipeline/sdtm may not use Date at all either (integer days only)', async () => {
    const sdtm = 'src/pipeline/sdtm/fixture.ts';
    expect(
      (await messages('export const x = new Date(0).toISOString();', sdtm)).length,
    ).toBeGreaterThan(0);
    expect((await messages('export const f = (d: number) => d + 1;', sdtm)).length).toBe(0);
  });

  it('the local-time and locale rules apply in every folder of src/pipeline', async () => {
    for (const file of [
      'src/pipeline/conformance/fixture.ts',
      'src/pipeline/fixture.ts',
      'src/pipeline/any/nested/fixture.ts',
    ]) {
      for (const code of [
        'export const x = new Date(2020, 0, 1);',
        "export const x = Date.parse('2020-01-01T00:00:00');",
        "export const x = new Intl.DateTimeFormat('en-US').format(0);",
        "const head = 'constr'; const key = head + 'uctor'; export const F = (() => 0)[key];",
      ]) {
        expect((await messages(code, file)).length, `${file}: ${code}`).toBeGreaterThan(0);
      }
    }
  });

  it('src/pipeline/conformance may not use Date at all (integer days only)', async () => {
    const f = 'src/pipeline/conformance/fixture.ts';
    expect((await messages('export const x = Date.UTC(2020, 0, 1);', f)).length).toBeGreaterThan(0);
    expect((await messages('export const f = (d: number) => d + 1;', f)).length).toBe(0);
  });

  it('src/pipeline/generate may not use Date at all (integer days only)', async () => {
    const gen = 'src/pipeline/generate/fixture.ts';
    expect(
      (await messages('export const x = new Date(0).toISOString();', gen)).length,
    ).toBeGreaterThan(0);
    expect(
      (await messages('export const f = (d: number) => Date.UTC(2020, 0, d);', gen)).length,
    ).toBeGreaterThan(0);
    expect(await messages('export const x = new Date(0).toISOString();')).toEqual([]);
    expect((await messages('export const x = Math.random();', gen)).length).toBeGreaterThan(0);
    expect((await messages('export const x = globalThis;', gen)).length).toBeGreaterThan(0);
    for (const code of [
      'queueMicrotask(() => 0);',
      'setTimeout(() => 0, 0);',
      'export const w = new WeakRef({});',
      'export const x = crypto.subtle;',
    ]) {
      expect((await messages(code, gen)).length).toBeGreaterThan(0);
    }
  });

  it('the cohort pipeline (src/pipeline/rwd/) gets the same no-Date rule', async () => {
    const rwd = 'src/pipeline/rwd/fixture.ts';
    expect(
      (await messages('export const f = (d: number) => Date.UTC(2020, 0, d);', rwd)).length,
    ).toBeGreaterThan(0);
    expect((await messages('export const x = Math.random();', rwd)).length).toBeGreaterThan(0);
    expect((await messages('setTimeout(() => 0, 0);', rwd)).length).toBeGreaterThan(0);
  });

  it('also applies to .tsx files', async () => {
    const m = await messages('export const x = Math.random();', 'src/pipeline/fixture.tsx');
    expect(m.length).toBeGreaterThan(0);
  });
});

describe('the data worker and its protocol (the generation path in the site)', () => {
  const WORKER = 'src/ui/data/pipeline.worker.ts';
  it('src/ui/data/protocol.ts gets every determinism rule of src/pipeline', async () => {
    for (const [name, code] of Object.entries(MUST_FAIL))
      expect((await messages(code, 'src/ui/data/protocol.ts')).length, name).toBeGreaterThan(0);
  });
  it('the worker may post through self and time its stages with performance.now()', async () => {
    const code =
      'const scope = self as unknown as { postMessage(m: unknown): void };\n' +
      'const t0 = performance.now();\nscope.postMessage({ t: performance.now() - t0 });\n';
    expect(await messages(code, WORKER)).toEqual([]);
  });
  const WORKER_FAIL: Record<string, string> = {
    'performance.timeOrigin': 'export const x = performance.timeOrigin;',
    'alias performance': 'const p = performance; export const x = p.now();',
    'performance as a value': 'export const x = [performance];',
    'self.Math': 'export const x = self.Math.random();',
  };
  for (const [name, code] of Object.entries({ ...MUST_FAIL, ...WORKER_FAIL })) {
    if (name === 'performance.now') continue;
    it(`the worker rejects ${name}`, async () => {
      expect((await messages(code, WORKER)).length).toBeGreaterThan(0);
    });
  }
  it('the cohort worker and its protocol get the same rules', async () => {
    const code =
      'const scope = self as unknown as { postMessage(m: unknown): void };\n' +
      'const t0 = performance.now();\nscope.postMessage({ t: performance.now() - t0 });\n';
    expect(await messages(code, 'src/ui/data/rwd.worker.ts')).toEqual([]);
    for (const [name, code] of Object.entries({ ...MUST_FAIL, ...WORKER_FAIL })) {
      if (name === 'performance.now') continue;
      expect((await messages(code, 'src/ui/data/rwd.worker.ts')).length, name).toBeGreaterThan(0);
    }
    for (const [name, code] of Object.entries(MUST_FAIL))
      expect((await messages(code, 'src/ui/data/rwd-protocol.ts')).length, name).toBeGreaterThan(0);
  });
});
