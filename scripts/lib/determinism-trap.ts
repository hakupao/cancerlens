import { createHash } from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, resolve, sep } from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { vi } from 'vitest';

/**
 * Runtime determinism trap: the final guarantee behind the static lint rules for src/pipeline.
 *
 * While code runs under the trap, every clock and random source below throws as soon as project
 * code calls it, however the call was spelled (`Math['ran' + 'dom']()`, `[Math][0].random()`, ...)
 * and however it was routed (through a Node callback, a renamed function, a forged stack).
 * Calls made by the test runner itself still work; see `calledFromTooling` for the rule.
 * Everything is restored afterwards, also when the code throws.
 *
 * Trapped: Math.random, Date.now, `new Date()` / `Date()` with no argument, local-time
 * construction (`new Date(y, m, ...)`, `new Date(string)` and `Date.parse(string)` without `Z` or
 * an offset; `new Date(number)` works; Date.prototype.constructor is swapped too), every
 * local-time / locale method of Date.prototype (getTimezoneOffset, getHours, setDate, toString,
 * toLocale*, ...), Temporal.Now.*, every property of `performance` (the global is a Proxy), all
 * of Intl (every service constructor, its static functions such as supportedLocalesOf, every
 * prototype method and getter: format, formatToParts, compare, resolvedOptions, ...) and the
 * built-in methods that format through it (Number / BigInt / Array / Temporal toLocaleString,
 * String localeCompare / toLocale*Case),
 * crypto.getRandomValues, crypto.randomUUID, process.hrtime(.bigint), process.uptime /
 * cpuUsage / memoryUsage / resourceUsage, process.report.getReport, process.pid / ppid; and the two exits
 * to an untrapped realm or module: process.getBuiltinModule / process.binding, and the `node:vm`
 * entry points (runInNewContext, runInContext, runInThisContext, createContext, compileFunction,
 * Script, measureMemory).
 *
 * The trap is not a sandbox. It stops nondeterminism that slips in by accident, not code written
 * to defeat it.
 *
 * References taken at module top level (`const D = [Date][0]`, `const rand = Math.random`)
 * only get trapped if the module is loaded AFTER the trap is installed. So test generators
 * with `assertDeterministicModule`, which installs the trap, resets the module registry and
 * imports the module fresh for every run. `assertDeterministic` (function only) cannot see
 * references the module captured at load time; use it for plain helpers only.
 *
 * Generators must be synchronous and return plain JSON data (see `stableSerialize`).
 */

type Restore = () => void;

function patch(target: object, key: string, replacement: unknown): Restore {
  const original = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, {
    value: replacement,
    writable: true,
    configurable: true,
    enumerable: original?.enumerable ?? true,
  });
  return () => {
    if (original) Object.defineProperty(target, key, original);
    else Reflect.deleteProperty(target, key);
  };
}

// Saved when this module loads, before any code under test runs. The check below uses these
// originals, so replacing the global Error or Error.captureStackTrace later changes nothing.
const RealError = Error;
const realCaptureStackTrace = Error.captureStackTrace;
const TRAP_FILE = fileURLToPath(import.meta.url);
const PROJECT_ROOT = resolve(dirname(TRAP_FILE), '..', '..') + sep;
// Only the project's own dependency folder counts as tooling, not any folder named node_modules.
const TOOLING_ROOT = `${PROJECT_ROOT}node_modules${sep}`;

/**
 * The synchronous call stack as file names, innermost first, read through V8's CallSite API with
 * our own prepareStackTrace and an unlimited stackTraceLimit. Returns null (fail closed) when the
 * stack cannot be read honestly: the global Error was replaced (Node asks the current
 * `globalThis.Error.prepareStackTrace` first, so a replacement could forge frames), or one of the
 * two properties cannot be overridden, or our hook was never called.
 */
function syncStackFiles(): (string | null)[] | null {
  if (globalThis.Error !== RealError) return null;
  const E = RealError as unknown as Record<string, unknown>;
  const saved = ['prepareStackTrace', 'stackTraceLimit'].map(
    (k) => [k, Object.getOwnPropertyDescriptor(E, k)] as const,
  );
  let sites: NodeJS.CallSite[] | null = null;
  const hook = (_e: unknown, s: NodeJS.CallSite[]) => {
    sites = s;
    return '';
  };
  try {
    const own = { writable: true, configurable: true, enumerable: false };
    Object.defineProperty(E, 'prepareStackTrace', { ...own, value: hook });
    Object.defineProperty(E, 'stackTraceLimit', { ...own, value: Infinity });
    const holder: { stack?: string } = {};
    realCaptureStackTrace(holder);
    void holder.stack; // V8 formats lazily: the hook runs on first read
  } catch {
    return null;
  } finally {
    for (const [k, d] of saved) {
      try {
        if (d) Object.defineProperty(E, k, d);
        else delete E[k];
      } catch {
        // a non-configurable property was already caught above
      }
    }
  }
  const got = sites as NodeJS.CallSite[] | null;
  if (!got) return null;
  const files: (string | null)[] = [];
  for (const site of got) {
    if (site.isAsync()) break; // only the synchronous part: async frames are the test's own awaits
    const f = site.getFileName() ?? null;
    files.push(f && f.startsWith('file://') ? fileURLToPath(f) : f);
  }
  return files;
}

/**
 * True when a trapped function was called by tooling: the test runner (vitest) reads the clock
 * while it loads modules, and that must keep working. Decided by **file path**, never by frame
 * text, so a function named `node_modules` or a forged `name` changes nothing:
 * exempt only if the synchronous stack has at least one frame under `<project>/node_modules/` and
 * **no** frame in any other project file (src/, scripts/, fixtures, also a nested folder that
 * happens to be called node_modules; this file itself is skipped). `node:` internals and
 * frames without a file neither grant nor block, so routing a call through a Node callback
 * (structuredClone getter, URL toString, ...) still finds the project frame that started it.
 */
function calledFromTooling(): boolean {
  const files = syncStackFiles();
  if (!files) return false;
  let tooling = false;
  for (const f of files) {
    if (!f || f.startsWith('node:') || f === TRAP_FILE) continue;
    if (f.startsWith(TOOLING_ROOT)) tooling = true;
    else if (f.startsWith(PROJECT_ROOT)) return false;
  }
  return tooling;
}

function failure(name: string): Error {
  return new RealError(`Determinism trap: ${name} was called`);
}

/** A stand-in for `real` that throws when called from project code. */
function guarded<F extends (...args: never[]) => unknown>(name: string, real: F): F {
  return function (this: unknown, ...args: never[]) {
    if (calledFromTooling()) return real.apply(this, args);
    throw failure(name);
  } as F;
}

const RealDateCtor = Date;
/** A value Date would read in local time: a string without `Z` or a `+hh:mm` / `-hh:mm` offset
 * (date-only strings parse as UTC, but are rejected too, as lint rejects them), or a non-string
 * that is not a number or a Date (it is converted to a string first). */
const noZone = (v: unknown): boolean =>
  typeof v === 'string'
    ? !/(Z|[+-]\d\d:?\d\d)$/.test(v)
    : v !== undefined && typeof v !== 'number' && !(v instanceof RealDateCtor);

const LOCAL_TIME_METHODS = [
  'getTimezoneOffset',
  'getYear',
  'getFullYear',
  'getMonth',
  'getDate',
  'getDay',
  'getHours',
  'getMinutes',
  'getSeconds',
  'getMilliseconds',
  'setYear',
  'setFullYear',
  'setMonth',
  'setDate',
  'setHours',
  'setMinutes',
  'setSeconds',
  'setMilliseconds',
  'toString',
  'toDateString',
  'toTimeString',
  'toLocaleString',
  'toLocaleDateString',
  'toLocaleTimeString',
];

function installTrap(): Restore {
  const restores: Restore[] = [];
  const g = globalThis as unknown as Record<string, unknown>;

  restores.push(patch(Math, 'random', guarded('Math.random', Math.random)));

  const RealDate = Date;
  restores.push(patch(RealDate, 'now', guarded('Date.now', RealDate.now)));
  const realParse = RealDate.parse;
  restores.push(
    patch(RealDate, 'parse', (s: unknown) => {
      if (noZone(s) && !calledFromTooling()) throw failure('Date.parse() in local time');
      return realParse(s as string);
    }),
  );
  const TrapDate: DateConstructor = new Proxy(RealDate, {
    construct(target, args, newTarget): object {
      if (args.length === 0 && !calledFromTooling()) throw failure('new Date() with no argument');
      // Local-time construction: new Date(y, m, ...) and a string without Z or an offset.
      if ((args.length > 1 || noZone(args[0])) && !calledFromTooling())
        throw failure('new Date() in local time');
      return Reflect.construct(target, args, newTarget === TrapDate ? target : newTarget);
    },
    apply(target, thisArg, args) {
      if (calledFromTooling()) return Reflect.apply(target, thisArg, args);
      throw failure('Date() called as a function');
    },
  });
  restores.push(patch(g, 'Date', TrapDate));
  // Every Date method that reads the visitor's local time zone or locale. With an explicit time
  // value `new Date(t)` is allowed, so these are what would turn it into a time-zone leak
  // (`String(d)` and template literals go through toString).
  for (const key of LOCAL_TIME_METHODS) {
    const real = (RealDate.prototype as unknown as Record<string, unknown>)[key];
    if (typeof real === 'function') {
      restores.push(
        patch(
          RealDate.prototype,
          key,
          guarded(`Date.prototype.${key}`, real as (...a: never[]) => unknown),
        ),
      );
    }
  }
  restores.push(patch(RealDate.prototype, 'constructor', TrapDate));

  const temporalNow = (g['Temporal'] as { Now?: Record<string, unknown> } | undefined)?.Now;
  if (temporalNow) {
    for (const key of Object.getOwnPropertyNames(temporalNow)) {
      const real = temporalNow[key];
      if (typeof real === 'function') {
        restores.push(
          patch(
            temporalNow,
            key,
            guarded(`Temporal.Now.${key}`, real as (...a: never[]) => unknown),
          ),
        );
      }
    }
  }

  // Temporal values format in the visitor's locale and time zone through toLocaleString.
  const temporal = g['Temporal'] as Record<string, { prototype?: object }> | undefined;
  for (const name of Object.getOwnPropertyNames(temporal ?? {})) {
    const proto = temporal?.[name]?.prototype as Record<string, unknown> | undefined;
    const real = proto?.['toLocaleString'];
    if (proto && typeof real === 'function')
      restores.push(
        patch(
          proto,
          'toLocaleString',
          guarded(`Temporal.${name}.prototype.toLocaleString`, real as (...a: never[]) => unknown),
        ),
      );
  }

  restores.push(patch(performance, 'now', guarded('performance.now', performance.now)));
  // The whole performance object: timeOrigin, mark(), measure(), toJSON(), getters... are clocks
  // too. Project code that touches any property of it throws; tooling gets the real object.
  const realPerformance = performance;
  const perfProxy = new Proxy(realPerformance, {
    get(target, prop) {
      if (!calledFromTooling()) throw failure(`performance.${String(prop)}`);
      const v: unknown = Reflect.get(target, prop, target);
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
    getOwnPropertyDescriptor(target, prop) {
      if (!calledFromTooling()) throw failure(`performance.${String(prop)}`);
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
  });
  restores.push(patch(g, 'performance', perfProxy));
  // Intl: every service reads the visitor's locale and time zone (DateTimeFormat also the clock,
  // when format() gets no date), so project code may not use any of it. The constructors, their
  // static functions, every prototype method and getter (format, formatToParts, formatRange,
  // compare, resolvedOptions, ...) and Intl's own functions all throw; so do the methods of
  // other built-ins that format through Intl (toLocaleString, localeCompare, toLocale*Case).
  const intl = Intl as unknown as Record<string, unknown>;
  for (const name of Object.getOwnPropertyNames(Intl)) {
    const real = intl[name];
    if (typeof real !== 'function') continue;
    const what = `Intl.${name}`;
    const proto = (real as { prototype?: object }).prototype;
    if (proto) {
      for (const key of Object.getOwnPropertyNames(proto)) {
        if (key === 'constructor') continue;
        const d = Object.getOwnPropertyDescriptor(proto, key);
        if (!d?.configurable) continue;
        if (d.get) {
          Object.defineProperty(proto, key, {
            ...d,
            get: guarded(`${what} ${key}`, d.get as (...a: never[]) => unknown),
          });
          restores.push(() => Object.defineProperty(proto, key, d));
        } else if (typeof d.value === 'function') {
          restores.push(
            patch(proto, key, guarded(`${what} ${key}()`, d.value as (...a: never[]) => unknown)),
          );
        }
      }
    }
    // Static functions of a service (supportedLocalesOf): they read the locales the visitor's
    // runtime supports.
    for (const key of Object.getOwnPropertyNames(real)) {
      const d = Object.getOwnPropertyDescriptor(real, key);
      if (key === 'prototype' || !d?.configurable || typeof d.value !== 'function') continue;
      restores.push(
        patch(real, key, guarded(`${what}.${key}()`, d.value as (...a: never[]) => unknown)),
      );
    }
    const trapped = new Proxy(real as (...a: unknown[]) => unknown, {
      construct(target, args, newTarget): object {
        if (!calledFromTooling()) throw failure(`new ${what}()`);
        return Reflect.construct(target, args, newTarget === trapped ? target : newTarget);
      },
      apply(target, thisArg, args) {
        if (!calledFromTooling()) throw failure(`${what}()`);
        return Reflect.apply(target, thisArg, args);
      },
    });
    restores.push(patch(Intl, name, trapped));
    if (proto) restores.push(patch(proto, 'constructor', trapped));
  }
  for (const [owner, keys, label] of [
    [Number.prototype, ['toLocaleString'], 'Number.prototype'],
    [BigInt.prototype, ['toLocaleString'], 'BigInt.prototype'],
    [Array.prototype, ['toLocaleString'], 'Array.prototype'],
    [
      String.prototype,
      ['localeCompare', 'toLocaleUpperCase', 'toLocaleLowerCase'],
      'String.prototype',
    ],
  ] as const) {
    for (const key of keys) {
      const real = (owner as unknown as Record<string, unknown>)[key];
      if (typeof real === 'function') {
        restores.push(
          patch(owner, key, guarded(`${label}.${key}`, real as (...a: never[]) => unknown)),
        );
      }
    }
  }
  for (const key of ['pid', 'ppid']) {
    const original = Object.getOwnPropertyDescriptor(process, key);
    if (!original?.configurable) continue;
    const real = (process as unknown as Record<string, unknown>)[key];
    Object.defineProperty(process, key, {
      configurable: true,
      enumerable: original.enumerable ?? true,
      get() {
        if (calledFromTooling()) return real;
        throw failure(`process.${key}`);
      },
    });
    restores.push(() => Object.defineProperty(process, key, original));
  }
  const c = globalThis.crypto;
  restores.push(patch(c, 'getRandomValues', guarded('crypto.getRandomValues', c.getRandomValues)));
  restores.push(patch(c, 'randomUUID', guarded('crypto.randomUUID', c.randomUUID)));
  const hrtime = Object.assign(guarded('process.hrtime', process.hrtime), {
    bigint: guarded('process.hrtime.bigint', process.hrtime.bigint),
  });
  restores.push(patch(process, 'hrtime', hrtime));
  // Other process clocks and counters: uptime, CPU / memory / resource usage, and the diagnostic
  // report (its header carries a timestamp).
  for (const key of ['uptime', 'cpuUsage', 'memoryUsage', 'resourceUsage']) {
    const real = (process as unknown as Record<string, unknown>)[key];
    if (typeof real === 'function') {
      restores.push(
        patch(process, key, guarded(`process.${key}`, real as (...a: never[]) => unknown)),
      );
    }
  }
  const report = process.report as unknown as Record<string, unknown> | undefined;
  if (report && typeof report['getReport'] === 'function') {
    restores.push(
      patch(
        report,
        'getReport',
        guarded('process.report.getReport', report['getReport'] as (...a: never[]) => unknown),
      ),
    );
  }

  // Exits to code the trap cannot see: a builtin module fetched at run time (perf_hooks, vm, ...)
  // and a new realm, whose Date / Math are not the patched ones.
  const p = process as unknown as Record<string, unknown>;
  for (const key of ['getBuiltinModule', 'binding']) {
    const real = p[key];
    if (typeof real === 'function') {
      restores.push(
        patch(process, key, guarded(`process.${key}`, real as (...a: never[]) => unknown)),
      );
    }
  }
  // Restores run in reverse, so this one runs after the vm properties below are put back.
  restores.push(() => syncBuiltinESMExports());
  const v = vm as unknown as Record<string, unknown>;
  for (const key of [
    'runInNewContext',
    'runInContext',
    'runInThisContext',
    'createContext',
    'compileFunction',
    'measureMemory',
  ]) {
    const real = v[key];
    if (typeof real === 'function') {
      restores.push(patch(vm, key, guarded(`vm.${key}`, real as (...a: never[]) => unknown)));
    }
  }
  const RealScript = vm.Script;
  restores.push(
    patch(
      vm,
      'Script',
      new Proxy(RealScript, {
        construct(target, args, newTarget): object {
          if (!calledFromTooling()) throw failure('new vm.Script()');
          return Reflect.construct(target, args, newTarget);
        },
      }),
    ),
  );
  // `import { runInNewContext } from 'node:vm'` reads the ESM namespace, not the object above.
  syncBuiltinESMExports();

  return () => restores.reverse().forEach((r) => r());
}

function isThenable(v: unknown): boolean {
  return (
    (typeof v === 'object' || typeof v === 'function') &&
    v !== null &&
    typeof (v as { then?: unknown }).then === 'function'
  );
}

/** Run `fn` with the traps installed. `fn` must be synchronous: a Promise result is an error. */
export function runUnderTrap<T>(fn: () => T): T {
  const restore = installTrap();
  try {
    const result = fn();
    if (isThenable(result)) {
      throw new Error(
        'Determinism trap: the function returned a Promise; pipeline code must be synchronous',
      );
    }
    return result;
  } finally {
    restore();
  }
}

/**
 * Serialize plain JSON data with sorted keys. Anything JSON cannot express faithfully throws
 * instead of being written as `{}` or a sentinel: Map, Set, Date, class instances, functions,
 * undefined, symbol, bigint, NaN, Infinity, -0, and circular references.
 */
export function stableSerialize(value: unknown): string {
  const stack: object[] = [];
  const walk = (v: unknown, path: string): string => {
    const fail = (what: string): never => {
      throw new Error(`stableSerialize: ${what} at ${path || '<root>'}`);
    };
    if (v === null) return 'null';
    switch (typeof v) {
      case 'boolean':
        return v ? 'true' : 'false';
      case 'string':
        return JSON.stringify(v);
      case 'number':
        if (!Number.isFinite(v)) return fail(`non-finite number (${String(v)})`);
        if (Object.is(v, -0)) return fail('negative zero');
        return JSON.stringify(v);
      case 'undefined':
        return fail('undefined');
      case 'bigint':
        return fail('bigint');
      case 'symbol':
        return fail('symbol');
      case 'function':
        return fail('function');
    }
    const obj = v as object;
    if (stack.includes(obj)) return fail('circular reference');
    stack.push(obj);
    try {
      if (Array.isArray(obj)) {
        const items: string[] = [];
        for (let i = 0; i < obj.length; i += 1) items.push(walk(obj[i], `${path}[${i}]`));
        return `[${items.join(',')}]`;
      }
      const proto = Object.getPrototypeOf(obj);
      if (proto !== Object.prototype && proto !== null) {
        return fail(`non-plain object (${Object.prototype.toString.call(obj)})`);
      }
      if (Object.getOwnPropertySymbols(obj).length > 0) return fail('symbol key');
      const keys = Object.keys(obj).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      const entries = keys.map(
        (k) => `${JSON.stringify(k)}:${walk((obj as Record<string, unknown>)[k], `${path}.${k}`)}`,
      );
      return `{${entries.join(',')}}`;
    } finally {
      stack.pop();
    }
  };
  return walk(value, '');
}

export function hashOf(value: unknown): string {
  return createHash('sha256').update(stableSerialize(value)).digest('hex');
}

function sameOrThrow(first: string, second: string): string {
  if (first !== second) {
    throw new Error(`Not deterministic: output hash differs between runs (${first} vs ${second})`);
  }
  return first;
}

/** Run `fn` twice under the trap and require identical output. Returns the output hash. */
export function assertDeterministic(fn: () => unknown): string {
  return sameOrThrow(hashOf(runUnderTrap(fn)), hashOf(runUnderTrap(fn)));
}

/**
 * The test every generator stage must use. For each of two runs: install the trap, reset the
 * module registry, import `modulePath` fresh (so its top-level code runs under the trap), call
 * `run(module)`, remove the trap. The two output hashes must match. Returns the hash.
 * `modulePath` must be absolute (or a file URL).
 */
export async function assertDeterministicModule<M>(
  modulePath: string,
  run: (mod: M) => unknown,
): Promise<string> {
  const once = async (): Promise<string> => {
    const restore = installTrap();
    try {
      vi.resetModules();
      const mod = (await import(/* @vite-ignore */ modulePath)) as M;
      const result = run(mod);
      if (isThenable(result)) {
        throw new Error(
          'Determinism trap: the function returned a Promise; pipeline code must be synchronous',
        );
      }
      return hashOf(result);
    } finally {
      restore();
      vi.resetModules();
    }
  };
  const first = await once();
  const second = await once();
  return sameOrThrow(first, second);
}
