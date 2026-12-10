# scripts

Build-time and verification scripts, run with Node's built-in TypeScript support
(`node scripts/<name>.ts`). `lib/` holds the pure functions that the unit tests cover.

- `scan-denylist.mjs`: blocks commits that contain private-list terms
- `verify-i18n-keys.ts`: en/ja/zh dictionaries have identical keys and no empty values
- `verify-spec-data-only.ts`: `spec/` holds only `.json` data (and `.md` notes), no code
- `verify-consistency.ts` (`pnpm verify:consistency`): five consistency checks, each printing what it inspected
  (a check that inspects nothing fails) and OK or its findings; all five run, exit code 1 when any failed. The last
  step of `pnpm verify` (about 1 s).
  1. one population: the groups of `e2e/consistency.spec.ts` tell SCREENED / ITT / SAF apart (`lib/consistency-groups.ts`);
     the pages themselves: `pnpm build && pnpm exec playwright test e2e/consistency.spec.ts`
  2. i18n coverage: every registry field has a name and every category value the charts label (registry list plus the
     values in the published datasets) a translation in en / ja / zh, or is on the allow-list (`lib/i18n-coverage.ts`)
  3. banned APIs: the import closure of `src/pipeline/index.ts`, `src/ui/data/pipeline.worker.ts`, `src/pipeline/rwd/index.ts`
     and `src/ui/data/rwd.worker.ts` stays in the
     determinism lint scope (`lib/pipeline-lint.ts` as `eslint.config.mjs` applies it, ignores included; the worker
     under `pipelineWorkerConfig`, which only adds `self` and `performance.now()`) or on an allow-list of files with
     reasons, today only `spec/*.json` (`lib/dep-closure.ts`)
  4. cycles: the dependency-cruiser graph of `src`, `scripts` and `e2e` (as `pnpm check:deps`) holds the workers, `.ts` and `.tsx`, and has no cycle
     (found from the edges, so it does not rely on the `no-circular` rule of the configuration)
  5. spec = implementation: docs/data-spec.md §2.1 / §2.2 (views, coverage matrix, against spec/adam.json and the
     pages' requests; V14 is `READOUT_REQUESTS` of `src/ui/home/results.ts`, the list the key results run), §4 (against spec/sdtm.json), §5.0 (against spec/adam.json), §5.5 and the assertion table of
     `src/pipeline/README.md` (against the conformance catalog) (`lib/doc-spec.ts`); §3 is `tests/cdash-meta.test.ts`'s
     Known limit: for V2-V13 the request parameters are written in the runner (only the builders are the pages'
     own); a page that switches builder or parameters, or writes a request literal, is not seen. The worst case is a
     missed drift of the docs §2.2 matrix; the data are not affected.
- `lib/pipeline-lint.ts`: ESLint rules for `src/pipeline/**` and `src/engine/**` (first line of defence, run by `pnpm lint`)
- `lib/determinism-trap.ts`: runtime trap (`assertDeterministicModule`) that makes clock and random sources throw; the final
  guarantee that `src/pipeline` is deterministic (see `src/pipeline/README.md`). It re-exports `stableSerialize` / `hashOf`
  from `src/pipeline/hash.ts`, the one SHA-256 shared with the site
- `build-font-css.ts`: writes the `@font-face` rules from the vendored IBM Plex CSS (`public/fonts/README.md`)
- `build-favicon.ts` (`pnpm icon`): writes the site icon, `src/app/icon.svg` and `src/app/favicon.ico` (16, 32, 48 px PNGs,
  drawn without dependencies from `lib/favicon.ts` in the colours of the top strip); `tests/favicon.test.ts` fails while
  either committed file is out of date
- `update-golden.ts`: rewrites `spec/golden/cdash.json`, `sdtm.json` and `adam.json` (hash and record counts of the published seed)
- `update-rwd-golden.ts` (`pnpm golden:rwd`): rewrites `spec/golden/rwd-src.json`, `rwd-cdm.json` and `rwd-anl.json` (the published cohort seed); never touches the trial's files (`lib/rwd-golden.ts`)
- `scan-rwd-seeds.ts --to <seed> [--from <seed>]`: the cohort's sequential seed scan against `spec/rwd-targets.json` (`lib/rwd-seed-scan.ts`); writes `spec/rwd-seed-scan.json`
- `measure-pipeline.ts <outDir> [seed]` (default: the published seed): times generate / toSdtm / toAdam / the conformance rules (clean and with injected defects) and measures the minified bundles
- `report-distribution.ts [seed]` (default: the published seed): prints the CDASH distribution table against study-design §5.1 / §6
- `scan-seeds.ts [--from <seed>] --to <seed> [--out <file>]`: the sequential seed scan of study-design §6 against
  `spec/seed-targets.json` (`lib/seed-scan.ts`); stops at the first seed that passes every target, or at an ambiguous one;
  `--from` defaults to the spec's `scan.start` (1001); exit code 0 selected, 2 bad arguments, 3 ambiguous, 4 none in the range; the record carries a content hash of the pipeline, engine and spec sources.
  The record of the scan that chose the published seed is `spec/seed-scan.json`
- `lib/targets-chain.ts`: pipeline -> seed-selection judge, for the determinism trap
- `lib/cdash-checks.ts`, `lib/sdtm-checks.ts`, `lib/adam-checks.ts`: the consistency assertions of data-spec §5.5
  by layer, as the assertion tests name them; each runs the conformance rules it lists
  (`src/pipeline/conformance`), and each has a guard test on real data
- `lib/conformance-fixture.ts`: the small hand-written study (CDASH, mapped and derived) for the per-rule tests
- `lib/sdtm-fixture.ts`: the hand-written CDASH fragment for the SDTM rule tests
- `lib/adam-fixture.ts`: hand-written SDTM fragments for the ADaM rule tests
- `lib/engine-fixture.ts`: the hand-written ADaM fragment (10 subjects) for the query engine tests
- `lib/engine-chain.ts`: pipeline -> prepare -> evaluate for a set of representative groups (determinism trap, full-data checks)
- `lib/adam-oracle.ts`: an independent plain implementation of OS, PFS and BOR, compared with the ADaM derivation
- `reference/`: reference values for the statistics engine from established Python libraries (see its README);
  `lib/reference-inputs.ts` builds its synthetic inputs
- `lib/cdash-stats.ts`: the distribution table; `lib/golden.ts`: golden hash helpers
- `tests/`: generator, SDTM mapping, ADaM derivation, conformance and query engine tests (unit, rules, spec <-> code, determinism trap, golden hash, assertions and their guards, injected defects)
