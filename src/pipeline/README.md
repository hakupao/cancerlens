# src/pipeline

Bottom layer: generate -> sdtm -> adam -> conformance. Same seed, same output,
in Node and in the browser. May import only `src/pipeline/**` and `spec/*.json`.
The OSKELAN-RW real-world cohort has its own chain under [`rwd/`](rwd/README.md), under the same
rules.

`hash.ts` holds the dataset fingerprint: `stableSerialize` (sorted keys, plain JSON only) and a
pure SHA-256 (`hashOf`). The golden records in `spec/golden/`, the seed scan and the site all hash
through it, so the value the browser shows is computed by the code that produced the committed
one. It reads finished data only and is not part of the generation path.

## Determinism: two lines of defence

Both lines also cover `src/engine/**` (query, aggregation, statistics): a seed scan runs the whole
chain through the engine, so it must be just as reproducible. The lint rules below apply there
unchanged (only the "no `Date` at all" rule stays limited to the pipeline stages), and
`scripts/tests/engine-determinism.test.ts` runs pipeline + engine under the runtime trap.

1. **ESLint** (`scripts/lib/pipeline-lint.ts`, run by `pnpm lint`) blocks the common spellings of
   `Math.random`, `Date.now`, `new Date()`, `performance.now`, `crypto.getRandomValues`,
   `crypto.randomUUID`, `process.hrtime`, eval / `Function` / `Reflect` / `Intl` / `Temporal` /
   `process`, and `import()` with a non-literal argument, and aliasing a method of `Math` /
   `Date` / `performance` / `crypto` / `process` (`const P = Date.parse`). It also blocks reassigning built-in
   globals (`no-global-assign`, e.g. `Error = ...`) and any use of `Error.prepareStackTrace`,
   `Error.stackTraceLimit` and `Error.captureStackTrace`, which control the stack the trap reads.
   Any `.constructor` access is blocked too (`(() => 0).constructor` is already the Function
   constructor), as are the string `'constructor'`, a string that only adds up to it
   (`'constr' + 'uctor'`, `['constr', 'uctor'].join('')`, a template, `.concat`, also through
   `const` bindings such as `const h = 'constr'; const k = h + 'uctor'`) and
   `Object.getOwnPropertyDescriptor(s)`. It cannot catch every obfuscation, for example `[Math][0]['ran' + 'dom']()`.
   Those are left to the runtime trap.
2. **Runtime trap** (`scripts/lib/determinism-trap.ts`) is the real guarantee. **Every generator
   stage must be tested with `assertDeterministicModule(absolutePathToModule, (m) => m.run(seed))`.**
   Per run it installs the trap, resets the module registry, imports the module fresh (so
   top-level code such as `const D = [Date][0]` runs under the trap too), calls it, and removes
   the trap. It runs twice and requires identical output hashes. `assertDeterministic(fn)` is for
   plain helpers only: it cannot see references a module captured when it was loaded.
   Trapped: `Math.random`, `Date.now`, `new Date()` / `Date()` without arguments (also through
   `Date.prototype.constructor`), local-time construction (`new Date(y, m, ...)`, and
   `new Date(string)` / `Date.parse(string)` without `Z` or an offset), every local-time / locale method of `Date.prototype`
   (`getTimezoneOffset`, `getHours`, `setDate`, `toString`, `toLocale*`, ...: a Date built from a
   number is allowed, reading it in local time is not), `Temporal.Now.*`, **every property of `performance`** (`now`,
   `timeOrigin`, `mark`, `measure`, `toJSON`, ...: the global is a Proxy while the trap is on),
   all of `Intl` (every service constructor, its static functions such as `supportedLocalesOf`,
   every prototype method and getter, so `format(date)` too) and the built-in methods that format
   through it (`toLocaleString` of numbers, bigints, arrays and Temporal values, `localeCompare`,
   `toLocaleUpperCase` / `toLocaleLowerCase`), `crypto.getRandomValues`,
   `crypto.randomUUID`, `process.hrtime`, `process.uptime` / `cpuUsage` / `memoryUsage` /
   `resourceUsage`, `process.report.getReport` (its header has a time stamp), the environment
   values `process.pid` / `process.ppid`, and the exits to
   code the trap cannot see:
   `process.getBuiltinModule` / `process.binding` (a builtin fetched at run time) and the `node:vm`
   entry points (`runInNewContext`, `runInContext`, `runInThisContext`, `createContext`,
   `compileFunction`, `measureMemory`, `new vm.Script`), whose new realm has an untrapped `Date`.
   **The trap is not a sandbox.** It stops nondeterminism that slips in by accident (a forgotten
   `Date.now()`, a helper that reads the clock); it does not stop code written to defeat it.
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
   overridden), the call is treated as project code: fail closed. Every known bypass
   has a fixture in `scripts/lib/fixtures/trap/bypass-*.ts` that must throw,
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

## Cross-environment rules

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
- in `src/pipeline/generate/**`, `src/pipeline/sdtm/**`, `src/pipeline/adam/**`,
  `src/pipeline/conformance/**` and `run.ts` the global `Date` is not allowed at all.

The generator needs none of this: it never creates a Date. Dates are integers (days since
1970-01-01, `generate/dates.ts`, integer-only civil-from-days), numbers are fixed-point before
output (`generate/fixed.ts`), and the engine-dependent `Math.log` / `exp` / `pow` / `cos` are
called only through `generate/math.ts`. Their last bits do not matter: every result ends up
rounded to whole days or mm and compared as integers, and a test perturbs every call by +-64 ulp
and requires the same hash (`scripts/tests/cdash-ulp.test.ts`). The golden hash
of the published seed (`spec/golden/cdash.json`) is checked by `pnpm verify` under three
time zone / locale pairs: UTC + en_US, Asia/Tokyo + ja_JP, America/Los_Angeles + tr_TR
(`pnpm test:golden`; each run first proves the environment took effect).

The golden hash of the SDTM output (`spec/golden/sdtm.json`) runs in the same three
environments. The SDTM mapping also works in whole days without Date objects (lint enforces it).

The ADaM layer (`adam/`) follows the same rules: whole days, no Date objects (lint enforces it
for `adam/` too), percentages computed in integers and rounded to 0.1 there (`adam/tte.ts`
`percent`, never `-0`), so `0.7 * 90 = 62.99999999999999` cannot reach a comparison. Its golden
hash (`spec/golden/adam.json`) runs in the same three environments. The published seed itself
is one constant, `PUBLISHED_SEED` (`published.ts`), which the golden files and the site read; a test requires it to be the seed selected in `spec/seed-scan.json`.

**Browser-side chain.** `runPipeline(seed)` (`run.ts`) runs generate -> toSdtm -> toAdam in one
call. The site runs it in a Web Worker on every visit (`src/ui/data/`) and fingerprints the
three layers with `hash.ts`; no data file is shipped with the build.
Measured on the published seed (`node scripts/measure-pipeline.ts <outDir>`: Node, median of 7
runs; the minified ES bundle of `src/pipeline/index.ts`): `generate` about 30 ms, `toSdtm` about
115 ms, `toAdam` about 80 ms, `runConformance` on the three layers about 175 ms (`injectDefects`
plus the rules on the dirty copy about 270 ms); bundle 325 KB (73 KB gzip), of which the two
specifications are 85 KB / 15 KB (SDTM) and 58 KB / 10 KB (ADaM); the conformance module alone
(with the two specifications it reads) 256 KB / 52 KB gzip. The rules that look at every date
share one index of the date fields, built once per run.

**Data-maturity replay.** `replay.ts`: `cutCdash(cdash, c)` filters the published CDASH data to
an earlier cut-off `c` (pure; changed rows are copies) and `replayFrame(cdash, c)` runs it through
the SDTM mapping and the ADaM specification with `DCUTDT = c`, deriving only ADSL, ADRS and ADTTE
(a copy of the specification; `ADAM_SPEC` is not changed). The cut-offs are `spec/adam.json`
`replay.cutoffs` (`REPLAY_CUTOFFS`). A filtered frame's adverse events are not consistent at the AE
level, so no other dataset (ADAE in particular) may be derived from it. Tests:
`scripts/tests/replay.test.ts`.

## Things lint blocks that are actually fine

The rules match names, not meaning, so these are rejected too:

- a method, property, object key or destructured name called `random`, `now`, `getRandomValues`,
  `randomUUID` or `hrtime`: `rng.random()`, `{ now: 0 }`, `({ now }) => ...`, `row.now`.
  Rename them. A seeded RNG should expose `next()`.
- any `eslint-disable` comment in this folder (inline config is switched off, and an unused
  directive is a warning, which fails `pnpm lint`).
- the globals `globalThis`, `window`, `self`, `process`, `Reflect`, `Function`, `Intl`, `Temporal`.

## The CDASH generator (`generate/`)

`generate(seed, options?)` returns plain JSON: `{ meta, forms }`, with `forms.F01` ... `forms.F21`
as in data-spec §3. Every record carries `SITEID` and `SUBJID`; visit-based forms also carry
`VISIT` and `VISDAT`. Log forms (F08 randomization, F13 AE, F15 subsequent therapy, F17 end of
study, F19 death) have no visit. Dates are CRF text, `DD-MON-YYYY` (`UN-MON-YYYY` when the day is
unknown), as data-spec §1 requires; SDTM mapping (rule M-DTC) turns them into ISO 8601.

Order (study-design §5): screening and accrual -> baseline -> stratified block randomization ->
biologic by rule -> per subject, the whole latent course first (progression, death, loss to
follow-up, treatment stop, end of treatment, follow-up contacts, later lines; everything after
DCUTDT is cut here) -> tumour scans -> AEs -> dose delays -> forms (with the genomic panel F20 and
the ORV-BM1 result F21). Drawing the course before writing any form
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
| `dosedelay/i`             | whole-cycle delays after an AE with action DRUG INTERRUPTED                          |
| `genomics/i/<gene>`       | one stream per subject and panel gene: alteration and protein change (F20)           |
| `biomarker/i`             | ORV-BM1: uniform, normal and not-done draws (F21)                                    |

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

## The SDTM mapping (`sdtm/`)

`toSdtm(cdash)` maps the CDASH forms to the SDTM domains of data-spec §4 by the rules of §5.1.
The rules are data: `spec/sdtm.json` (shape: `spec/sdtm.schema.json`, checked by `pnpm verify`).
Each rule is one SDTM variable:
`{ domain, variable, label, type, core, op, source, params, byForm, ct, rule, description }`.

- `op` is one of `const`, `copy`, `usubjid`, `ct_map`, `dtc`, `dy`, `epoch`, `visitnum`, `num`,
  `seq` or `derive:<name>`. Anything more complex is a named pure function in `sdtm/derive.ts`
  (the only registry; a test requires that the spec and the registry name the same functions).
- `source` is a CDASH field (`{ form?, field }`; `form` limits the rule to those forms, other
  records get null) or another variable of the same record (`{ variable }`, evaluated first).
  `byForm` overrides op / source / params for records of one form (DS milestones, ECOG in RS).
- `domains[].records` says what one record is: a CDASH row (with declared filters such as
  `AEYN = Y`), a subject (DM), a visit (SV: each distinct visit that took place, plus each planned
  tumour assessment skipped between two that took place, with `SVOCCUR = N`), a qualifier
  (SUPPDM), or a fixed row (RELREC, dataset-to-dataset).
- `reference` names the fields behind the per-subject reference dates (consent, randomization,
  first / last dose) that drive RFSTDTC, `--DY` and EPOCH.

`engine.ts` runs per domain: build the source records, evaluate the record rules in dependency
order, run the per-subject derives (`--LOBXFL`), sort and number `--SEQ` (ties keep CRF order),
then emit each record with exactly the spec's variables in SDTMIG order (null when empty; the
"Null Exp" columns stay in as null). Partial dates follow SDTMIG §4.4.2 (`UN-MON-YYYY` ->
`YYYY-MM`, `UN-UNK-YYYY` -> `YYYY`, `DD-UNK-YYYY` -> `YYYY---DD`); no imputation. A CRF date
that is not valid is kept as collected, so the ISO 8601 check reports it instead of hiding it.
A value missing from a lookup table is an error. RELREC relates TU.TULNKID (ONE) to
TR.TRLNKID (MANY) and TR.TRLNKGRP to RS.RSLNKGRP (MANY to MANY). EPOCH follows the dates, except
where the CRF structure decides (SDTMIG DS example 1): randomization is SCREENING, end of
treatment TREATMENT, and a screen failure is in SCREENING from consent on.

`spec/sdtmig-meta.json` holds the SDTMIG v3.4 order, label, type and Core of every variable the
spec uses, and the dataset order of the SDTMIG dataset table. The tests check the spec and the
output against it, so a wrong label, Core, type or column order fails `pnpm verify`.

Tests: `scripts/tests/sdtm-rules.test.ts` (one test per §5.1 rule, op and derive, on the
hand-written fragment `scripts/lib/sdtm-fixture.ts`), `sdtm-spec.test.ts` (schema, spec <->
code, every CDASH field mapped or listed in `unmapped`), `sdtm-assertions.test.ts` (the
SDTM-level §5.5 assertions and structural checks on seeds 1-3, each with a data break that must
make it fail), `sdtm-determinism.test.ts` (the trap over generate -> toSdtm) and
`sdtm-golden.test.ts`.

## The ADaM derivation (`adam/`)

`toAdam(sdtm)` derives ADSL, ADRS, ADTR, ADTTE, ADAE and ADGF (data-spec §5.0) by the rules of
§5.2-§5.4. The rules are data: `spec/adam.json` (shape: `spec/adam.schema.json`). Each rule is one
ADaM variable: `{ dataset, variable, label, type, core, op, source, params, when, byKind, rule,
description }`. `source` lists where the value comes from, as SDTM variables (`{ domain,
variable }`) or ADaM variables (`{ dataset, variable }`: the same record or the subject's ADSL
record); a test requires every reference to name a real variable of `spec/sdtm.json` or
`spec/adam.json`, which is what the pipeline page and the Inspector trace.

- `op` is one of `const`, `copy`, `lookup`, `date` (ISO -> numeric date), `day` (relative day),
  `param` (the dataset's parameter table) or `derive:<name>`; `datasets[].records.builder` names
  what one record is (one per subject, per RS overall response, per scan, per parameter, per AE).
  Builders and derives are named pure functions in `adam/derive.ts`; the time-to-event, response
  and rounding algorithms are plain functions of numbers in `adam/tte.ts`.
- `byKind` overrides a rule for one kind of record (BOR / CBOR in ADRS, the best-change record
  in ADTR); `when` makes a value null unless a variable of the same record has one of the listed
  values (e.g. PRADJFL only for randomized subjects).
- Numeric dates are whole days since 1970-01-01. Datasets are derived in spec order, each may
  read the ones before it.

`spec/adam-meta.json` holds the order, label, type and Core of every ADaM variable, with the
public secondary sources where each label and type was found (the ADaMIG text itself needs a
login). Tests: `adam-rules.test.ts` (one test per rule group, op, derive and builder on the
hand-written SDTM fragment `scripts/lib/adam-fixture.ts`, including the worked examples A-D of
data-spec §5.2), `adam-spec.test.ts` (schema, meta, source references, spec <-> code),
`adam-assertions.test.ts` (the ADaM-level §5.5 assertions on seeds 1-3, each with a break that
must make it fail), `adam-oracle.test.ts` (an independent plain implementation of OS, PFS and BOR
reading only SDTM, compared row by row on seeds 1-20), `adam-determinism.test.ts` (the trap over
the whole chain) and `adam-golden.test.ts`.

## Conformance rules (`conformance/`)

`runConformance(input)` runs a catalog of rules (`RULES`, 99 of them) on the output of
`runPipeline()` and returns, per rule, whether it ran and how many issues it found, then the
issues. `input` may hold all three layers or only some (`{ sdtm }`): a rule runs when every layer
it reads is there. It is synchronous, pure and has no Node or DOM dependency, so it runs as is in
a Web Worker; its result is plain JSON. Lint gives `conformance/` the same no-`Date` rule as the
other stages, and the determinism trap runs it (`scripts/tests/conformance-determinism.test.ts`).

Each rule has:

- an id `CL-<layer><nnn>`: `C` CDASH, `S` SDTM, `A` ADaM, `X` across layers (ADaM against the
  SDTM it came from). The numbering and wording are this project's own;
- a severity: `ERROR` (the data is wrong), `WARNING` (a study-level plausibility limit: strata
  agreement, the share of new therapy before progression, visit windows), `INFO` (true and worth
  showing, never a failure: RACE / ETHNIC are bound to a codelist the current CT package retired;
  the AJCC 8th edition stage uses a documented sponsor extension);
- a one-sentence description (English) and a reserved dictionary key `conformance.rules.<id>`;
- its basis (data-spec / study-design sections) and the data-spec §5.5 assertions it implements;
- a check: a pure function of the pipeline output that returns findings. Each issue names the
  rule, the dataset (CDASH form, SDTM domain or ADaM dataset), USUBJID, the record key
  (`AESEQ=3`, `PARAMCD=PFS`, ...), the variable and its value.

The rules never call the mapping or derivation code: dates are read from the text with their own
calendar arithmetic (`conformance/dates.ts`, checked against the generator's day by day), RECIST and the
best overall response are written again in `conformance/recist.ts`. A rule must not throw on dirty
data and must not report what another rule owns (an unreadable date is `CL-S004`'s finding, not a
reason for `CL-S011` to report an AE before the first dose); an empty value that no format or
Required rule covers is reported by the rule that needs it (an AE without a start date by
`CL-S011`, a missing CRF date by `CL-C001`). If a rule throws anyway, the runner
reports that as one ERROR instead of hiding it. On seeds 1-3 the clean output has 0 ERROR and 0
WARNING, and 6 INFO (RACE, ETHNIC; the four RS variables of the AJCC 8th edition stage).

`scripts/lib/{cdash,sdtm,adam}-checks.ts` keep the assertion names the tests use and run the rules
they list; there is one implementation. Tests: `conformance-rules.test.ts` (each rule passes on
the small hand-written study of `scripts/lib/conformance-fixture.ts` and reports two breaks
written for it, plus one case for every other finding branch and threshold, each at exactly the
expected dataset, subject, record key and variable; boundary values; catalog shape; every cited document section exists; coverage), the three `*-assertions.test.ts` (seeds 1-3, each with a break
on real data) and `conformance-inject.test.ts`.

Which rules implement each data-spec §5.5 assertion (`coverage()`; a test requires every assertion
to be covered or listed in `NOT_A_RULE`):

| Assertion | Rules                                                                                                                                                                 |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A01       | CL-C004, CL-S001, CL-A001, CL-X001                                                                                                                                    |
| A02       | CL-C028, CL-S002, CL-A002                                                                                                                                             |
| A03       | CL-S003                                                                                                                                                               |
| A04       | CL-C001, CL-C002, CL-S004, CL-S005                                                                                                                                    |
| A05       | CL-C029, CL-S006                                                                                                                                                      |
| A06       | CL-C007, CL-S008, CL-A003                                                                                                                                             |
| A07       | CL-A004                                                                                                                                                               |
| A08       | CL-C015, CL-S009, CL-A005, CL-X004                                                                                                                                    |
| A09       | CL-C014, CL-S010, CL-A006                                                                                                                                             |
| A10       | CL-C016, CL-S011, CL-A007                                                                                                                                             |
| A11       | CL-C020, CL-A008                                                                                                                                                      |
| A12       | CL-C019, CL-S012                                                                                                                                                      |
| A13       | CL-A009, CL-A010, CL-A011                                                                                                                                             |
| A14       | CL-A012                                                                                                                                                               |
| A15       | CL-C022, CL-C023, CL-S013, CL-A013, CL-A014                                                                                                                           |
| A16       | CL-A015                                                                                                                                                               |
| A17       | CL-C012, CL-S014, CL-A016                                                                                                                                             |
| A18       | CL-C011, CL-S015, CL-A017                                                                                                                                             |
| A19       | CL-C006, CL-S016, CL-A018                                                                                                                                             |
| A20       | — Determinism is a property of the code, not of one output: the golden hash tests run each seed in three time zones and require the committed hash.                   |
| A21       | CL-C013, CL-S017, CL-A020                                                                                                                                             |
| A22       | CL-C013, CL-S018                                                                                                                                                      |
| A23       | CL-C017, CL-S019, CL-A021                                                                                                                                             |
| A24       | CL-C015, CL-S020, CL-A019                                                                                                                                             |
| A25       | CL-C024, CL-A022                                                                                                                                                      |
| A26       | CL-C018, CL-S021, CL-A023                                                                                                                                             |
| A27       | CL-C003, CL-S022                                                                                                                                                      |
| A28       | CL-C021, CL-S023, CL-X003                                                                                                                                             |
| A29       | CL-C024, CL-X002                                                                                                                                                      |
| A30       | — The PFS gap rule is checked against the worked examples A-D of data-spec §5.2 in the derivation tests; the output alone cannot tell a correct gap from a wrong one. |
| A31       | CL-C022, CL-A024                                                                                                                                                      |
| A32       | CL-C008, CL-C010, CL-S024, CL-A025                                                                                                                                    |
| A33       | CL-C030                                                                                                                                                               |
| A34       | CL-C031                                                                                                                                                               |
| A35       | CL-C032                                                                                                                                                               |
| A36       | CL-C033, CL-S029, CL-S030                                                                                                                                             |
| A37       | CL-A031                                                                                                                                                               |
| A38       | CL-X005                                                                                                                                                               |

Rules beyond §5.5: identifier format (`CL-C005`), dosing and follow-up windows (`CL-C009`,
`CL-C026`, `CL-C027`), history (`CL-C025`), Required variables (`CL-S007`, `CL-A028`), arms by
population (`CL-A029`: ITT subjects have ARM / TRT01P, safety subjects ACTARM / TRT01A; ARM and
ACTARM are otherwise empty as in DM, and ADSL.ARMNRS, copied from DM, gives the reason), ADaM
value lists (`CL-A030`), RELREC (`CL-S025`), SV (`CL-S026`), retired codelists and sponsor
extensions (`CL-S027`, `CL-S028`), TEAE and worst-grade flags (`CL-A026`, `CL-A027`).

### Injected defects (`conformance/inject.ts`)

`injectDefects(output, { seed, kinds, perKind })` returns a copy of a pipeline output with known
defects written into one layer, and the list of what went where (dataset, USUBJID, key, variable,
before, after), which is the answer the rules should give. Places are drawn with
`Rng(seed).fork(kind)` among records where the defect is the only thing that changes (for
example, a date that LSTALVDT rests on is never moved), and no two defects share a subject. Every
kind is planned in a fixed order whether it is asked for or not, so a kind lands on the same
records alone and together with the others. Later layers are not re-derived: a defect written
into SDTM stays in SDTM, and the rules of that layer must find it. `detection(injected, result)`
gives, per kind, the layer it was written into, the rules that reported its places and their layer.

| Kind                                                             | Written into | Found by  |
| ---------------------------------------------------------------- | ------------ | --------- |
| `crf-date`: an AE end date that does not exist (day 32)          | CDASH        | `CL-C001` |
| `date-format`: AEENDTC left as DD-MON-YYYY                       | SDTM         | `CL-S004` |
| `date-order`: an AE that starts the day before the first dose    | SDTM         | `CL-S011` |
| `ct-value`: AEOUT = RESOLVED                                     | SDTM         | `CL-S006` |
| `orphan-usubjid`: an AE record whose subject is not in DM        | SDTM         | `CL-S001` |
| `duplicate-key`: an AE record written twice                      | SDTM         | `CL-S002` |
| `seq-gap`: the last EXSEQ skips a number                         | SDTM         | `CL-S003` |
| `required-null`: DSTERM empty                                    | SDTM         | `CL-S007` |
| `after-cutoff`: an AE end date 30 days after the cut-off         | SDTM         | `CL-S005` |
| `pfs-gt-os`: PFS 30 days longer than OS                          | ADaM         | `CL-A004` |
| `bor-pchg`: the best % change of a partial responder set to -10% | ADaM         | `CL-A008` |
| `cnsr-value`: CNSR = 2                                           | ADaM         | `CL-A009` |

The test requires, on seeds 1-3, that every ERROR / WARNING issue of the dirty copy is exactly at
an injected place and from the expected rule, for each kind alone and for all kinds together.
