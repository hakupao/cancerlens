# CancerLens — Request Protocol

Every view of the site asks the engine (`src/engine/`) for data with a plain JSON request. The
Inspector shows that request, lets the reader edit it, and runs it again. This document is the
contract between the views and the engine. All the data is synthetic.

## 1. Groups and conditions

A **group** is a set of subjects defined by conditions, for example "RAS wild-type, left-sided
primary". The explore page builds groups, saves them in the browser, and every other view can be
restricted to one. (A **cohort** is something else: a patient group of the study design, such as
the two arms.)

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
- ADaM dates are whole days since 1970-01-01. A request always writes them as ISO dates, which
  must exist in the calendar (`2023-02-29` is rejected).
- **Flags.** ADaM writes "no" in two ways. Some flags are `Y` / `N` (`ITTFL`, `LIVMETFL`; null
  only where the question does not apply, e.g. screen failures), others `Y` / null (`DTHFL`,
  `TRTEMFL`, `ANL01FL`). The registry records which (`no: "N"` or `no: null`). `is "N"` means
  the "no" value in either case. For a `Y` / null flag, null _is_ the "no", so it has no missing
  value: `isMissing` on it is an error (`OP_KIND`), use `is "N"`.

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

### 1.6 Records: `exists`

`{ "exists": "ADAE", "where": ..., "atLeast": n }` holds for a subject with at least `n` ADAE
records that **each, on their own, satisfy the whole `where`**. Fields inside must belong to that
dataset (an ADSL field there is an error; put it next to the `exists` instead), and `exists`
cannot be nested. Inside, `not` is the complement among records: "a record that is not a
diarrhoea".

These two conditions are different:

- "had a grade ≥ 3 diarrhoea": one `exists` whose `where` is `and(diarrhoea, grade ≥ 3)`;
- "had some grade ≥ 3 event, and had a diarrhoea": `and` of two `exists`, which may be met by
  two different records (example 4).

A record whose subject is not in ADSL counts for nobody.

### 1.7 Result and per-node counts

```json
{
  "ok": true,
  "population": "ITT",
  "base": 466,
  "count": 208,
  "subjects": ["ORVANTA-301-101-0001", "..."],
  "nodes": [
    { "path": "where", "subjects": 208 },
    { "path": "where.and[0]", "subjects": 276 },
    { "path": "where.and[1]", "subjects": 337 }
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

An invalid group is not evaluated: the result is `{ "ok": false, "errors": [...] }`.

### 1.8 Validation and error codes

Readers edit groups by hand in the Inspector, and a saved group may come back from browser
storage in an old or broken form, so **no input makes validation or evaluation throw or loop**.
Each problem is reported with a stable code, the path of the node (`where.and[1].value.min`) and
an English message; the interface translates the code.

| Code                | When                                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `UNREADABLE`        | Reading the input threw (a getter or proxy in hand-made JavaScript input).                                          |
| `VERSION`           | `v` is missing or not `1`. Nothing else is checked.                                                                 |
| `POPULATION`        | `population` is not one of the four.                                                                                |
| `MISSING_KEY`       | A required key is absent (`population`, `where`, `op`, `value`, the `where` of an `exists`).                        |
| `UNKNOWN_KEY`       | A key that the node does not have (also a `value` on `isMissing`).                                                  |
| `NODE_SHAPE`        | Not an object, not exactly one of `and` / `or` / `not` / `exists` / `field`, or a child list that is not a list.    |
| `UNKNOWN_FIELD`     | The field id is not in the registry.                                                                                |
| `UNKNOWN_OP`        | The operator does not exist.                                                                                        |
| `OP_KIND`           | The operator does not apply to the field's kind (also `isMissing` on a `Y` / null flag).                            |
| `VALUE_TYPE`        | The value has the wrong JSON type: not a list, a string for a number, `NaN`, a number for a date, `null` in a list. |
| `VALUE_NOT_ALLOWED` | A value that is not in the field's list (`is` takes `"Y"` or `"N"`).                                                |
| `EMPTY`             | An empty `in` / `notIn` list, or a `between` with neither end.                                                      |
| `DATE_INVALID`      | Not a calendar date written `YYYY-MM-DD`.                                                                           |
| `RANGE_REVERSED`    | `min` is greater than `max`.                                                                                        |
| `EXISTS_DATASET`    | `exists` names a dataset that is unknown or has one record per subject.                                             |
| `EXISTS_NESTED`     | An `exists` inside another `exists`.                                                                                |
| `FIELD_DATASET`     | Inside `exists`, a field of another dataset (or an ADSL or derived field).                                          |
| `RECORD_FIELD`      | A field with several records per subject outside `exists`.                                                          |
| `AT_LEAST`          | `atLeast` is not a whole number from 1 to 10000.                                                                    |
| `TOO_DEEP`          | Nodes nest more than 12 levels (a cyclic object stops here too).                                                    |
| `TOO_LARGE`         | More than 500 nodes, or an `in` list longer than 1000.                                                              |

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

The counts below are from the temporary seed 1 (579 screened, 466 ITT, 459 safety). The seed is
chosen later against the study's numeric targets, so the numbers will change; a test runs every
example and compares the counts given here.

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

Seed 1: **208** of 466. The two leaves alone: 276 and 337.

**2. Missing values and `not`.** Everyone screened who is not known to be RAS mutant. Screen
failures without a biomarker result are included, because `not` is a complement.

```json
{
  "v": 1,
  "population": "SCREENED",
  "where": { "not": { "field": "ADSL.RASSTAT", "op": "in", "value": ["MUTANT"] } }
}
```

Seed 1: **360** of 579. With `"op": "notIn"` instead (known and not mutant) it is 313: the 47
subjects without a RAS result make the difference. In `ITT` the same `not` gives 276 of 466.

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

Seed 1: **210** of 466.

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

Seed 1: **87** of 459 (87 records). Written as two `exists` under an `and` ("some grade ≥ 3 AE,
and some diarrhoea") it is 173: 207 subjects had a diarrhoea, 348 a grade ≥ 3 AE.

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

Seed 1: **270** of 466 (1333 records); 284 subjects have at least one such scan.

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

Seed 1: **122** of 459. Per node: 348 (worst grade ≥ 3), 297 (no serious AE), 308 (age ≥ 65 or
ECOG 1).
