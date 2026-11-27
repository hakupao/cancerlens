# src/engine

Middle layer: query (groups and conditions), requests on groups (aggregation, flow), later
statistics. May import only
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
- `query/catalog.ts` indexes the registry (`Map` lookups, so `"constructor"` is just an unknown
  field).
- `query/validate.ts` validates and compiles a group in one pass and never throws: every problem
  is a `QueryError` (code, path, English message). Limits: depth 12, 500 nodes, lists of 1000.
- `query/canonical.ts`: `canonicalize(group)`, one string per group (key and list order,
  duplicates, `atLeast: 1`; nothing logical is rewritten).
- `query/prepare.ts`: `prepare(adam)` indexes once (columns by field, records by subject, the
  derived fields, the four population masks).
- `query/mask.ts` / `query/evaluate.ts`: `evaluate(prepared, group)` returns population ∩
  condition (USUBJIDs in ADSL order) and the count of every node.
- `query/records.ts`: the masks for the layers above, through the same evaluator: the group's
  subject mask, and `matchRecords(prepared, dataset, where)` (row indexes of the records of one
  dataset that satisfy a record-level condition).

Dependencies run one way: types <- catalog <- validate <- canonical / mask <- prepare <-
evaluate / records. Tests: `scripts/tests/engine-query.test.ts` (hand-written fixture
`scripts/lib/engine-fixture.ts`, one test per cell of kind x operator x hit / miss / missing /
boundary, every error code), `engine-fields.test.ts` (registry schema, adam-meta, sources,
values of seeds 1-3), `engine-full-data.test.ts` (seed 1 against plain filter code, the
document's examples, a loose time bound), `engine-fuzz.test.ts`, `engine-determinism.test.ts`.

Measured on seed 1 (Node 26, median of warm runs): `prepare` about 2 ms, `evaluate` of a tree
with 20 leaves and 3 `exists` about 0.3 ms.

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
- `aggregate/ctx.ts`: error collection and the value order (numbers, then strings by code
  point).

Dependencies: types <- ctx <- calendar / summary / dims <- protocol <- aggregate / flow <- run
<- condition; `aggregate/` imports `query/`, never the reverse. Tests:
`scripts/tests/engine-aggregate.test.ts` (fixture `scripts/lib/engine-agg-fixture.ts`; hand-worked
tests across kind x binning x unit x source x normal / empty / missing / boundary, with a few
combinations, such as breaks on an empty group or weeks of a record-level date, left to the
random requests of the full-data test; every error code; every cell checked through
`bucketCondition`), `engine-flow.test.ts`,
`engine-aggregate-full.test.ts` (seeds 1 and 2: the document's examples, reconciliation, the
`bucketCondition` equality on 400 seeded random requests, ten requests recounted by plain loops,
a loose time bound), `engine-records.test.ts`, and the requests in `engine-determinism.test.ts`.

Measured on seed 1 (Node 26, median of 501 warm runs): the AE table (ADAE, term x arm) 0.3 ms,
arm x best response 0.05 ms, age summary by arm 0.1 ms, the three-step flow 0.04 ms.
