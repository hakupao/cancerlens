# CancerLens — Request Protocol

Every view of the site asks the engine (`src/engine/`) for data with a plain JSON request. The
Inspector shows that request, lets the reader edit it, and runs it again. This document is the
contract between the views and the engine. All the data is synthetic.

## 1. Groups and conditions

A **group** is a set of subjects defined by conditions, for example "RAS wild-type, left-sided
primary". The explore page builds groups, saves them in the browser, and every other view can be
restricted to one. (A **cohort** is something else: a patient group of the study design, such as
the two arms.)
Saved groups live in this browser only, under the localStorage key `cl-saved-groups`, at most 50;
when they are read back each one is validated as in §1.8, and an entry that is not valid is
dropped. The real-world cohort's search page keeps its own list by the same rules, at most 50 under
`cl-rwd-saved-groups`; a group there is `{ "v": 1, "where": ... }`, without `population` (it is
always every patient of the cohort), on the cohort's own fields (`spec/rwd-fields.json`). The two
lists are never mixed: a group of one is not valid in the other.

### 1.1 Shape

```json
{
  "v": 1,
  "population": "ITT",
  "where": { "field": "ADSL.RASSTAT", "op": "in", "value": ["WILD-TYPE"] }
}
```

| Key          | Meaning                                                                              |
| ------------ | ------------------------------------------------------------------------------------ |
| `v`          | Version of the group format. Only `1` exists; anything else is rejected (`VERSION`). |
| `population` | The base the conditions are applied to (§1.5). Required: there is no default.        |
| `where`      | One condition node. `{ "and": [] }` (no condition) selects the whole population.     |

A condition node is exactly one of:

| Node   | Shape                                                 | Meaning                                                                                         |
| ------ | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| and    | `{ "and": [node, ...] }`                              | All children hold. An empty `and` holds for everyone.                                           |
| or     | `{ "or": [node, ...] }`                               | At least one child holds. An empty `or` holds for nobody.                                       |
| not    | `{ "not": node }`                                     | The complement of the child (§1.4).                                                             |
| leaf   | `{ "field": id, "op": operator, "value": ... }`       | A comparison on one field (§1.2, §1.3). `isMissing` / `notMissing` take no value.               |
| exists | `{ "exists": dataset, "where": node, "atLeast"?: n }` | The subject has at least `n` (default 1) records of `dataset` that each satisfy `where` (§1.6). |

Unknown keys are errors, so a typo cannot be silently ignored.

### 1.2 Fields

The searchable fields are listed in [`spec/fields.json`](../spec/fields.json) (shape:
`spec/fields.schema.json`). A field id is `<DATASET>.<VARIABLE>`, for example `ADSL.AGE` or
`ADAE.ATOXGRN`. Labels come from `spec/adam-meta.json`; the registry adds the kind and, for
categories, the allowed values in display order with the list they come from (a CDISC codelist,
a lookup of the derivation specification, or a study decision).

`ADSL` has one record per screened subject. Fields of the other datasets (`ADTTE`, `ADRS`,
`ADTR`, `ADAE`) have several records per subject and can only be used inside `exists`.

**Derived fields** are subject-level values computed from records, defined declaratively in the
same file (source dataset, a condition in this grammar, the variable taken and how the records
are reduced to one value). They behave like ADSL fields:

| Field             | Kind    | Definition                                                                                        |
| ----------------- | ------- | ------------------------------------------------------------------------------------------------- |
| `DERIVED.BOR`     | ordinal | ADRS `AVALC` where `PARAMCD = BOR` (unconfirmed best overall response). Missing without a record. |
| `DERIVED.CBOR`    | ordinal | The same with `PARAMCD = CBOR` (confirmed).                                                       |
| `DERIVED.AEWORST` | ordinal | The highest ADAE `ATOXGRN` among records with `TRTEMFL = Y`. Missing (not 0) without a TEAE.      |
| `DERIVED.PFSEVFL` | flag    | `Y` when the ADTTE PFS record is an event (`CNSR = 0`), `N` when censored. Missing without one.   |
| `DERIVED.OSEVFL`  | flag    | The same for OS.                                                                                  |

How the records become one value (`from.reduce` in the registry): `first` takes the first
matching record in dataset order, `max` / `min` the highest / lowest value (by list order for an
ordinal, numerically otherwise). Records whose value is null are skipped, not taken as the value;
a subject with no value left is missing. An optional `map` recodes the value (an unmapped value
becomes missing).

### 1.3 Kinds and operators

Every field has one of five kinds. The operators are few and do not overlap: a one-ended
`between` is "at least" or "at most", so there is no separate `>=` / `<=`.

| Kind       | Values                                                                                                                 | Operators                                                                      |
| ---------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `category` | strings (or numbers, e.g. `CNSR`) from the field's list; identifiers such as `USUBJID` are open (any string)           | `in`, `notIn` (a non-empty list), `isMissing`, `notMissing`                    |
| `ordinal`  | values from an ordered list (`STAGEDX` I < II < III < IV, `ECOGBL` 0-4, `ATOXGRN` 1-5, `AVALC` CR < PR < SD < PD < NE) | `in`, `between` `{ "min"?, "max"? }` by list order, `isMissing`, `notMissing`  |
| `flag`     | `"Y"` / `"N"`                                                                                                          | `is`; `isMissing` / `notMissing` only when "no" is written `N` (see below)     |
| `number`   | finite numbers, with a unit                                                                                            | `between` `{ "min"?, "max"? }`, `lt`, `gt` (strict), `isMissing`, `notMissing` |
| `date`     | ISO `YYYY-MM-DD` strings in the request                                                                                | `between` `{ "min"?, "max"? }`, `isMissing`, `notMissing`                      |

- `between` is closed at both ends; either end may be left out, not both.
- Values keep their JSON type: `ECOGBL` takes `1`, `STRAT3R` takes `"1"`. The wrong type is an
  error (`VALUE_TYPE`), not a silent non-match.
- Values are compared exactly: `in` on an open category such as `USUBJID` is case-sensitive.
- **Response order.** `AVALC`, `DERIVED.BOR` and `DERIVED.CBOR` are ordinals in the order of the
  ADaM `AVAL` (1 CR to 5 NE). NE (not evaluable) comes last, so `between { "min": "SD" }` includes
  PD **and NE**. For disease control (CR, PR or SD) write `in ["CR", "PR", "SD"]` or
  `between { "max": "SD" }`.
- ADaM dates are whole days since 1970-01-01. A request always writes them as ISO dates, which
  must exist in the calendar (`2023-02-29` is rejected).
- **Flags.** ADaM writes "no" in two ways. Some flags are `Y` / `N` (`ITTFL`, `LIVMETFL`; null
  only where the question does not apply, e.g. screen failures), others `Y` / null (`DTHFL`,
  `TRTEMFL`, `ANL01FL`). The registry records which (`no: "N"` or `no: null`). `is "N"` means
  the "no" value in either case. For a `Y` / null flag, null _is_ the "no", so it has no missing
  value: `isMissing` on it is an error (`OP_KIND`), use `is "N"`. A literal `"N"` in such a flag
  (the data never has one, and a test checks it) is a "no" as well: `is "N"` matches it, and the
  aggregation's `N` bucket (§2.3) counts it.

### 1.4 Missing values

Conditions use two-valued logic. **A comparison on a missing value is false**, whatever the
operator (`in`, `notIn`, `between`, `lt`, `gt`, `is "Y"`). `not` is the set complement, so it
includes the subjects whose value is missing:

- `{ "field": "ADSL.RASSTAT", "op": "notIn", "value": ["MUTANT"] }`: subjects whose RAS status is
  known and not MUTANT. A subject without a result is not included.
- `{ "not": { "field": "ADSL.RASSTAT", "op": "in", "value": ["MUTANT"] } }`: everyone who is not
  known to be MUTANT, including subjects without a result.

Use `isMissing` / `notMissing` to ask about missing values directly.

### 1.5 Population base

`population` is required and is one of:

| Population | Subjects                                     |
| ---------- | -------------------------------------------- |
| `SCREENED` | every ADSL record (screen failures included) |
| `ITT`      | `ITTFL = Y`                                  |
| `SAF`      | `SAFFL = Y`                                  |
| `RSEVAL`   | `RSEVALFL = Y`                               |

The result is **population ∩ condition**. The complement of a `not` is therefore taken inside the
population: in ITT, `not(...)` never brings back a screen failure. The same condition with a
`not` in `SCREENED` and in `ITT` differs by exactly the screen failures who satisfy it. Screen
failures have most baseline variables empty, which is why there is no default.

The populations are those of the registry the group is checked against (its `populations` key).
The trial's registry has the four above. The OSKELAN-RW cohort has a registry of its own,
[`spec/rwd-fields.json`](../spec/rwd-fields.json), with one population, `ALL` (every patient of
the cohort); a cohort group is checked against it and never against the trial's.

### 1.6 Records: `exists`

`{ "exists": "ADAE", "where": ..., "atLeast": n }` holds for a subject with at least `n` ADAE
records that **each, on their own, satisfy the whole `where`**. Fields inside must belong to that
dataset (an ADSL field there is an error; put it next to the `exists` instead), and `exists`
cannot be nested. Inside, `not` is the complement among records: "a record that is not a
diarrhoea". An empty `and` inside matches every record (the subjects with any record), an empty
`or` none.

These two conditions are different:

- "had a grade ≥ 3 diarrhoea": one `exists` whose `where` is `and(diarrhoea, grade ≥ 3)`;
- "had some grade ≥ 3 event, and had a diarrhoea": `and` of two `exists`, which may be met by
  two different records (example 4).

A record whose subject is not in ADSL counts for nobody.

The engine also exposes the records themselves: `matchRecords(prepared, dataset, where)` returns
the row indexes (ascending) of the records of one record-level dataset that satisfy a `where` of
this grammar, through the same evaluator as `exists`. Records of subjects not in ADSL are left
out; no population is applied. The data table does not filter records: a record-level tab shows
every record of the subjects in the group.

### 1.7 Result and per-node counts

```json
{
  "ok": true,
  "population": "ITT",
  "base": 467,
  "count": 222,
  "subjects": ["ORVANTA-301-101-0001", "..."],
  "nodes": [
    { "path": "where", "subjects": 222 },
    { "path": "where.and[0]", "subjects": 286 },
    { "path": "where.and[1]", "subjects": 346 }
  ]
}
```

- `base`: subjects in the population; `count`: subjects in the group.
- `subjects`: their `USUBJID`s in ADSL row order, so every later step (aggregation, charts) sees
  them in a fixed order.
- `nodes`: one entry per node, in document order, with the node's path. `subjects` is the count
  of **that node evaluated on its own, intersected with the population** (not the count left
  after the nodes above it). The explore page shows it next to each condition.
- For `exists`, `records` is the number of matching records of the subjects it counts. A node
  inside `exists` counts the population subjects with at least one matching record, and those
  records.
- **Paths** follow the JSON: the group's keys are `v`, `population`, `where`; the children of
  `and` / `or` are `.and[i]` / `.or[i]`, the child of `not` is `.not`, the condition inside
  `exists` is `.where` (its other keys `.exists`, `.atLeast`), and a leaf's parts are `.field`,
  `.op`, `.value`, `.value[i]` in a list, `.value.min` / `.value.max` in a range. For example
  `where.and[2].not.where.or[0].value.min`.

An invalid group is not evaluated: the result is `{ "ok": false, "errors": [...] }`.

### 1.8 Validation and error codes

Readers edit groups by hand in the Inspector, and a saved group may come back from browser
storage in an old or broken form, so **no input makes validation or evaluation throw or loop**.
Each problem is reported with a stable code, the path of the node (`where.and[1].value.min`) and
an English message; the interface translates the code.

| Code                | When                                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `UNREADABLE`        | Reading the input threw (a getter or proxy in hand-made JavaScript input).                                                                                               |
| `VERSION`           | `v` is missing or not `1`. Nothing else is checked.                                                                                                                      |
| `POPULATION`        | `population` is not one of the four.                                                                                                                                     |
| `MISSING_KEY`       | A required key is absent (`population`, `where`, `op`, `value`, the `where` of an `exists`).                                                                             |
| `UNKNOWN_KEY`       | A key that the node does not have (also a `value` on `isMissing`).                                                                                                       |
| `NODE_SHAPE`        | Not an object, not exactly one of `and` / `or` / `not` / `exists` / `field`, or a child list that is not a list.                                                         |
| `UNKNOWN_FIELD`     | The field id is not in the registry.                                                                                                                                     |
| `UNKNOWN_OP`        | The operator does not exist.                                                                                                                                             |
| `OP_KIND`           | The operator does not apply to the field's kind (also `isMissing` on a `Y` / null flag).                                                                                 |
| `VALUE_TYPE`        | The value has the wrong JSON type: not a list, a string for a number, `NaN`, a number for a date, `null` in a list; also a `field` that is not a string (path `.field`). |
| `VALUE_NOT_ALLOWED` | A value that is not in the field's list (`is` takes `"Y"` or `"N"`).                                                                                                     |
| `EMPTY`             | An empty `in` / `notIn` list, or a `between` with neither end.                                                                                                           |
| `DATE_INVALID`      | Not a calendar date written `YYYY-MM-DD`.                                                                                                                                |
| `RANGE_REVERSED`    | `min` is greater than `max`.                                                                                                                                             |
| `EXISTS_DATASET`    | `exists` names a dataset that is unknown or has one record per subject.                                                                                                  |
| `EXISTS_NESTED`     | An `exists` inside another `exists`.                                                                                                                                     |
| `FIELD_DATASET`     | Inside `exists`, a field of another dataset (or an ADSL or derived field).                                                                                               |
| `RECORD_FIELD`      | A field with several records per subject outside `exists`.                                                                                                               |
| `AT_LEAST`          | `atLeast` is not a whole number from 1 to 10000.                                                                                                                         |
| `TOO_DEEP`          | Nodes nest more than 12 levels; `exists` counts as one, so its inner leaf is one level below it (a cyclic object stops here too).                                        |
| `TOO_LARGE`         | More than 500 nodes, or an `in` list longer than 1000.                                                                                                                   |

At most 50 errors are reported for one group.

### 1.9 Canonical form

`canonicalize(group)` returns one string per group, used to recognise a saved group that already
exists and as a cache key. Two groups get the same string when they differ only in: the order of
keys, the order and repetition of an `in` / `notIn` list (sorted in the registry's order), an
omitted `atLeast` versus `atLeast: 1`, and `-0` versus `0`. Nothing logical is rewritten: the
order of `and` / `or` children, nesting, a double `not`, a one-child `and`, `notIn` versus
`not(in)` (which differ on missing values) all stay as written, because node paths and per-node
counts refer to the group as written.

### 1.10 Examples

The counts below are from the published seed 1016 (591 screened, 467 ITT, 460 safety), the seed
chosen against the study's numeric targets (`study-design.md` §6, record in
`spec/seed-scan.json`); a test runs every example and compares the counts given here.

**1. Two baseline conditions.** RAS wild-type and a left-sided primary, in the ITT population.

```json
{
  "v": 1,
  "population": "ITT",
  "where": {
    "and": [
      { "field": "ADSL.RASSTAT", "op": "in", "value": ["WILD-TYPE"] },
      { "field": "ADSL.PRIMSIDE", "op": "in", "value": ["LEFT"] }
    ]
  }
}
```

Seed 1016: **222** of 467. The two leaves alone: 286 and 346.

**2. Missing values and `not`.** Everyone screened who is not known to be RAS mutant. Screen
failures without a biomarker result are included, because `not` is a complement.

```json
{
  "v": 1,
  "population": "SCREENED",
  "where": { "not": { "field": "ADSL.RASSTAT", "op": "in", "value": ["MUTANT"] } }
}
```

Seed 1016: **383** of 591. With `"op": "notIn"` instead (known and not mutant) it is 338: the 45
subjects without a RAS result make the difference. In `ITT` the same `not` gives 286 of 467.

**3. A derived field and a date range.** Responders (best overall response CR or PR) randomized in
2023, among the response-evaluable subjects.

```json
{
  "v": 1,
  "population": "RSEVAL",
  "where": {
    "and": [
      { "field": "DERIVED.BOR", "op": "in", "value": ["CR", "PR"] },
      {
        "field": "ADSL.RANDDT",
        "op": "between",
        "value": { "min": "2023-01-01", "max": "2023-12-31" }
      }
    ]
  }
}
```

Seed 1016: **198** of 467.

**4. One record or two.** A grade ≥ 3 diarrhoea, in the safety population: one `exists`, so the
same AE record must be a diarrhoea and of grade 3 or more.

```json
{
  "v": 1,
  "population": "SAF",
  "where": {
    "exists": "ADAE",
    "where": {
      "and": [
        { "field": "ADAE.AEDECOD", "op": "in", "value": ["Diarrhoea"] },
        { "field": "ADAE.ATOXGRN", "op": "between", "value": { "min": 3 } }
      ]
    }
  }
}
```

Seed 1016: **95** of 460 (96 records). Written as two `exists` under an `and` ("some grade ≥ 3 AE,
and some diarrhoea") it is 184: 211 subjects had a diarrhoea, 380 a grade ≥ 3 AE.

**5. `atLeast`.** At least two analysed scans with the target lesions 30% or more below baseline.

```json
{
  "v": 1,
  "population": "ITT",
  "where": {
    "exists": "ADTR",
    "atLeast": 2,
    "where": {
      "and": [
        { "field": "ADTR.PCHG", "op": "between", "value": { "max": -30 } },
        { "field": "ADTR.ANL01FL", "op": "is", "value": "Y" }
      ]
    }
  }
}
```

Seed 1016: **261** of 467 (1269 records); 272 subjects have at least one such scan.

**6. Nesting and `not exists`.** A worst treatment-emergent grade of 3 or more, but no serious AE,
in subjects aged 65 or more or with ECOG 1.

```json
{
  "v": 1,
  "population": "SAF",
  "where": {
    "and": [
      { "field": "DERIVED.AEWORST", "op": "between", "value": { "min": 3 } },
      { "not": { "exists": "ADAE", "where": { "field": "ADAE.AESER", "op": "is", "value": "Y" } } },
      {
        "or": [
          { "field": "ADSL.AGE", "op": "between", "value": { "min": 65 } },
          { "field": "ADSL.ECOGBL", "op": "in", "value": [1] }
        ]
      }
    ]
  }
}
```

Seed 1016: **118** of 460. Per node: 380 (worst grade ≥ 3), 247 (no serious AE), 292 (age ≥ 65 or
ECOG 1).

## 2. Aggregation

Charts, the column-header distributions of the data table, the overview and the dashboard ask
for counts with an **aggregate** request. Every request, whatever its type, is a versioned JSON
object `{ "v": 1, "type": ..., "group": ..., ... }`: `group` is a group of §1, embedded as it is.
The engine runs any request with `run(prepared, request)`. A request type is one entry of a
registry (validation, execution, canonical form), so later types (survival curves and the like)
add an entry and reuse the envelope, the group and the error format.

### 2.1 Shape

```json
{
  "v": 1,
  "type": "aggregate",
  "group": { "v": 1, "population": "ITT", "where": { "and": [] } },
  "source": "ADSL",
  "by": [{ "field": "ADSL.TRT01P" }, { "field": "DERIVED.BOR" }],
  "metric": { "count": "subjects" }
}
```

| Key      | Meaning                                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------ |
| `source` | `ADSL`, or a dataset with several records per subject (`ADAE`, `ADRS`, `ADTR`, `ADTTE`). Required.     |
| `where`  | Record-level sources only: a condition on the source's records, in the grammar inside `exists` (§1.6). |
| `by`     | A list of 0 to 2 dimensions (§2.3). Required; `[]` gives one cell, the whole group.                    |
| `metric` | `{ "count": "subjects" }`, `{ "count": "records" }` or `{ "summary": field }` (§2.4). Required.        |

**Units.** With `source: ADSL` a unit is a subject of the group. With a record-level source a
unit is a record of that dataset that satisfies `where` (every record when there is no `where`)
and belongs to a subject of the group; records of subjects not in ADSL are left out, as in
`exists`.

**Joined dimensions.** With a record-level source a dimension may be a field of that dataset or a
subject-level field (ADSL or `DERIVED.*`): the subject-level value of each record is looked up
through `USUBJID` (data-spec §5.0: grouping variables are joined from ADSL at run time). A field of
another record-level dataset is an error (`FIELD_DATASET`); with `source: ADSL` every
record-level field is (`RECORD_FIELD`). Whether a field is subject-level is read from the
registry, never from its name.

### 2.2 Results

```json
{
  "ok": true,
  "type": "aggregate",
  "group": { "population": "ITT", "base": 467, "count": 467 },
  "source": "ADSL",
  "metric": { "count": "subjects" },
  "dims": [
    {
      "field": "ADSL.TRT01P",
      "kind": "category",
      "level": "subject",
      "buckets": [{ "key": "Chemotherapy + Biologic", "subjects": 231, "value": 231, "total": 231 }]
    }
  ],
  "cells": [{ "key": ["Chemotherapy + Biologic", "PR"], "subjects": 113, "value": 113 }],
  "total": { "subjects": 467, "value": 467 }
}
```

(Abridged: the full result has every bucket and cell.)

- `group`: the population size (`base`) and the group size (`count`), as in §1.7.
- `dims`: one entry per dimension, with its buckets in order (§2.3). `level` is `subject` or
  `record`. Each bucket carries its **margin**: `subjects` (distinct subjects of its units) and
  `value` (the metric over its units), which is exactly the cell of the same request with only
  this dimension.
- `total` on a bucket of a **subject-level** dimension: the subjects of the group in this bucket,
  **whether or not they have a unit**. With `source: ADSL` it equals `subjects`; with a
  record-level source it is the denominator of a rate (an arm's size in the AE table). Buckets
  of record-level dimensions have no `total`. Over all buckets of a subject-level dimension
  (missing included) the `total`s sum to the group size.
- `cells`: every combination of the returned buckets, the first dimension outermost, zeros
  included. `key` has one entry per dimension; every cell has `subjects` whatever the metric.
- `total` of the result: the metric over all units, and their subjects.
- Every list is in a fixed order (registry order, bin order, calendar order), so the same request
  on the same data gives the same bytes.

The engine does not compute percentages; the views do, with these denominators:

| Percentage                                           | Numerator              | Denominator                         |
| ---------------------------------------------------- | ---------------------- | ----------------------------------- |
| Share of the group (ADSL source)                     | cell `value`           | `group.count`                       |
| Share within a row / column (ADSL source)            | cell `value`           | the row's / column's bucket `value` |
| Rate among the subjects of a category (AE incidence) | cell `subjects`        | that category's bucket `total`      |
| Share of the subjects with any unit                  | cell `subjects`        | result `total.subjects`             |
| Share of records                                     | cell `value` (records) | result `total.value`                |

With a record-level source a subject can be in several cells (two different AE terms), so the
`subjects` of a row do not sum to the row's bucket; `records` always do.

### 2.3 Dimensions and buckets

A dimension is `{ "field": id, ... }` with options that depend on the field's kind. Every bucket
has a `key`, which is what a cell's `key` holds and what §2.6 turns back into a condition.

| Kind                   | Extra keys                                             | Buckets, in order                                                                                                     | Key                                |
| ---------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `category` / `ordinal` | —                                                      | one per value, in the registry's order; an open category (`SITEID`) only the values that occur, by Unicode code point | the value                          |
| `flag`                 | —                                                      | `Y`, `N`                                                                                                              | `"Y"`, `"N"`                       |
| `number`, equal width  | `"bins": { "width": w, "origin"?: o }`                 | `[o + k·w, o + (k+1)·w)` for every `k` from the lowest bin used to the highest, empty bins included                   | the bin number `k` (integer)       |
| `number`, breaks       | `"bins": { "breaks": [b0, b1, ..., bn] }`              | below `(-∞, b0)`, `[b0, b1)`, ..., `[bn-1, bn]` (the last one closed), above `(bn, ∞)`                                | `"below"`, `0` .. `n-1`, `"above"` |
| `date`                 | `"interval": "week" \| "month" \| "quarter" \| "year"` | every period from the first used to the last, empty ones included                                                     | the first day, ISO                 |
| (every kind)           | `"empty"?: false`, `"missing"?: false`                 | the **missing** bucket comes last                                                                                     | `null`                             |

- **Intervals are closed on the left and open on the right**, `[a, b)`: a value on an edge belongs
  to the bin above it. With breaks the last interval is closed, so the largest break has a bin.
  Number buckets carry `min`, `max` (null for an open end), `minIncluded`, `maxIncluded`; date
  buckets carry `from` and `to` (first and last day, ISO). No bucket carries a text label.
- **Equal width.** `width` is a finite number above 0, `origin` (default 0) a finite number. The
  lower edge of bin `k` is `origin + k · width`, rounded to the nearest multiple of the largest
  power of ten not above `width / 10^9` (no rounding for a width of `10^9` or more). The rounding
  removes floating-point noise, so decimal widths give decimal edges: with `width: 0.1`,
  `3 * 0.1` is `0.30000000000000004` but the edge is `0.3`, and 0.3 falls in `[0.3, 0.4)`. The
  bounds in the result, the bucket of each value and the condition of §2.6 all use this one edge.
  More than 1000 buckets is an error (`TOO_MANY_BUCKETS`), never a silent cut; a width so small
  next to the values that two edges coincide is `BINS`. `origin` is rounded to the same multiple
  (with `width: 1e6`, an `origin` of `0.0001` gives edges from 0). The decimal edges are
  guaranteed while `|origin + k · width|` stays below about 9 × 10⁶ widths (beyond that the
  rounded product passes 2⁵³ and an edge may keep its floating-point noise, so a value written
  `1e7 + 0.3` with `width: 0.1` can fall in the bin above); the bounds, the bucket of each value
  and the condition still agree there, because they use the same edge.
- **Breaks** are 2 to 998 finite numbers, strictly increasing. `n` breaks make `n + 2` buckets on
  the axis (below, the `n − 1` intervals, above, missing), so 998 is the most that always fits the
  limit of 1000. The overflow buckets are returned only when a value falls in them.
- **Dates** use UTC calendar days with the pipeline's integer calendar. Weeks start on Monday
  (ISO 8601), quarters on 1 January, April, July and October.
- **Missing values.** Every dimension has its own missing bucket, last, returned even when it is
  0 (so a reader can see that nothing is missing). `"missing": false` hides it; its units still
  count in the other dimension's margins and in the totals (to leave them out, use a condition).
  A `Y` / null flag has no missing bucket: null is its `N` (§1.3).
- **Zero buckets.** Values in the registry's list that nobody has are returned as 0, and so are
  the empty bins inside a range, so chart axes do not move between groups. `"empty": false`
  leaves out every bucket with no unit (and, for a subject-level dimension, no subject in
  `total`); it does not hide the missing bucket, which only `"missing": false` hides. Overflow
  buckets and values outside the list are only ever returned when used.
- **Range.** The bins and periods of a subject-level dimension span the values of all the
  subjects of the group, so every subject has a bucket and a `total`; those of a record-level
  dimension span the units.
- **Values outside the list.** A value of a closed category that the registry does not list gets
  its own bucket after the listed ones (by code point). The registry tests make sure the data has
  none; such a bucket has no condition (§2.6).

### 2.4 Metrics

- `{ "count": "subjects" }`: distinct subjects of the units. `{ "count": "records" }`: the units
  themselves, only for a record-level source (with `ADSL` it is an error, `METRIC`).
- `{ "summary": field }` on a `number` field **of the source** (an ADSL or derived field for
  `ADSL`, a field of that dataset otherwise): over the units' values, `n` (values present),
  `missing` (units without a value), `mean`, `sd` (sample standard deviation, divisor `n − 1`),
  `median`, `q1`, `q3`, `min`, `max`.
  - **Quantiles** use the empirical distribution function with averaging, SAS `QNTLDEF=5` and R
    `quantile(type = 2)`: with the `n` values sorted and `p` = 1/4, 1/2, 3/4, if `n·p` is a whole
    number `j` the quantile is the mean of the `j`-th and `(j+1)`-th values, otherwise the
    `ceil(n·p)`-th value. For 1, 2, 3, 4 that is q1 1.5, median 2.5, q3 3.5; for 1 to 5 it is 2,
    3, 4.
  - `n = 0`: every statistic is null. `n = 1`: `sd` is null. Never `NaN`.
  - Sums run in unit order (ADSL rows, then records in dataset order), so a request gives the
    same bits every time.

### 2.5 Validation, limits and error codes

The rules of §1.8 hold: no input makes validation or a run throw or loop, every problem has a
code, a path and an English message, at most 50 are reported. The group's errors keep their
codes under the path `group.` (`group.where.and[0].value`); a record `where`'s are under
`where.`. Paths in the rest follow the JSON: `by[1].bins.width`, `metric.summary`,
`steps[2]`. `v` is checked first: if it is not `1`, nothing else is. Limits: 2 dimensions,
1000 buckets per dimension (counted over the whole axis: the missing and overflow buckets
included, also when they are hidden or empty), 10000 cells (of the returned buckets), 998
breaks.

Codes added by requests (the others are those of §1.8: `NODE_SHAPE` for a request or a dimension
that is not an object, `MISSING_KEY` for `type`, `group`, `source`, `by`, `metric`, `field`, the
`bins` of a number and the `interval` of a date, `UNKNOWN_KEY` also for `bins` on a field that is
not a number, `VALUE_TYPE` / `UNKNOWN_FIELD` for a field id, `RECORD_FIELD` / `FIELD_DATASET` as in
§2.1, `UNREADABLE`):

| Code               | When                                                                                                                                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `REQUEST_TYPE`     | `type` is not a registered request type (`aggregate`, `flow`, `km`, `tte`, `forest`, `response`, `table1`); or a cell condition asked of another type than `aggregate`.                              |
| `SOURCE`           | `source` is not `ADSL` or a record-level dataset (`DERIVED` is not a dataset).                                                                                                                       |
| `WHERE_SOURCE`     | `where` with `source: ADSL`: conditions on subjects belong in the group.                                                                                                                             |
| `DIM_COUNT`        | `by` is not a list or has more than 2 dimensions; `steps` is not a list of 2 to 5.                                                                                                                   |
| `DIM_KIND`         | A flow step that is a number or a date.                                                                                                                                                              |
| `BINS`             | `bins` is not `{ width, origin? }` or `{ breaks }`; a width not above 0, a non-finite origin, breaks not strictly increasing or fewer than 2. At run time: a width too small to separate the values. |
| `INTERVAL`         | `interval` is not `week`, `month`, `quarter` or `year`.                                                                                                                                              |
| `METRIC`           | `metric` is not exactly one of `count` / `summary`; an unknown unit; `records` with `ADSL`; a summary of a field that is not a number.                                                               |
| `OPTION`           | `empty` / `missing` not `true` or `false`; a flow's `missing` not `bucket` or `drop`.                                                                                                                |
| `TOO_MANY_BUCKETS` | At run time: a dimension with more than 1000 buckets, or more than 10000 cells.                                                                                                                      |
| `BUCKET_KEY`       | A cell key that no bucket of the request can have (§2.6).                                                                                                                                            |

`TOO_MANY_BUCKETS` and the run-time `BINS` depend on the data, so `validateRequest` accepts the
request and `run` reports them.

### 2.6 From a cell back to a condition

`bucketCondition(request, key)` turns the `key` of one cell into a condition of §1, for
drill-down and for brushing a column header: a category becomes `in [value]`, a flag `is`, a
number bin `[a, b)` the pair `between { min: a }` and `lt b`, the last closed interval a
`between`, below `lt b0`, above `gt bn`, a period `between` its first and last day, the missing
bucket `isMissing`. The leaves of the dimensions are joined by `and`. With a record-level source
the record-level leaves go into **one** `exists` on the source together with the request's
`where`, and the subject-level leaves stand beside it.

The result has the condition alone and `group`: the request's group with
`{ "and": [group.where, condition] }` as its `where`. **Evaluating that group gives exactly the
cell's `subjects`**; a test checks it for every cell of several hundred seeded random requests on
the full data. A key that is not a key of the request's buckets (wrong length, a value not in the
list, `1.5` for a bin, a day that does not start a period, `null` for a `Y` / null flag) is
`BUCKET_KEY`. A bucket hidden by `"missing": false` or `"empty": false` is still a bucket of the
request: its key is accepted and gives its condition. The combined group must still fit the limits of §1.8: a group already 12 levels
deep cannot take the condition, and the result is `TOO_DEEP`, not a wrong group.

The data table's column filter joins several buckets of one dimension the same way: several values
`in [..]`, adjacent number bins `between { min: first edge }` and `lt last edge`, adjacent periods
one `between`, values with the missing bucket an `or` with `isMissing`; one bucket alone is exactly
`bucketCondition`'s condition.

### 2.7 Canonical form

`canonicalizeRequest(request)` returns one string per request, used as the cache key and to
recognise a chart already on a dashboard. Two requests get the same string when they differ only
in the equivalences of §1.9 inside the group and the record `where`, the order of keys, an option
left out versus its default written out (`empty: true`, `missing: true`, `origin: 0`, a flow's
`missing: "bucket"`), and `-0` versus `0`. Everything that can change the result stays: the order
of the dimensions, an `origin` that shifts the bins, a hidden bucket, the unit. A missing `where`
and `{ "and": [] }` give the same result but keep different strings: as in §1.9, nothing logical
is simplified, on purpose (the cost is a cache miss).

### 2.8 Examples

The numbers are from the published seed 1016 (§1.10); a test runs every example and compares
them.

**1. One dimension.** Stage at diagnosis in the ITT population:
`"by": [{ "field": "ADSL.STAGEDX" }]`, `"metric": { "count": "subjects" }`, `source: ADSL`.

Seed 1016: I 15, II 45, III 114, IV 293, missing 0 (467 in all).

**2. Two dimensions, and a cell back to a condition.** Arm by best overall response, the default
of the charts page:

```json
{
  "v": 1,
  "type": "aggregate",
  "group": { "v": 1, "population": "ITT", "where": { "and": [] } },
  "source": "ADSL",
  "by": [{ "field": "ADSL.TRT01P", "missing": false }, { "field": "DERIVED.BOR" }],
  "metric": { "count": "subjects" }
}
```

Seed 1016: KVR-3318 + Chemotherapy + Biologic CR 11, PR 140, SD 58, PD 19, NE 8; Chemotherapy +
Biologic CR 5, PR 113, SD 81, PD 24, NE 8; 236 and 231 subjects. The cell (KVR-3318 arm, PR) becomes
`{ "and": [{ "field": "ADSL.TRT01P", "op": "in", "value": ["KVR-3318 + Chemotherapy + Biologic"] }, { "field": "DERIVED.BOR", "op": "in", "value": ["PR"] }] }`,
and the group with it has 140 subjects.

**3. Age histogram.** `"by": [{ "field": "ADSL.AGE", "bins": { "width": 10 } }]` in ITT.

Seed 1016: bins 3 to 8, that is [30, 40) 10, [40, 50) 44, [50, 60) 141, [60, 70) 181, [70, 80) 81,
[80, 90) 10; missing 0.

**4. Randomization by month.** `"by": [{ "field": "ADSL.RANDDT", "interval": "month" }]` in ITT.

Seed 1016: 19 months from `2022-09-01` (5 subjects) to `2024-03-01` (5; `to` is `2024-03-31`),
then the missing bucket (0).

**5. The AE table.** Subjects with a treatment-emergent AE, by term and actual arm, in the safety
population. The source is ADAE; the arm is an ADSL field joined through `USUBJID`.

```json
{
  "v": 1,
  "type": "aggregate",
  "group": { "v": 1, "population": "SAF", "where": { "and": [] } },
  "source": "ADAE",
  "where": { "field": "ADAE.TRTEMFL", "op": "is", "value": "Y" },
  "by": [
    { "field": "ADAE.AEDECOD", "empty": false, "missing": false },
    { "field": "ADSL.TRT01A", "missing": false }
  ],
  "metric": { "count": "subjects" }
}
```

Seed 1016: 38 terms. Diarrhoea: 129 subjects in the KVR-3318 arm and 82 in the control arm (211 in
all, the bucket's `subjects`). The arm buckets have `total` 232 and 228, the arms' sizes in the
safety population, so the incidence of diarrhoea is 129 / 232 and 82 / 228. The cell
(Diarrhoea, control) becomes the control arm beside
`{ "exists": "ADAE", "where": { "and": [TRTEMFL is Y, AEDECOD in Diarrhoea] } }`: 82 subjects.

**6. Records and denominators.** Grade ≥ 3 treatment-emergent AEs by arm, counted as records:
`"where": { "and": [TRTEMFL is Y, ATOXGRN between { min: 3 }] }`,
`"by": [{ "field": "ADSL.TRT01A", "missing": false }]`, `"metric": { "count": "records" }`.

Seed 1016: KVR-3318 arm 352 records of 204 subjects, `total` 232; control 280 records of 176
subjects, `total` 228. Overall 632 records of 380 subjects. Here the two denominators differ:
204 / 232 is the share of the arm with a grade ≥ 3 event, 204 / 380 the arm's share of the
subjects with one.

**7. A numeric summary.** Age by planned arm in ITT:
`"by": [{ "field": "ADSL.TRT01P", "missing": false }]`, `"metric": { "summary": "ADSL.AGE" }`.

Seed 1016: KVR-3318 arm n 236, mean 60.83, SD 9.46, median 61 (q1 54, q3 68), range 34–84;
control n 231, median 62 (55, 69), range 36–86.

## 3. Flow

A **flow** request describes how the subjects of a group move through 2 to 5 subject-level
categories, for a Sankey diagram (subsequent therapy: arm → line 2 → line 3).

### 3.1 Shape

```json
{
  "v": 1,
  "type": "flow",
  "group": { "v": 1, "population": "ITT", "where": { "and": [] } },
  "steps": ["ADSL.TRT01P", "ADSL.SUBL2C", "ADSL.SUBL3C"],
  "missing": "bucket"
}
```

`steps` are 2 to 5 field ids of ADSL or derived fields of kind `category`, `ordinal` or `flag`
(the same field twice is allowed). A record-level field is `RECORD_FIELD`, a number or a date
`DIM_KIND`.

### 3.2 Result

```json
{
  "ok": true,
  "type": "flow",
  "group": { "population": "ITT", "base": 467, "count": 467 },
  "missing": "bucket",
  "steps": [{ "field": "ADSL.TRT01P", "subjects": 467 }],
  "nodes": [{ "step": 0, "key": "Chemotherapy + Biologic", "subjects": 231 }],
  "links": [{ "step": 0, "from": "Chemotherapy + Biologic", "to": "NONE", "subjects": 56 }]
}
```

(Abridged.) `nodes`: for every step, in step order, every value of the registry's list (0
included), then values outside the list that occur, then the missing node (not with
`"missing": "drop"`, §3.3); keys as in §2.3.
`links`: the subjects going from a node of step `i` to a node of step `i + 1`, only pairs that
occur, ordered by step, then the from node, then the to node. `steps[i].subjects` is the sum of
the nodes of step `i`.

### 3.3 Missing values

`missing` says what happens to a subject whose value is missing at some step:

- **`bucket`** (the default): missing is a node (key `null`), like any value. Nobody leaves the
  flow, so nothing disappears between two steps without being shown: the same reason the
  aggregate's missing bucket is returned by default. For subsequent therapy it is also the useful
  reading: "no line 2 recorded" is a state the reader should see.
- **`drop`**: the subject leaves the flow at the first step where the value is missing and is not
  counted at that step or any later one, even where it has a value again.

A `Y` / null flag has no missing value (null is `N`), so it never drops or shows a missing node.

Conservation (tested both ways):

| Option   | Holds                                                                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `bucket` | every step sums to the group size; for every node, the links out of it and the links into it each sum to the node                           |
| `drop`   | the step sums never increase; the links between steps `i` and `i + 1` sum to step `i + 1`; into a node = the node; out of a node ≤ the node |

### 3.4 Example

**8. Subsequent therapy.** The request of §3.1, seed 1016. The second step (line 2): doublet chemotherapy ±
anti-VEGF 138, anti-EGFR-containing 5, oral later-line agent 14, clinical trial 25, NONE 103,
missing 182; every step sums to 467. With `"missing": "drop"` the steps sum to 467, 285 and 282:
the 182 without a line-2 value leave at the second step, and 3 more without a line-3 value at the
third.

## 4. Analysis

Five request types run the statistics of the analysis page on a group: Kaplan-Meier curves
(`km`), a two-arm comparison of a time-to-event endpoint (`tte`), the subgroup forest plot
(`forest`), response rates (`response`) and the baseline table (`table1`, §4.7). They use the envelope, the group and the error format
of §2; the methods and their conventions are in [`statistical-methods.md`](statistical-methods.md).
The seed-selection script and the analysis page call the same requests, so a number on the page
is the number the seed was chosen on.

**Population.** The engine never picks one: it analyses the subjects of `group.population` ∩
condition. The standard use is `ITT` for PFS, OS and DoR, `RSEVAL` for response, `SAF` for
safety (§2).

**Time.** Every time in a result is in **days**, as the ADaM `AVAL` (`ADT − STARTDT + 1`). The
engine exports `DAYS_PER_MONTH = 30.4375` (365.25 / 12) for display; medians in months below
are days / 30.4375.

**The subjects of an analysis.** For a time-to-event request, a subject of the group counts when
it has an ADTTE record of the parameter with a finite `AVAL` ≥ 0 and `CNSR` 0 or 1. The others are
counted, never silently dropped, in `excluded`: `noRecord` (no record: for DoR, every
non-responder) and `invalid`. If a subject had two records of one parameter, the first in dataset
order would count (the data has one).

**Levels.** `by` and the subgroup fields are subject-level fields (ADSL or `DERIVED.*`) of kind
category, ordinal or flag; a number or a date is `DIM_KIND`, a record-level field `RECORD_FIELD`.
Levels come in the order of §2.3: the registry's values, values outside the list, then missing.
Every listed level is returned (an empty one with `n` 0), values outside the list and the missing
level only when they have subjects; the missing level has `key: null` and `missing: true`, so it is
never mixed with another level. A `Y` / null flag has no missing level (null is `N`).

**Reference and direction.** `tte` and `forest` need an explicit `reference`, a level of `by`
(there is no default: a hazard ratio in the wrong direction is the most common error of such
systems). **HR = other level ÷ reference**: the Cox covariate is 1 for the other level and 0 for
the reference. The `response` difference is likewise other − reference.

### 4.1 `km`

```json
{
  "v": 1,
  "type": "km",
  "group": { "v": 1, "population": "ITT", "where": { "and": [] } },
  "param": "PFS",
  "by": "ADSL.TRT01P",
  "riskTimes": [0, 182.625, 365.25, 547.875, 730.5]
}
```

| Key         | Meaning                                                                                                                                             |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `param`     | `PFS`, `OS` or `DOR`. Required.                                                                                                                     |
| `by`        | Optional: one curve per level. Without it, one curve with `key: null`, `missing: false`.                                                            |
| `reverse`   | Optional, default `false`. `true` swaps events and censorings: the reverse Kaplan-Meier, whose median is the **median follow-up** (with `OS`).      |
| `riskTimes` | Optional: 1 to 100 times (days), ≥ 0, strictly increasing, for the risk table. Default: every 3 months (`k · 3 · 30.4375`) from 0 to the last time. |

Result: `excluded`, `riskTimes`, and per curve `key`, `missing`, `n`, `events` (with
`reverse: true` these are the censorings), `median` `{ t, lower, upper }` (the Brookmeyer-Crowley
interval; `null` where not reached), `rows` (one per distinct time: `t`, `nRisk`, `nEvent`,
`nCensor`, `surv`, `se`, `lower`, `upper`; the interval is `null` where `surv` is 1 or 0) and
`atRisk` (`{ t, n }`, subjects with time ≥ t). More than 50 curves is `TOO_MANY_BUCKETS`.

### 4.2 `tte`

`{ "param", "by", "reference", "stratified" }`, all required. `stratified: true` stratifies the
log-rank test and the Cox model by the combination of `STRAT1R`, `STRAT2R` and `STRAT3R` (the
factors as randomized, study-design §3); a missing factor is a value of its own.

Result: `status`, `excluded` (with `missingBy`, the subjects whose `by` is missing; they are left
out), `arms` (the non-missing levels present, in registry order: `key`, `n`, `events`, `median`),
`strata` (the number used), `hr` `{ estimate, lower, upper }`, `cox` (the whole fit: `status`,
`beta`, `se`, `z`, `p`, the score test, log-likelihoods, iterations) and `logRank` (`status`,
`statistic`, `df`, `p`).

`status` is `ok`, `levels` (`by` does not have exactly two non-missing levels among the analysed
subjects) or `reference` (the reference is not one of them); only with `ok` are `hr`, `cox` and
`logRank` given. When the ratio cannot be estimated, `cox.status` says so and `hr` holds nulls:

| `cox.status`          | When                                                                                  | Fields with values                                                       |
| --------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `ok`                  | a finite maximum, found and checked to be a stationary point                          | all                                                                      |
| `empty`               | no subject                                                                            | `n`, `events`                                                            |
| `no-events`           | no event                                                                              | `n`, `events`                                                            |
| `constant-covariate`  | only one arm in every risk set at an event (e.g. one arm present)                     | `n`, `events`                                                            |
| `monotone-likelihood` | the ratio tends to 0 or infinity (e.g. an arm without events)                         | `n`, `events`, `logLik0`, `score`                                        |
| `not-converged`       | no stationary point within the iteration cap                                          | `n`, `events`, `logLik0`, `score`, `iterations`                          |
| `out-of-range`        | the fit exists but `beta`, `se` or `exp(beta ± z·se)` is not a positive finite double | as `ok` except `hr`, `lower`, `upper` (and `beta`, `se` when not finite) |

With the 0 / 1 arm covariate of `tte` and `forest` the last two do not occur in practice; they
belong to the numeric covariates of the statistics core (`docs/statistical-methods.md` §3).

### 4.3 `forest`

`{ "param", "by", "reference", "subgroups": [field, ...] }`, 1 to 20 distinct subgroup fields. For each
level of each field, an **unstratified** Cox model (Efron ties, study-design §3) on the group's
subjects at that level; `overall` is the same model on all of them.

Each row: `field` (null for `overall`), `key`, `missing`, `n`, `arms` (per level of `by`, in
registry order: `key`, `n`, `events`), `status` and `hr`, `lower`, `upper`. A level where the ratio
cannot be estimated is a row like the others, with its status (`empty`, `constant-covariate` when
only one arm is present, `monotone-likelihood` when an arm has no event, ...) and null estimates.
More than 500 rows is `TOO_MANY_BUCKETS`.

### 4.4 `response`

`{ "param": "BOR" | "CBOR", "by"?, "reference"? }`: best overall response, unconfirmed or
confirmed (`DERIVED.BOR` / `DERIVED.CBOR`). Each row: `key`, `missing`, `n` (the group's subjects
at that level: the denominator, including those without a response), `counts` (`CR`, `PR`, `SD`,
`PD`, `NE`, `missing`) and `orr` (`x` = CR + PR, `n`, `estimate`, and the Clopper-Pearson 95%
interval `lower`, `upper`). With a `reference`, `difference` is `{ status, other, estimate,
lower, upper }`: the rate of the other level minus the reference's, with the Wald interval, given
when `by` has exactly two non-missing levels (`status` as in §4.2); without one it is `null`. When
each of the two rates is 0 or 1 the Wald standard error is 0 and the interval has no width: the
status is then `out-of-range` (as a Cox fit whose `se` is not a positive finite double, §4.2) and
`estimate`, `lower`, `upper` are null. A listed level of `by` without subjects in the group is a
row with `n` 0 and is not compared: with one of the two arms empty, `status` is `levels`. A
`reference` without `by` is `REFERENCE`.

### 4.5 Validation and canonical form

Codes added (the others as in §2.5): `PARAM` (an unknown `param`), `REFERENCE` (a `reference`
that is not a level of `by`: the wrong type, a value outside the list, `null`); `MISSING_KEY` for
`param`, `by`, `reference`, `stratified`, `subgroups`; `OPTION` for `reverse` / `stratified` that
are not booleans and a bad `riskTimes`; `DIM_COUNT` for `subgroups` that is not a list of 1 to 20
or names a field twice (the path of the repetition). For `table1`: `MISSING_KEY` for `by` and
`rows`; `DIM_COUNT` for `rows` that is not a list of 1 to 50 or names a field twice (the path of
the repetition); `RECORD_FIELD` for a record-level `by` or row; `DIM_KIND` for a `by` that is a
number or a date and for a row that is a date. The canonical form (§2.7) writes `reverse: false`
and a missing `by` / `reference` / `riskTimes` as their defaults; an explicit `riskTimes` stays
distinct from the default list. A `table1` is written `{ by, rows }` with `rows` in the order
given (the order of the table).

### 4.6 Examples

The numbers are from the published seed 1016 (§1.10); a test runs every example.

**9. PFS, stratified.** `{ "type": "tte", "param": "PFS", "by": "ADSL.TRT01P", "reference":
"Chemotherapy + Biologic", "stratified": true }` in ITT. KVR-3318 arm 131 events of 236, median
341 days (11.2 months; 95% CI 333–424 days); control 158 of 231, median 283 days (9.3 months;
230–335). 8 strata. HR 0.726 (95% CI 0.572–0.921); stratified log-rank χ² 7.053, p = 0.0079.
Unstratified: HR 0.719 (0.570–0.907), log-rank p = 0.0050. (The stratified HR and p are the
seed-selection targets T4 and T5.)

**10. OS and median follow-up.** The same request with `"param": "OS"`: 46 and 59 deaths, median
not reached in either arm, HR 0.719 (0.487–1.061), p = 0.095.
`{ "type": "km", "param": "OS", "reverse": true }`: median follow-up 457 days (15.0 months;
434–483).

**11. Forest plot.** `{ "type": "forest", "param": "PFS", "by": "ADSL.TRT01P", "reference":
"Chemotherapy + Biologic", "subgroups": ["ADSL.AGEGR1", "ADSL.SEX", ...] }` with the 12 variables
of study-design §3: 28 rows. Women 0.739 (0.514–1.062), men 0.708 (0.522–0.960); ECOG 2, 3 and 4
are listed levels without subjects (status `empty`).

**12. Response.** `{ "type": "response", "param": "BOR", "by": "ADSL.TRT01P", "reference":
"Chemotherapy + Biologic" }` in RSEVAL: KVR-3318 arm 151 of 236, 64.0% (57.5–70.1%); control 118
of 231, 51.1% (44.4–57.7%); difference 12.9 points (4.0 to 21.8).

### 4.7 `table1`

```json
{
  "v": 1,
  "type": "table1",
  "group": { "v": 1, "population": "ITT", "where": { "and": [] } },
  "by": "ADSL.TRT01P",
  "rows": ["ADSL.AGE", "ADSL.SEX", "ADSL.ECOGBL"]
}
```

The baseline table of the group: one column per level of `by` (a subject-level category, ordinal
or flag; levels as in the introduction of §4, so the missing level is a column when it has
subjects) and the whole group; one block per field of `rows` (1 to 50 subject-level categories,
ordinals, flags or numbers, in the order given).

Result: `columns` (`key`, `missing`, `n`), `total` (the group's size, every column included) and
per row:

- **category, ordinal, flag**: `n` per column (the subjects with a value: the denominator of each
  share, which the view writes), `nTotal`, `levels` (listed values always, values outside the list
  when they occur, in registry order: `key`, `counts` per column and `total`) and `missing`
  (`counts`, `total`; a `Y` / null flag has none);
- **number**: `summaries` per column and `total`, each the summary of §2.4 (`n`, `missing`, `mean`,
  `sd`, `median`, `q1`, `q3`, `min`, `max`; the same quantile rule).

Every row has a `test` `{ name, status, statistic, df, p, minExpected }` across the **compared
levels**: the non-missing levels of `by` that have subjects. Missing values of the row take no
part in it.

- category, ordinal, flag: Pearson χ² of the values × the compared levels, after rows and columns
  with a zero total are left out; when what remains is 2 × 2 and its smallest expected count is
  below 5, Fisher's exact test instead (`name: "fisher"`, `statistic: null`). `minExpected` is the
  smallest expected count either way; fewer than 2 rows or columns left is `degenerate`.
- number: the Wilcoxon rank-sum test, `statistic` = `W`, the rank sum of the first compared
  level; other than 2 compared levels is `levels`, a level without values `empty`, all values
  equal `all-tied`.

Methods in `statistical-methods.md` §5. Only with `status: "ok"` are `statistic` (χ², `W`) and `p`
given. A `by` or row whose levels exceed 1000 is `TOO_MANY_BUCKETS` at run time.
