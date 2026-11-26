# src/pipeline

Bottom layer: generate -> sdtm -> adam -> conformance (Steps 3-6). Same seed, same output,
in Node and in the browser. May import only `src/pipeline/**` and `spec/*.json`.

## Determinism: two lines of defence

1. **ESLint** (`scripts/lib/pipeline-lint.ts`, run by `pnpm lint`) blocks the common spellings of
   `Math.random`, `Date.now`, `new Date()`, `performance.now`, `crypto.getRandomValues`,
   `crypto.randomUUID`, `process.hrtime`, eval / `Function` / `Reflect` / `Intl` / `Temporal` /
   `process`, and `import()` with a non-literal argument. It also blocks reassigning built-in
   globals (`no-global-assign`, e.g. `Error = ...`) and any use of `Error.prepareStackTrace`,
   `Error.stackTraceLimit` and `Error.captureStackTrace`, which control the stack the trap reads.
   It cannot catch every obfuscation, for example `[Math][0]['ran' + 'dom']()`. Those are left to
   the runtime trap.
2. **Runtime trap** (`scripts/lib/determinism-trap.ts`) is the real guarantee. **Every generator
   stage must be tested with `assertDeterministicModule(absolutePathToModule, (m) => m.run(seed))`.**
   Per run it installs the trap, resets the module registry, imports the module fresh (so
   top-level code such as `const D = [Date][0]` runs under the trap too), calls it, and removes
   the trap. It runs twice and requires identical output hashes. `assertDeterministic(fn)` is for
   plain helpers only: it cannot see references a module captured when it was loaded.
   Trapped: `Math.random`, `Date.now`, `new Date()` / `Date()` without arguments (also through
   `Date.prototype.constructor`), `Temporal.Now.*`, **every property of `performance`** (`now`,
   `timeOrigin`, `mark`, `measure`, `toJSON`, ...: the global is a Proxy while the trap is on),
   `Intl.DateTimeFormat` `format()` / `formatToParts()` without a date, `crypto.getRandomValues`,
   `crypto.randomUUID`, `process.hrtime`.
   **Who may still call them.** The test runner reads the clock while it loads modules, so those
   calls are exempt. The rule goes by **file path** (V8 CallSite `getFileName()`, read with the
   `Error` and `Error.captureStackTrace` saved when the trap module loaded, our own
   `prepareStackTrace` and an unlimited `stackTraceLimit`): a call is exempt only if the
   synchronous stack has a frame under `<project>/node_modules/` and **no** frame in any other
   project file (`src/`, `scripts/`, fixtures, also a nested folder that happens to be called
   `node_modules`). `node:` internals neither grant nor block, so routing a call through a
   Node callback (a `structuredClone` getter, `new URL({ toString })`, `URLSearchParams`,
   `TextEncoder`) still finds the project frame that started it. If the stack cannot be read
   honestly (the global `Error` was replaced, `prepareStackTrace` / `stackTraceLimit` cannot be
   overridden), the call is treated as project code: fail closed. Every bypass found in the Step 2
   and Step 3 reviews has a fixture in `scripts/lib/fixtures/trap/bypass-*.ts` that must throw,
   including clocks that never call a trapped function (`performance.timeOrigin` +
   `mark().startTime`, Intl "format now" reached through `[].constructor.constructor`).

   **Known limits** (each has a `gap-*.ts` fixture proving it is not caught, so this list stays
   honest):
   - clocks the trap does not wrap: anything that reads the time without going through the list
     above (for example `Date.prototype.toString` of an existing date is not a clock, but a future
     Web API might be). Lint blocks `performance`, `Intl`, `Temporal`, `Function` and
     `constructor.constructor`; the golden hash, computed in a fresh process, is the backstop;
   - work scheduled to run after the synchronous call returns (a microtask, a timer): it runs after
     the trap is removed. It cannot change the hashed result, which is taken synchronously, but it
     could change the returned object later in a browser. Generators must not schedule work;
   - other entropy that is neither a clock nor a random source (memory usage, GC timing through
     `WeakRef` / `FinalizationRegistry`, the text of `new Error().stack`) is not trapped. Lint
     blocks `process` and `globalThis`; the golden hash is the backstop.
     Generators must be **synchronous** (a Promise is an error) and return **plain JSON data**:
     objects, arrays, strings, finite numbers, booleans, null. Map, Set, Date, class instances,
     functions, `undefined`, NaN, Infinity, `-0`, symbols, bigint and circular data all throw.

## Cross-environment rules (PLAN Step 3)

Lint enforces the parts it can:

- no local-time Date methods (`getFullYear`, `getHours`, `setDate`, ... use `getUTC*`, `Date.UTC`,
  ISO strings), no `toLocale*`, no `localeCompare` (sort with an explicit comparison function);
- no local-time construction: `new Date(y, m, ...)` with two or more arguments, `new Date('...')`
  with a string literal or template that does not end in `Z` or an offset, and `Date.parse` of
  anything but such a literal (date-only strings are blocked too, although they parse as UTC: one
  rule is easier to trust);
- no Date-to-string conversion where lint can tell the value is a Date (`new Date(...)`, a
  variable initialised with one, a parameter or variable annotated `Date`): `String(d)`,
  `` `${d}` ``, `d.toString()`, `d + ''`, `Date.prototype.toString`. Without type information an
  untyped value (`String(x)`, `obj.when.toString()`) cannot be judged;
- in `src/pipeline/generate/**` the global `Date` is not allowed at all.

The generator needs none of this: it never creates a Date. Dates are integers (days since
1970-01-01, `generate/dates.ts`, integer-only civil-from-days), numbers are fixed-point before
output (`generate/fixed.ts`), and the engine-dependent `Math.log` / `exp` / `pow` / `cos` are
called only through `generate/math.ts`. Their last bits do not matter: every result ends up
rounded to whole days or mm and compared as integers, and a test perturbs every call by +-64 ulp
and requires the same hash (`scripts/tests/cdash-ulp.test.ts`). The golden hash
of the temporary seed (`spec/golden/cdash-seed1.json`) is checked by `pnpm verify` under three
time zone / locale pairs: UTC + en_US, Asia/Tokyo + ja_JP, America/Los_Angeles + tr_TR
(`pnpm test:golden`; each run first proves the environment took effect).

**Not yet covered.** The golden hash covers the CDASH output only. Steps 4 and 5 (SDTM, ADaM)
must add their own golden hashes to `pnpm test:golden`, because there `Date` is allowed and lint
cannot see every local-time spelling (`new D(y, m, d)` after a type cast, a date string built by
`join`, `[date].join()`, `''.concat(date)`). Step 5 must also compare percentages as integers or
after rounding to 0.1 as data-spec says (`0.7 * 90` is `62.99999999999999`). The browser-side
reproduction (D4) needs a serializer and SHA-256 without `node:crypto` (SubtleCrypto); the static
`public/data/cdash.json` is 12 MB, so the site should generate in the browser (35 KB bundle,
about 40 ms) and offer the JSON only as a download.

## Things lint blocks that are actually fine

The rules match names, not meaning, so these are rejected too:

- a method, property, object key or destructured name called `random`, `now`, `getRandomValues`,
  `randomUUID` or `hrtime`: `rng.random()`, `{ now: 0 }`, `({ now }) => ...`, `row.now`.
  Rename them. A seeded RNG should expose `next()`.
- any `eslint-disable` comment in this folder (inline config is switched off, and an unused
  directive is a warning, which fails `pnpm lint`).
- the globals `globalThis`, `window`, `self`, `process`, `Reflect`, `Function`, `Intl`, `Temporal`.

## The CDASH generator (`generate/`, Step 3)

`generate(seed, options?)` returns plain JSON: `{ meta, forms }`, with `forms.F01` ... `forms.F19`
as in data-spec §3. Every record carries `SITEID` and `SUBJID`; visit-based forms also carry
`VISIT` and `VISDAT`. Log forms (F08 randomization, F13 AE, F15 subsequent therapy, F17 end of
study, F19 death) have no visit. Dates are CRF text, `DD-MON-YYYY` (`UN-MON-YYYY` when the day is
unknown), as data-spec §1 requires; SDTM mapping (Step 4, rule M-DTC) turns them into ISO 8601.
`scripts/build-data.ts` writes `public/data/cdash.json` before every build (not committed).

Order (study-design §5): screening and accrual -> baseline -> stratified block randomization ->
biologic by rule -> per subject, the whole latent course first (progression, death, loss to
follow-up, treatment stop, end of treatment, follow-up contacts, later lines; everything after
DCUTDT is cut here) -> tumour scans -> AEs -> forms. Drawing the course before writing any form
keeps the coupled forms consistent (a fatal AE and the death date, an AE discontinuation and its
DRUG WITHDRAWN action, doses and the end-of-treatment date).

**Random sub-streams.** `Rng.fork(label)` derives a child seed from the parent's _initial_ seed and
the label only, never from how many numbers were drawn. Streams (`i` = screening number):

| Stream                    | Draws                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------ |
| `accrual`                 | site weights, arrival times, site of each person (in screening order)                |
| `baseline/i`              | eligibility, screening dates, demographics, biomarkers, disease history, lesions     |
| `irt/i`                   | mis-stratification, backbone, anti-EGFR antibody                                     |
| `randomization/<stratum>` | permuted blocks of 4 in one IRT stratum                                              |
| `tte/i`                   | latent progression, death, post-progression survival, loss to follow-up, new therapy |
| `course/i`                | first dose, scan dates and misses, treatment-stop times, delays                      |
| `followup/i`              | survival-contact dates and failed contacts                                           |
| `subsequent/i`            | later lines: whether, when, which regimen, how long                                  |
| `tumour/i`                | depth of response, trajectory, measurement noise, how PD shows                       |
| `ae/i/<term>`             | one stream per subject and AE term (plus `ae/i/discontinuation`, `ae/i/fatal`)       |
| `ae/i/<term>@<start>`     | duration, seriousness, relation, action and outcome of one AE episode                |

So adding a draw to the AE model shifts nothing in the tumour or survival data, and a change for
one subject leaves other subjects' streams alone. Three exact caveats:

- subjects in the same IRT stratum share one `randomization/<stratum>` block sequence, and
  screening order is sequential (a change in `accrual`, or in who fails screening, renumbers
  everyone after it);
- the streams are independent in seed, not in a mathematical sense: mulberry32 has a 32-bit state
  that walks one fixed cycle of 2^32 values, so every stream is a different starting point on the
  same cycle. Two streams can overlap for a short stretch (expected about 0.5 overlapping pairs per
  seed at ~100k draws). This is a known property of mulberry32 (named in study-design §5) and is
  statistically negligible here; it would only matter with far longer streams;
- `fork(1)` and `fork('1')` are the same stream (labels are compared as text).
