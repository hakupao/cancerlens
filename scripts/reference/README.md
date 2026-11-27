# scripts/reference

Reference values for the statistics engine (`src/engine/stats/`), computed by established
libraries on synthetic inputs. `scripts/tests/engine-stats-reference.test.ts` compares the engine
with them; `docs/statistical-methods.md` §7 lists the tolerances and the differences in
convention.

- `make-inputs.ts` writes `inputs.json` from `../lib/reference-inputs.ts`: the PFS and OS data of
  seeds 1–3 and of the published seed (1016) of this repository's pipeline (time, event, arm,
  stratum; no subject ids), hand-made survival datasets for the edge cases (heavy ties, a stratum
  with one group, a group without events, all censored, n = 1 and 2, every event on one day, an
  event and a censoring at the same time), response counts, contingency tables, samples and
  distribution points. No real patient data: the classic textbook survival datasets are real
  patients and are not used.
- `reference.py` reads `inputs.json` and writes `expected.json` (with the SHA-256 of the inputs and
  the library versions). It refuses to run with other versions than the pinned ones:

  ```sh
  node scripts/reference/make-inputs.ts
  uv run --no-project --python 3.12 --with 'lifelines==0.30.3' --with 'statsmodels==0.15.0' \
    --with 'scipy==1.18.1' --with 'mpmath==1.3.0' python -I scripts/reference/reference.py
  ```

The test fails when `inputs.json` no longer matches the pipeline or `expected.json` was not
recomputed from it; rerun both commands after a change to the generated data.
