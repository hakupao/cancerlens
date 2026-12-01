# scripts

Build-time and verification scripts, run with Node's built-in TypeScript support
(`node scripts/<name>.ts`). `lib/` holds the pure functions that the unit tests cover.

- `scan-denylist.mjs`: blocks commits that contain private-list terms
- `verify-i18n-keys.ts`: en/ja/zh dictionaries have identical keys and no empty values
- `verify-spec-data-only.ts`: `spec/` holds only `.json` data (and `.md` notes), no code
- `lib/pipeline-lint.ts`: ESLint rules for `src/pipeline/**` and `src/engine/**` (first line of defence, run by `pnpm lint`)
- `lib/determinism-trap.ts`: runtime trap (`assertDeterministicModule`) that makes clock and random sources throw; the final
  guarantee that `src/pipeline` is deterministic (see `src/pipeline/README.md`). It re-exports `stableSerialize` / `hashOf`
  from `src/pipeline/hash.ts`, the one SHA-256 shared with the site
- `build-font-css.ts`: writes the `@font-face` rules from the vendored IBM Plex CSS (`public/fonts/README.md`)
- `build-favicon.ts` (`pnpm icon`): writes the site icon, `src/app/icon.svg` and `src/app/favicon.ico` (16, 32, 48 px PNGs,
  drawn without dependencies from `lib/favicon.ts` in the colours of the top strip); `tests/favicon.test.ts` fails while
  either committed file is out of date
- `update-golden.ts`: rewrites `spec/golden/cdash.json`, `sdtm.json` and `adam.json` (hash and record counts of the published seed)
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
