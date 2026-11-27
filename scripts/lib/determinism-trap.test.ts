import { describe, expect, it } from 'vitest';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertDeterministic,
  assertDeterministicModule,
  hashOf,
  runUnderTrap,
  stableSerialize,
} from './determinism-trap.ts';

const fixture = (name: string) =>
  fileURLToPath(new URL(`./fixtures/trap/${name}.ts`, import.meta.url));
type Mod = { run: () => unknown };

// A seeded generator written the way pipeline code must be: the method is called next(), not random().
function makeRng(seed: number) {
  let s = seed >>> 0;
  return {
    next(): number {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

describe('clean functions pass', () => {
  it('seeded generator, explicit dates, Date.UTC and Date.parse', () => {
    const run = () => {
      const rng = makeRng(42);
      return {
        xs: [rng.next(), rng.next(), rng.next()],
        d: new Date(0).toISOString(),
        e: new Date('2020-01-01T00:00:00Z').getTime(),
        u: Date.UTC(2020, 0, 1),
        p: Date.parse('2020-01-01T00:00:00Z'),
        isDate: new Date(1) instanceof Date,
      };
    };
    expect(assertDeterministic(run)).toMatch(/^[0-9a-f]{64}$/);
    expect(assertDeterministic(run)).toBe(hashOf(run()));
  });
});

const MUST_THROW: Record<string, () => unknown> = {
  'Math.random': () => Math.random(),
  "Math['random']": () => (Math as unknown as Record<string, () => number>)['random']!(),
  "[Math][0]['ran'+'dom']()": () =>
    ([Math] as unknown as Record<string, () => number>[])[0]!['ran' + 'dom']!(),
  'stored reference to Math.random': () => {
    const f = Math.random;
    return f();
  },
  'Reflect.get(Math, "random")': () => (Reflect.get(Math, 'random') as () => number)(),
  'Date.now': () => Date.now(),
  "Date['now']": () => (Date as unknown as Record<string, () => number>)['now']!(),
  'new Date()': () => new Date(),
  'new Date(...[])': () => new Date(...([] as unknown as [])),
  'Reflect.construct(Date, [])': () => Reflect.construct(Date, []),
  'Date() as function': () => (Date as unknown as () => string)(),
  'Date.call(null)': () => (Date as unknown as { call(t: null): string }).call(null),
  'performance.now': () => performance.now(),
  'performance.timeOrigin': () => performance.timeOrigin,
  "performance.mark('x')": () => performance.mark('x'),
  'Intl.DateTimeFormat().format()': () => new Intl.DateTimeFormat('en-US').format(),
  'crypto.getRandomValues': () => crypto.getRandomValues(new Uint8Array(4)),
  'crypto.randomUUID': () => crypto.randomUUID(),
  'process.hrtime': () => process.hrtime(),
  'process.hrtime.bigint': () => process.hrtime.bigint(),
  'process.getBuiltinModule': () => process.getBuiltinModule('node:perf_hooks'),
  'process.uptime': () => process.uptime(),
  'process.cpuUsage': () => process.cpuUsage(),
  'process.memoryUsage': () => process.memoryUsage(),
  'process.report.getReport': () => process.report.getReport(),
  'new Date(0).getTimezoneOffset()': () => new Date(0).getTimezoneOffset(),
  'new Date(0).getHours()': () => new Date(0).getHours(),
  'new Date(0).getDate()': () => new Date(0).getDate(),
  'String(new Date(0))': () => String(new Date(0)),
  'template literal of a Date': () => `${new Date(0)}`,
  'new Date(0).toLocaleString()': () => new Date(0).toLocaleString(),
  'new Date(0).toTimeString()': () => new Date(0).toTimeString(),
  'new Date(0).toDateString()': () => new Date(0).toDateString(),
  'new Date(0).setHours(0)': () => new Date(0).setHours(0),
  'process.pid': () => process.pid,
  'process.ppid': () => process.ppid,
  'Intl.DateTimeFormat().resolvedOptions().timeZone': () =>
    new Intl.DateTimeFormat().resolvedOptions().timeZone,
  'Intl.NumberFormat().resolvedOptions().locale': () =>
    new Intl.NumberFormat().resolvedOptions().locale,
};

describe('trap fires on every clock and random source, however it is spelled', () => {
  for (const [name, fn] of Object.entries(MUST_THROW)) {
    it(`throws: ${name}`, () => {
      expect(() => runUnderTrap(fn)).toThrow(/Determinism trap/);
    });
  }
});

describe('trap is removed afterwards', () => {
  it('restores everything after a clean run and after a throwing run', () => {
    runUnderTrap(() => 1);
    expect(() => runUnderTrap(() => Math.random())).toThrow();
    expect(typeof Math.random()).toBe('number');
    expect(Date.now()).toBeGreaterThan(0);
    expect(new Date().getTime()).toBeGreaterThan(0);
    expect(typeof performance.now()).toBe('number');
    expect(crypto.randomUUID()).toMatch(/^[0-9a-f-]{36}$/);
    expect(process.hrtime()).toHaveLength(2);
    expect(Date).toBe(globalThis.Date);
  });
});

describe('same input, same output', () => {
  it('fails when two runs differ without touching a trapped API', () => {
    let counter = 0;
    expect(() => assertDeterministic(() => ({ n: counter++ }))).toThrow(/Not deterministic/);
  });

  it('serializes independent of key order', () => {
    expect(stableSerialize({ b: 1, a: { d: 2, c: 3 } })).toBe(
      stableSerialize({ a: { c: 3, d: 2 }, b: 1 }),
    );
    expect(hashOf({ a: 1, b: 2 })).toBe(hashOf({ b: 2, a: 1 }));
    expect(hashOf([1, 2])).not.toBe(hashOf([2, 1]));
  });
});

describe('async functions are rejected', () => {
  it('a Promise result', () => {
    expect(() => runUnderTrap(async () => 1)).toThrow(/must be synchronous/);
  });
  it('a thenable result', () => {
    expect(() => runUnderTrap(() => ({ then() {} }))).toThrow(/must be synchronous/);
  });
});

describe('stableSerialize accepts only what plain JSON can express', () => {
  const circular: Record<string, unknown> = {};
  circular['self'] = circular;
  class Point {
    x = 1;
  }
  const REJECTED: Record<string, unknown> = {
    Map: new Map([['a', 1]]),
    Set: new Set([1]),
    Date: new Date(0),
    function: () => 1,
    undefined: undefined,
    'undefined property': { a: undefined },
    'array hole': [1, , 3],
    NaN: Number.NaN,
    Infinity: Infinity,
    '-Infinity': -Infinity,
    '-0': -0,
    'nested -0': { a: [-0] },
    symbol: Symbol('s'),
    'symbol key': { [Symbol('k')]: 1 },
    bigint: 1n,
    'class instance': new Point(),
    Promise: Promise.resolve(1),
    'typed array': new Uint8Array([1]),
    circular,
  };
  for (const [name, value] of Object.entries(REJECTED)) {
    it(`throws: ${name}`, () => {
      expect(() => stableSerialize(value)).toThrow(/stableSerialize/);
    });
  }

  it('accepts null, booleans, strings, finite numbers, arrays, plain objects', () => {
    expect(stableSerialize({ b: [1, 'x', true, null, 0, -1.5], a: Object.create(null) })).toBe(
      '{"a":{},"b":[1,"x",true,null,0,-1.5]}',
    );
  });

  it('keeps look-alikes apart (old sentinel collisions)', () => {
    expect(() => hashOf([undefined])).toThrow();
    expect(hashOf(['__undefined__'])).not.toBe(hashOf(['__Infinity__']));
    expect(hashOf(['1n'])).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('assertDeterministicModule: module is imported fresh under the trap', () => {
  it('passes for clean modules, including a module-level Date alias used with an argument', async () => {
    expect(await assertDeterministicModule<Mod>(fixture('clean'), (m) => m.run())).toMatch(
      /^[0-9a-f]{64}$/,
    );
    expect(await assertDeterministicModule<Mod>(fixture('clean-rng'), (m) => m.run())).toMatch(
      /^[0-9a-f]{64}$/,
    );
  });

  it('passes for a clean two-file module (static import, top-level code in both)', async () => {
    expect(await assertDeterministicModule<Mod>(fixture('clean-multi-a'), (m) => m.run())).toMatch(
      /^[0-9a-f]{64}$/,
    );
  });

  const MUST_FAIL: Record<string, string> = {
    'const D = [Date][0] (captured at top level)': 'capture-date',
    'const rand = Math.random at top level': 'capture-random',
    'const now = Date.now at top level': 'capture-now',
    'performance.now.bind(performance) at top level': 'capture-perf',
    "[Math][0]['ran'+'dom'] at top level": 'capture-obfuscated',
    'new Date.prototype.constructor()': 'prototype-constructor',
    'new (new Date(0).constructor)()': 'instance-constructor',
    'Object.getPrototypeOf(date).constructor.now()': 'proto-chain-now',
    'Temporal.Now.instant()': 'temporal',
    'async run()': 'async-fn',
    'thenable result': 'thenable',
    'Math.random() in module top-level code': 'toplevel-random',
    // Bypasses that forge or route around the stack check: each must still throw.
    'caller is a function named node_modules': 'bypass-fn-named-node-modules',
    "caller's name forged as 'x (node:x)'": 'bypass-fake-frame-name',
    'Error.prepareStackTrace returns a forged stack': 'bypass-prepare-stack-trace',
    'Error.prepareStackTrace as an accessor that ignores writes': 'bypass-prepare-accessor',
    'Error.stackTraceLimit = 0': 'bypass-stack-trace-limit',
    'global Error replaced by a class with forged hooks': 'bypass-replace-global-error',
    'Error.captureStackTrace replaced': 'bypass-capture-stack-trace',
    'structuredClone getter is Math.random': 'bypass-structured-clone',
    'Date.now via structuredClone, stable output': 'bypass-structured-clone-now',
    'new URL({ toString: Math.random })': 'bypass-url',
    'URLSearchParams value with toString = Math.random': 'bypass-url-search-params',
    'TextEncoder.encode({ toString: Math.random })': 'bypass-text-encoder',
    // Clocks that do not go through a trapped function.
    'performance.timeOrigin (a value, not a call)': 'bypass-time-origin',
    'performance.timeOrigin + mark().startTime, coarsened to days': 'bypass-performance-mark',
    '[].constructor.constructor -> Intl format() of "now"': 'bypass-function-ctor-intl',
    'Intl formatToParts() without a date': 'bypass-format-to-parts',
    // Exits to a builtin module or a new realm, and other routes to the Function constructor.
    '(() => 0).constructor -> process.getBuiltinModule("perf_hooks")': 'bypass-builtin-perf-hooks',
    '(() => 0).constructor -> process.getBuiltinModule("vm").runInNewContext': 'bypass-builtin-vm',
    'node:vm imported statically: runInNewContext (named) and Script (default)': 'bypass-vm-import',
    'new vm.Script(...).runInNewContext()': 'bypass-vm-script',
    'getOwnPropertyDescriptor(proto, "constructor") -> process.report.getReport()':
      'bypass-descriptor-report',
    'getOwnPropertyDescriptor(proto, "constructor") -> process.uptime()':
      'bypass-descriptor-uptime',
    "proto[['constr','uctor'].join('')] -> Intl resolvedOptions().timeZone":
      'bypass-joined-constructor-tz',
    "proto[['constr','uctor'].join('')] -> process.pid": 'bypass-joined-constructor-pid',
    "proto['constr' + 'uctor'] built from a const -> new Date(0).getTimezoneOffset()":
      'bypass-const-concat-tz',
    'String(new Date(0)) and getHours() through the Function constructor':
      'bypass-date-local-string',
    // Local-time construction and locale formatting, each through the Function constructor.
    'new Date(2020, 0, 1) (local time)': 'bypass-date-local-ctor',
    'Date.parse("2020-01-01T00:00:00") (no zone)': 'bypass-date-parse-local',
    'new Date("2020-01-01T00:00") (no zone)': 'bypass-date-string-local',
    'Intl.DateTimeFormat format(0) with an explicit date': 'bypass-intl-format-date',
    'Intl.NumberFormat format()': 'bypass-intl-number',
    'toLocaleString() and localeCompare()': 'bypass-locale-methods',
    'Intl.Collator compare': 'bypass-intl-prototype-format',
    'Intl prototype getter called without the constructor': 'bypass-intl-prototype-getter',
    'Temporal.PlainDate toLocaleString()': 'bypass-temporal-locale',
    'Intl.DateTimeFormat.supportedLocalesOf()': 'bypass-intl-supported-locales',
  };
  for (const [name, file] of Object.entries(MUST_FAIL)) {
    it(`throws: ${name}`, async () => {
      await expect(assertDeterministicModule<Mod>(fixture(file), (m) => m.run())).rejects.toThrow(
        /Determinism trap|stableSerialize/,
      );
    });
  }

  // Documented limits (src/pipeline/README.md): proven here to pass, so the README stays honest.
  const KNOWN_GAPS: Record<string, string> = {
    'a microtask scheduled by run() executes after the trap is removed': 'gap-microtask',
  };
  for (const [name, file] of Object.entries(KNOWN_GAPS)) {
    it(`known gap, not caught: ${name}`, async () => {
      expect(await assertDeterministicModule<Mod>(fixture(file), (m) => m.run())).toMatch(
        /^[0-9a-f]{64}$/,
      );
    });
  }

  it('a project module inside a folder named node_modules is not tooling', async () => {
    // Generated at test time: git ignores every node_modules folder, so it cannot be committed.
    const dir = fileURLToPath(new URL('./fixtures/trap/.generated/node_modules/', import.meta.url));
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'clock.ts');
    writeFileSync(
      file,
      // Top-level code: while the module is evaluated the only other frames are vitest's.
      "const now = ([Date][0] as unknown as Record<string, () => number>)['n' + 'ow']!;\n" +
        'const day = Math.floor(now() / 864e5);\n' +
        'export const run = () => ({ day });\n',
    );
    try {
      await expect(assertDeterministicModule<Mod>(file, (m) => m.run())).rejects.toThrow(
        /Determinism trap/,
      );
    } finally {
      rmSync(fileURLToPath(new URL('./fixtures/trap/.generated/', import.meta.url)), {
        recursive: true,
        force: true,
      });
    }
  });

  it('performance and Intl work again after the trap, and tooling may use them inside it', () => {
    runUnderTrap(() => 1);
    expect(performance.timeOrigin).toBeGreaterThan(0);
    expect(typeof new Intl.DateTimeFormat('en-US').format()).toBe('string');
    expect(globalThis.performance).toBe(performance);
    expect(typeof new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('string');
    expect(typeof new Date(0).getTimezoneOffset()).toBe('number');
    expect(String(new Date(0))).toMatch(/1970|1969/);
    expect(Object.getOwnPropertyDescriptor(process, 'pid')).toMatchObject({ value: process.pid });
  });

  it('Date from a number, a zoned string and Date.UTC still work under the trap', () => {
    expect(
      runUnderTrap(() => [
        new Date(0).getTime(),
        new Date('2020-01-01T00:00:00Z').getTime(),
        new Date('2020-01-01T09:00:00+09:00').getTime(),
        Date.parse('2020-01-01T00:00:00Z'),
        Date.UTC(2020, 0, 1),
        new Date(new Date(5)).getTime(),
      ]),
    ).toEqual([0, 1577836800000, 1577836800000, 1577836800000, 1577836800000, 5]);
  });

  it('leaves the real globals intact afterwards', async () => {
    await expect(
      assertDeterministicModule<Mod>(fixture('capture-date'), (m) => m.run()),
    ).rejects.toThrow();
    expect(new Date().getTime()).toBeGreaterThan(0);
    expect(typeof Math.random()).toBe('number');
    expect(new (Date.prototype.constructor as DateConstructor)(0).getTime()).toBe(0);
  });

  it('restores Error after the stack-forging fixtures', async () => {
    const before = [Error, Error.captureStackTrace, Error.stackTraceLimit] as const;
    const proto = Object.getOwnPropertyDescriptor(Error, 'prepareStackTrace');
    for (const f of [
      'bypass-replace-global-error',
      'bypass-prepare-accessor',
      'bypass-stack-trace-limit',
    ]) {
      await expect(assertDeterministicModule<Mod>(fixture(f), (m) => m.run())).rejects.toThrow(
        /Determinism trap/,
      );
    }
    expect([Error, Error.captureStackTrace, Error.stackTraceLimit]).toEqual(before);
    expect(Object.getOwnPropertyDescriptor(Error, 'prepareStackTrace')).toEqual(proto);
  });
});
