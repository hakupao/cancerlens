# src/pipeline/rwd

The OSKELAN-RW real-world cohort (synthetic data): two hospital exports (SRC) -> OMOP-style CDM ->
analysis datasets in the shape of ADaM (ANL), with its own conformance rules. The specification is
[`docs/rwd-data-spec.md`](../../../docs/rwd-data-spec.md); the vocabulary, regimen classes, columns
and value maps are data in [`spec/rwd.json`](../../../spec/rwd.json).

It is kept apart from the trial pipeline: its own seed (`published.ts`), random streams, golden
files (`spec/golden/rwd-*.json`) and rule catalog. `src/pipeline/index.ts` does not export it, so
the trial worker and pages do not load it; the cohort worker is `src/ui/data/rwd.worker.ts`,
started by the cohort's pages only (`src/ui/data/rwd-start.ts`), which posts the analysis
datasets with the three fingerprints and keeps the source and CDM layers to itself.
It follows every rule of [`../README.md`](../README.md): seeded `Rng` only, integer days, no `Date`
(lint), synchronous plain-JSON output (determinism trap).

| File             | What it does                                                                                             |
| ---------------- | -------------------------------------------------------------------------------------------------------- |
| `design.ts`      | The design values (distributions, rates, regimen choices) and the typed view of `spec/rwd.json`          |
| `generate.ts`    | `simulate(seed)`: the latent history of each patient; `writeSrc` / `generateRwdSrc`: the two exports     |
| `cdm.ts`         | `toCdm(src)`: date parsing per system, value maps, de-duplication, date imputation, lines into `episode` |
| `lines.ts`       | `deriveLines(admins)`: the treatment-line rules R1-R4                                                    |
| `analysis.ts`    | `toAnl(cdm)`: ADSL, ADTTE (rwOS, rwTTNT, rwTTD per line), ADLOT                                          |
| `conformance.ts` | `runRwdConformance(data)`: the `RW-*` rules (SRC, CDM, ANL, cross-layer)                                 |
| `targets.ts`     | The seed-selection targets (`spec/rwd-targets.json`)                                                     |
| `index.ts`       | `runRwd(seed)`, `rwdFingerprints(data)` and the exports                                                  |

Streams: `cohort` (cancer split, system, index date, in patient order); per patient `pt/<i>` with
the children `demo`, `dx`, `bio`, `out`, `lot`, `enc`, `dq`.

Tests (`scripts/tests/rwd-*.test.ts`): line rules and every reachable line transition
(`rwd-lines`), the trap over every stage (`rwd-determinism`), golden hashes in three time zones
(`rwd-golden`), one break per conformance rule (`rwd-conformance`), spec <-> output and the seed
scan (`rwd-spec`), an independent reading of the sources (`rwd-oracle`); in the browser,
`e2e/rwd-worker.spec.ts` (the worker alone) and `e2e/rwd.spec.ts` (the cohort's pages).
