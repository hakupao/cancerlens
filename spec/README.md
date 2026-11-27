# spec

Mapping specifications as JSON: CDASH -> SDTM and SDTM -> ADaM, and the field registry of the engine. Data only, no code (`pnpm verify:spec`).

- `sdtm.json`: CDASH -> SDTM mapping rules; shape in `sdtm.schema.json`; `sdtmig-meta.json`: the SDTMIG v3.4 order, label, type and Core of the variables used
- `adam.json`: SDTM -> ADaM derivation rules; shape in `adam.schema.json`; `adam-meta.json`: order, label, type and Core of the ADaM variables, with the public secondary sources checked
- `fields.json`: the field registry of the query engine (which ADaM variables can be searched, their kind, allowed values and where the list comes from; derived subject-level fields; the populations; the variables deliberately not registered, with the reason); shape in `fields.schema.json`. The request format is in `docs/request-protocol.md`
- `seed-targets.json`: the seed-selection targets T1–T18 of `docs/study-design.md` §6 (T18 as the rows of §5.1), with the comparison mode, rounding and ambiguity rule; shape in `seed-targets.schema.json`; judged by `src/engine/targets/`
- `seed-scan.json`: the record of the sequential scan that chose the published seed (study-design §6), as `scripts/scan-seeds.ts` wrote it: every seed tried, with each value, the checks it failed and its conformance counts; shape in `seed-scan.schema.json`. Its `versions.sourceSha256` (and `sourceFiles`, the number of files hashed) is the content hash of the source when the scan ran (commit `4fbca99`, the commit before the record was added) and changes with any later edit to the pipeline, engine or spec; `to` is the upper limit given on the command line (1400; the scan stopped at the first passing seed). `scripts/tests/seed-scan-record.test.ts` repeats the scan of 1001–1016 with today's code and requires every other field, value by value, to be the same
- `golden/`: committed hashes and record counts of the published seed (CDASH, SDTM, ADaM); the ADaM hash equals the record's `adamSha256`
