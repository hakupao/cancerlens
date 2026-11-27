# spec

Mapping specifications as JSON: CDASH -> SDTM and SDTM -> ADaM, and the field registry of the engine. Data only, no code (`pnpm verify:spec`).

- `sdtm.json`: CDASH -> SDTM mapping rules; shape in `sdtm.schema.json`; `sdtmig-meta.json`: the SDTMIG v3.4 order, label, type and Core of the variables used
- `adam.json`: SDTM -> ADaM derivation rules; shape in `adam.schema.json`; `adam-meta.json`: order, label, type and Core of the ADaM variables, with the public secondary sources checked
- `fields.json`: the field registry of the query engine (which ADaM variables can be searched, their kind, allowed values and where the list comes from; derived subject-level fields; the populations; the variables deliberately not registered, with the reason); shape in `fields.schema.json`. The request format is in `docs/request-protocol.md`
- `seed-targets.json`: the seed-selection targets T1–T18 of `docs/study-design.md` §6 (T18 as the rows of §5.1), with the comparison mode, rounding and ambiguity rule; shape in `seed-targets.schema.json`; judged by `src/engine/targets/`
- `golden/`: committed hashes and record counts of the temporary seed (CDASH, SDTM, ADaM)
