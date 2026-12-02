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

**The analysis page** has its own reference, separate from the files above (their meaning is
unchanged): `make-page-inputs.ts` writes `page-inputs.json` from `../lib/page-reference-inputs.ts`
(the published seed's subjects as columns, no subject ids), `page_reference.py` writes
`page-expected.json` with the same pinned libraries: the Kaplan-Meier curves of the page (PFS, OS,
DoR by arm, sex and ECOG: n, events, medians and their intervals, the risk table, S(t) and its
interval at the risk times), the comparison of the arms (stratified and not), every forest row,
Table 1 (counts, summaries, which test and its result) and every CONSORT box, each decided from
the columns without the engine. `scripts/tests/engine-page-reference.test.ts` compares the engine,
`e2e/analysis-tte.spec.ts` the text on the page.

```sh
node scripts/reference/make-page-inputs.ts
uv run --no-project --python 3.12 --with 'lifelines==0.30.3' --with 'statsmodels==0.15.0' \
  --with 'scipy==1.18.1' --with 'mpmath==1.3.0' python -I scripts/reference/page_reference.py
```

**The response section** of the analysis page has a third reference, again separate:
`make-response-inputs.ts` writes `response-inputs.json` from `../lib/response-reference-inputs.ts`
(the published seed's ITT subjects in ADSL order, which is id order: a subject is its position;
no ids, only the SHA-256 of the ids in that order, which the test checks), and
`response_reference.py` writes `response-expected.json` with the same pinned libraries, and numpy
and pandas pinned too: the
objective response rates for BOR and CBOR (statsmodels Clopper-Pearson and Wald difference), the
waterfall (the window, the percentage change and its rounding computed from the raw sums: every
bar's subject, value and response, the subjects without one), every spider line, every swimmer
lane (bars, end, first progression, first response) and the Sankey counts.
`scripts/tests/response-reference.test.ts` compares the engine and the page's model (over 14,000
items); `e2e/analysis-linked.spec.ts` compares the page's waterfall with it.

```sh
node scripts/reference/make-response-inputs.ts
uv run --no-project --python 3.12 --with 'lifelines==0.30.3' --with 'statsmodels==0.15.0' \
  --with 'scipy==1.18.1' --with 'mpmath==1.3.0' --with 'numpy==2.5.5' --with 'pandas==2.3.3' \
  python -I scripts/reference/response_reference.py
```

**The safety section** has a fourth reference, again separate: `make-safety-inputs.ts` writes
`safety-inputs.json` from `../lib/safety-reference-inputs.ts` (the published seed's safety
population in ADSL order, a subject being its position; no ids, only the SHA-256 of the ids in that
order; the ADAE records with the demo dictionary's term and group, grade, relatedness and the two
first-worst-occurrence flags), and `safety_reference.py` writes `safety-expected.json` with the same
pinned environment: for six groups (all, RAS wild-type, the control arm as planned, one patient, a
patient without any treatment-emergent event, none) and both every event and treatment-related
only, the arms' sizes, "any adverse event", every organ-system group and event term at any grade
and grade ≥ 3 in the page's order, the butterfly plot's rows and every difference with its Wald
interval (statsmodels, checked against the formula), the grade ≥ 3 records of request-protocol
§2.8 example 6, and whether the flags give the same patients. `scripts/tests/safety-reference.test.ts`
compares the engine and the page's model, `e2e/analysis-safety.spec.ts` the page.

```sh
node scripts/reference/make-safety-inputs.ts
uv run --no-project --python 3.12 --with 'lifelines==0.30.3' --with 'statsmodels==0.15.0' \
  --with 'scipy==1.18.1' --with 'mpmath==1.3.0' --with 'numpy==2.5.5' --with 'pandas==2.3.3' \
  python -I scripts/reference/safety_reference.py
```
