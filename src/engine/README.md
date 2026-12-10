# src/engine

Middle layer: query (groups and conditions), requests on groups (aggregation, flow, analysis)
and the statistics they rest on. May import only
`src/engine/**`, `src/pipeline/**` and `spec/*.json`; no npm packages, no `node:` modules, no UI
text (ids, codes and error codes only). It is as deterministic as the pipeline: the same lint
rules apply (`src/pipeline/README.md`) and `scripts/tests/engine-determinism.test.ts` runs
pipeline + engine under the runtime trap.

## Query (`query/`)

The request format, operators, missing-value and population semantics, per-node counts and
error codes are specified in [`docs/request-protocol.md`](../../docs/request-protocol.md) §1.

- `fields.ts` reads the field registry `spec/fields.json`: the only list of searchable fields,
  their kind and allowed values. The evaluator knows no ADaM variable by name: it sees tables
  linked by a subject key, and the registry (subject dataset, key, populations, derived fields).
  `rwd-fields.ts` reads the OSKELAN-RW cohort's own registry `spec/rwd-fields.json` (same
  grammar, one population `ALL`, no record dataset): every function below takes the registry as
  an argument, and the populations are the registry's keys (`prepare`, `validate`).
- `query/catalog.ts` indexes the registry (`Map` lookups, so `"constructor"` is just an unknown
  field).
- `query/validate.ts` validates and compiles a group in one pass and never throws: every problem
  is a `QueryError` (code, path, English message). Limits: depth 12, 500 nodes, lists of 1000.
- `query/canonical.ts`: `canonicalize(group)`, one string per group (key and list order,
  duplicates, `atLeast: 1`; nothing logical is rewritten).
- `query/prepare.ts`: `prepare(adam)` indexes once (columns by field, records by subject, the
  derived fields, a mask per population of the registry: the trial's four, the cohort's one).
- `query/mask.ts` / `query/evaluate.ts`: `evaluate(prepared, group)` returns population ∩
  condition (USUBJIDs in ADSL order) and the count of every node.
- `query/records.ts`: the masks for the layers above, through the same evaluator: the group's
  subject mask, and `matchRecords(prepared, dataset, where)` (row indexes of the records of one
  dataset that satisfy a record-level condition).

Dependencies run one way: types <- catalog <- validate <- canonical / mask <- prepare <-
evaluate / records. Tests: `scripts/tests/engine-query.test.ts` (hand-written fixture
`scripts/lib/engine-fixture.ts`, one test per cell of kind x operator x hit / miss / missing /
boundary, every error code), `engine-fields.test.ts` (registry schema, adam-meta, sources,
values of seeds 1-3 and the published seed), `engine-full-data.test.ts` (the published seed
against plain filter code, the document's examples, a loose time bound), `engine-fuzz.test.ts`, `engine-determinism.test.ts`.

Measured on the published seed (Node 26, median of warm runs): `prepare` about 2 ms, `evaluate`
of a tree with 20 leaves and 3 `exists` about 0.3 ms.

## Requests (`aggregate/`)

Specified in [`docs/request-protocol.md`](../../docs/request-protocol.md) §2 (aggregate) and §3
(flow): request and result shapes, bucket rules, units, denominators, error codes, the
canonical form.

- `aggregate/run.ts`: `run(prepared, request)`, `validateRequest`, `canonicalizeRequest`. The
  envelope `{ v: 1, type, group }` is checked once (group errors under `group.`), then the
  request type's entry in `TYPES` (a `Map`: compile, execute, canonical form; `protocol.ts`).
  A new type is one more entry.
- `aggregate/aggregate.ts` / `aggregate/flow.ts`: the two types.
- `aggregate/dims.ts`: dimensions; the axis of a field (its buckets in order, the bucket of each
  value) and the condition of a bucket key. Bin edges have one formula, `edge(k)` (origin + k ·
  width, rounded to a decimal scale so 3 · 0.1 is 0.3), used for the
  bounds, the assignment (binary search over the edges, so a value is in `[edge(k), edge(k+1))`
  exactly as the condition says) and the condition.
- `aggregate/calendar.ts`: weeks (Monday), months, quarters, years on integer days, with the
  pipeline's calendar functions.
- `aggregate/summary.ts`: n, missing, mean, sd (n − 1), quartiles by SAS QNTLDEF=5 / R type 2.
- `aggregate/condition.ts`: `bucketCondition(request, key)`, a cell back to a §1 condition.
- `aggregate/ctx.ts`: error collection; the value order (numbers, then strings by code
  point) is `query/order.ts`, exported by `query/index.ts` and used by the aggregation and the
  data table.

Dependencies: types <- ctx <- calendar / summary / dims <- protocol <- aggregate / flow <- run
<- condition; `aggregate/` imports `query/`, never the reverse. Tests:
`scripts/tests/engine-aggregate.test.ts` (fixture `scripts/lib/engine-agg-fixture.ts`; hand-worked
tests across kind x binning x unit x source x normal / empty / missing / boundary, with a few
combinations, such as breaks on an empty group or weeks of a record-level date, left to the
random requests of the full-data test; every error code; every cell checked through
`bucketCondition`), `engine-flow.test.ts`,
`engine-aggregate-full.test.ts` (the published seed and seed 2: the document's examples, reconciliation, the
`bucketCondition` equality on 400 seeded random requests, ten requests recounted by plain loops,
a loose time bound), `engine-records.test.ts`, and the requests in `engine-determinism.test.ts`.

Measured on the published seed (Node 26, median of 501 warm runs): the AE table (ADAE, term x arm) 0.3 ms,
arm x best response 0.05 ms, age summary by arm 0.1 ms, the three-step flow 0.04 ms.

## Statistics (`stats/`)

The numeric core, specified in [`docs/statistical-methods.md`](../../docs/statistical-methods.md):
pure functions on plain arrays, written without a statistics library (no candidate met the
requirements; see that document §6).

- `stats/check.ts`: entry checks. Bad input (NaN, Infinity, negative times, events other than
  0 / 1, mixed labels, lengths that differ, counts above n) throws a `StatsInputError` with a
  stable code: requests are validated before they get here, so this is a programming error.
- `stats/dist.ts`: normal, χ², t, incomplete gamma and beta and their inverses; upper tails
  computed directly; every loop capped.
- `stats/km.ts` (Kaplan-Meier, Greenwood, log-log interval, quantiles with the midpoint rule,
  Brookmeyer-Crowley), `stats/logrank.ts` (+ `stats/linalg.ts`), `stats/cox.ts` (one covariate,
  Efron / Breslow, strata, statuses for the cases that cannot be estimated),
  `stats/proportions.ts`, `stats/table1.ts` (χ², Fisher, Welch, Wilcoxon).
- `stats/cif.ts`: competing risks (statistical-methods §8): the Aalen-Johansen cumulative
  incidence with its delta-method standard error and log(−log) interval, and Gray's K-sample test
  (ρ = 0, optional strata; the same statistic as R cmprsk, with the statuses `one-group`,
  `no-events`, `singular`, `negative-statistic`).
- `stats/cutpoint.ts`: the percentile of a cut (integer rank, Hyndman-Fan type 1) and the cut-point
  analysis (§9): per cut, the arm comparison above and below it (Cox, log-rank, a status for a side
  that cannot be compared) and a descriptive interaction test.

Dependencies: check <- dist <- km / logrank / cox / proportions / table1 / cif (linalg <- logrank,
cif); cox, logrank <- cutpoint.
Tests: `engine-stats-reference.test.ts` (against lifelines, statsmodels, scipy and mpmath through
`scripts/reference/`), `engine-stats-hand.test.ts` (hand-worked examples and identities),
`engine-stats-guards.test.ts` (invalid input throws within 50 ms), `engine-stats-cif-reference.test.ts`
(cumulative incidence and cut points against statsmodels, lifelines and numpy, Gray's test against R
cmprsk) and `engine-stats-competing.test.ts` (hand-worked examples, identities, edge cases).

## Analysis requests (`analysis/`)

`km`, `tte`, `forest`, `response`, `table1`: entries of the same request registry
(`aggregate/run.ts`), specified in [`docs/request-protocol.md`](../../docs/request-protocol.md) §4.
`analysis/common.ts` reads the ADTTE record of a parameter per subject (exclusions counted) and the
levels of a field (the aggregation's axis), `analysis/tte.ts` the two arms and their reference
(shared with `forest`), `analysis/table1.ts` the baseline table (§4.7: counts or summaries per
column, and a test per row with the functions of `stats/`). Results are in days; `DAYS_PER_MONTH`
converts for display. Tests: `engine-analysis-requests.test.ts` (hand-written data: shapes,
statuses, every error code), `engine-table1.test.ts` (the same for `table1`),
`engine-analysis-full.test.ts` (the published seed against plain code and the reference, the
document's examples, a loose time bound), `engine-page-reference.test.ts` (the analysis page's
requests on the published seed against lifelines, statsmodels and scipy), and the five requests
in `engine-determinism.test.ts`.

`analysis/competing.ts` is not a request either: plain inputs for `stats/` derived at run time from
ADTTE and ADSL (statistical-methods §8.3, §9): `cifA` (progression vs death without documented
progression), `cifB` (death by a chosen cause) and `cutpointData` (ITT subjects with an ORV-BM1
value, their PFS and arm); an arm other than the two of the trial is an error. `competingRisks`
and `cutpointRun` run them for a set of subjects (the analysis page's further analyses, run in the
browser for the current group): the cumulative incidence per planned arm with Gray's test
stratified by the three randomization factors (as `tte`), and the 13 cuts with the unstratified
Cox fit and log-rank test of every subject with a value.
Tests: `engine-stats-competing.test.ts` (hand-written records); `src/ui/analysis/competing.test.ts`
(the published seed against the Step 39 reference numbers).

`analysis/rwd-overview.ts` (`overview`) is not a request either: the OSKELAN-RW cohort's overview
from its analysis datasets (`src/pipeline/rwd/`), for a set of patients (Step 44a): the patients by
cancer and by index year, the recorded deaths, the patients with two or more lines, the median
follow-up (reverse Kaplan–Meier of rwOS), rwOS by cancer in the `km` result's shape with the
numbers at risk every 12 months (each curve cut where fewer than 10 patients are still followed,
`KM_MIN_AT_RISK`), and the share of each cancer's patients with each variable
recorded (a marker of another cancer: not applicable, never 0%). Tests:
`src/ui/rwd/overview.test.ts` (the published cohort against plain counts and the KM functions).
Each curve carries the cancers' fixed order (`levels`), so its colour and line type are its
cancer's in every group (Step 44c).

`analysis/rwd-explore.ts` (`explore`, `lineFlow`) is not a request either: the cohort search
page's numbers for a set of patients (Step 44c). The distributions: age in five-year bins, stage
and ECOG with "not recorded" as a level, each cancer's markers (applicability from the cancer,
never from an empty value; "NOT TESTED" is never a result; the prostate hormone status and the
kidney prognostic group are assessments, "not recorded"), the share tested by index year. The
treatment-line flow of one cancer, in the shape of a `flow` result: line 1 → 2 → 3 by regimen
class (ADLOT), and after each line the next line or one end, in this order: a recorded death;
records stopped (the last record more than `RECORDS_END_DAYS` = 180 days before the cut-off);
no next line yet; after line 3, a fourth line. Every line node's patients leave it (flow
conservation). Tests: `src/ui/rwd/explore.test.ts`.

`analysis/rwd-endpoints.ts` (`endpoints`, `splitChoices`) is not a request either: the cohort's
real-world endpoints for a set of patients, optionally split by one field (Step 44d). The fields
(`SPLIT_FIELDS`) are the cohort registry's categories and ordinals with listed values, so never
the treatment lines, death or the number of metastasis sites; a marker keeps its cancer's patients
only (the others have no value: not applicable, not a level). Levels are the listed values with
patients, then "not recorded"; more than `SPLIT_MAX_LEVELS` = 5 is not split (`too-many`), one
level is drawn and compared with nothing (`one-level`). rwOS and rwTTNT in the `km` result's
shape (cut where fewer than 10 are followed, as the overview); the cumulative incidence of
RWTTNT's next line (EVNTDESC NEXT LINE, cause 1) and of death before it (RECORDED DEATH, cause 2;
any other event throws), Gray's test (ρ = 0, unstratified) of each across two or more levels; with
exactly two levels, neither of them not recorded (`hrMissingLevel` otherwise), the unadjusted Cox
model of the second against the first for both endpoints.
Tests: `src/ui/rwd/endpoints.test.ts` (plain counts, the two incidences summing to one minus the
rwTTNT curve, the engine's Cox model).

`analysis/difference.ts` (`rateDifference`) is not a request: the difference of two rates whose
counts an aggregate result holds (the analysis page's adverse event rates by arm), with the Wald
interval of `stats/` and the `response` request's rule for a zero-width interval (`out-of-range`).
The interface never imports `stats/` itself; `scripts/tests/safety-reference.test.ts` checks the
differences against statsmodels.

Measured on the published seed (Node 26, median of 501 warm runs): `tte` stratified 0.2 ms,
`forest` with the 12 subgroup variables 1.1 ms, `km` by arm 0.06 ms, `response` 0.03 ms.

## Seed-selection targets (`targets/`)

The targets T1–T18 of [`docs/study-design.md`](../../docs/study-design.md) §6 (T18 expanded into
the rows of §5.1) are data, [`spec/seed-targets.json`](../../spec/seed-targets.json): per check
its quantity, bounds (end points included or not), rounding and the cell of the document it
implements. The judge lives in the engine, not in `scripts/`, so that the data-pipeline page can
judge a seed a reader picks with the same code that chose the published seed.

- `targets/measure.ts`: `measure(prepared, spec)` takes every quantity from the requests above
  (`aggregate`, `tte`, `km`, `forest`, `response`; no statistics of its own) and keeps
  intermediate values (`detail`) for the scan record.
- `targets/exact.ts`: values as doubles and, when they are ratios of integers (counts,
  percentages of counts, medians in days), as exact ratios, so that a value on a bound is
  compared exactly in every JavaScript engine; rounding with ties away from zero.
- `targets/judge.ts`: `judge(measurement, spec)` / `judgeSeed(pipelineResult)`: each check in
  both comparison modes (`raw`, `rounded`; the seed is selected in `raw`), the conformance
  condition (`judgeSeed` runs the pipeline's conformance rules on the same CDASH, SDTM and ADaM
  data, so no caller can leave it out; `judge` takes the counts, so it is tested on hand-made
  ones), with the ambiguity flags (`near`: a compared value within
  a relative 10⁻⁹ of a decision point; `ambiguous`: the same, restricted by the spec's scope), per
  target, and the decision in the mode the spec selects (`pass`, `fail`, or `ambiguous` when the
  outcome depends on an ambiguous comparison).

Tests: `seed-targets-spec.test.ts` (schema; every check against the two tables of the
document, parsed), `seed-targets-judge.test.ts` (hand-made quantities: every bound on, just
inside and just outside; the rounded mode; the rules; the T13 counts),
`seed-targets-seed1.test.ts` (seed 1, a fixed test seed that fails some targets, and the
published seed against plain code and the CDASH distribution report), the judge in
`engine-determinism.test.ts`. The scan itself is `scripts/scan-seeds.ts`; its record is
`spec/seed-scan.json`, and `seed-scan-record.test.ts` repeats the scan and compares.
