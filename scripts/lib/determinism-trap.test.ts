import { describe, expect, it } from 'vitest';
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
  'crypto.getRandomValues': () => crypto.getRandomValues(new Uint8Array(4)),
  'crypto.randomUUID': () => crypto.randomUUID(),
  'process.hrtime': () => process.hrtime(),
  'process.hrtime.bigint': () => process.hrtime.bigint(),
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

  const MUST_FAIL: Record<string, string> = {
    'const D = [Date][0] (reviewer T1 bypass)': 'capture-date',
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
  };
  for (const [name, file] of Object.entries(MUST_FAIL)) {
    it(`throws: ${name}`, async () => {
      await expect(assertDeterministicModule<Mod>(fixture(file), (m) => m.run())).rejects.toThrow(
        /Determinism trap|stableSerialize/,
      );
    });
  }

  it('leaves the real globals intact afterwards', async () => {
    await expect(
      assertDeterministicModule<Mod>(fixture('capture-date'), (m) => m.run()),
    ).rejects.toThrow();
    expect(new Date().getTime()).toBeGreaterThan(0);
    expect(typeof Math.random()).toBe('number');
    expect(new (Date.prototype.constructor as DateConstructor)(0).getTime()).toBe(0);
  });
});
