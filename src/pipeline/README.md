# src/pipeline

Bottom layer: generate -> sdtm -> adam -> conformance (Steps 3-6). Same seed, same output,
in Node and in the browser. May import only `src/pipeline/**` and `spec/*.json`.

## Determinism: two lines of defence

1. **ESLint** (`scripts/lib/pipeline-lint.ts`, run by `pnpm lint`) blocks the common spellings of
   `Math.random`, `Date.now`, `new Date()`, `performance.now`, `crypto.getRandomValues`,
   `crypto.randomUUID`, `process.hrtime`, eval / `Function` / `Reflect` / `Intl` / `Temporal` /
   `process`, and `import()` with a non-literal argument. It cannot catch every obfuscation,
   for example `[Math][0]['ran' + 'dom']()`. Those are left to the runtime trap.
2. **Runtime trap** (`scripts/lib/determinism-trap.ts`) is the real guarantee. **Every generator
   stage must be tested with `assertDeterministicModule(absolutePathToModule, (m) => m.run(seed))`.**
   Per run it installs the trap, resets the module registry, imports the module fresh (so
   top-level code such as `const D = [Date][0]` runs under the trap too), calls it, and removes
   the trap. It runs twice and requires identical output hashes. `assertDeterministic(fn)` is for
   plain helpers only: it cannot see references a module captured when it was loaded.
   Trapped: `Math.random`, `Date.now`, `new Date()` / `Date()` without arguments (also through
   `Date.prototype.constructor`), `Temporal.Now.*`, `performance.now`, `crypto.getRandomValues`,
   `crypto.randomUUID`, `process.hrtime`.
   Generators must be **synchronous** (a Promise is an error) and return **plain JSON data**:
   objects, arrays, strings, finite numbers, booleans, null. Map, Set, Date, class instances,
   functions, `undefined`, NaN, Infinity, `-0`, symbols, bigint and circular data all throw.

## Cross-environment rules (PLAN Step 3)

Lint enforces the parts it can: no local-time Date methods (`getFullYear`, `getHours`,
`setDate`, ... use `getUTC*`, `Date.UTC`, ISO strings), no `toLocale*`, no `localeCompare` (sort
with an explicit comparison function; `toDateString` and `toTimeString` are blocked
by name; `Date.prototype.toString()` is not, so never call it on a Date). Still to do in Step 3: fixed-point numbers before hashing,
and a hash test under two time zones against a committed golden hash.

## Things lint blocks that are actually fine

The rules match names, not meaning, so these are rejected too:

- a method, property, object key or destructured name called `random`, `now`, `getRandomValues`,
  `randomUUID` or `hrtime`: `rng.random()`, `{ now: 0 }`, `({ now }) => ...`, `row.now`.
  Rename them. A seeded RNG should expose `next()`.
- any `eslint-disable` comment in this folder (inline config is switched off, and an unused
  directive is a warning, which fails `pnpm lint`).
- the globals `globalThis`, `window`, `self`, `process`, `Reflect`, `Function`, `Intl`, `Temporal`.
