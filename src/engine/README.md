# src/engine

Middle layer: query (groups and conditions), later aggregation and statistics. May import only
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

Dependencies run one way: types <- catalog <- validate <- canonical / mask <- prepare <-
evaluate. Tests: `scripts/tests/engine-query.test.ts` (hand-written fixture
`scripts/lib/engine-fixture.ts`, one test per cell of kind x operator x hit / miss / missing /
boundary, every error code), `engine-fields.test.ts` (registry schema, adam-meta, sources,
values of seeds 1-3), `engine-full-data.test.ts` (seed 1 against plain filter code, the
document's examples, a loose time bound), `engine-fuzz.test.ts`, `engine-determinism.test.ts`.

Measured on seed 1 (Node 26, median of warm runs): `prepare` about 2 ms, `evaluate` of a tree
with 20 leaves and 3 `exists` about 0.3 ms.
