# src/ui

Shared components. May import engine, pipeline and i18n; never `src/app`.

- `shell/`: the frame of every page (tool strip, module navigation, inspector drawer).
- `data/`: the data layer. `store.ts` starts one Web Worker per page load (`pipeline.worker.ts`:
  generate → SDTM → ADaM → conformance, plus the SHA-256 fingerprints of `src/pipeline/hash.ts`)
  and keeps the result for every page; `group.ts` is the one current group, kept in localStorage
  and checked with the engine's `validate` when read back.
- `theme/`: the theme choice. `decide.ts` is serialized into the inline script that sets
  `<html data-theme>` before the first paint.
- `components/`: panel, segmented control, tooltip, icon button, skeleton.
- `charts/`: the chart library.
  - `build/` turns an engine result into a model, and the model into the ECharts option, the
    table view and the text summary (pure functions, unit-tested; no DOM, no ECharts runtime).
    It computes no statistic and no count: every number is a field of the result. Shares are
    written by `format.ts` (`share`), the only place that divides, with the denominators of
    `docs/request-protocol.md` §2.2.
  - `tokens.ts` is the one map from categories to colour tokens (arms, best overall response,
    mutation status, side, stage, ECOG, missing) and the arm styles: KVR-3318 solid, control
    6-4 dashed, each with its own marker. `theme.ts` builds the ECharts theme from the resolved
    CSS variables of the current mode; a theme change creates the chart again with the new
    theme, without a reload.
  - `runtime.ts` registers only the chart types, components and the SVG renderer in use; it is
    imported on demand by `EChart.tsx`, so pages without charts never load it.
- `views/`: a chart tile (`ViewTile.tsx`: title, caption, method popover, Inspector icon,
  destination link, legend, chart or table) and the view registry (`registry.ts`). A view keeps
  its request without `group`; the site's current group is added when it runs, so every view
  counts the same patients and an edited request cannot carry a group of its own.
- `inspector/`: the drawer's content, loaded when it first opens: the request (editable; Run
  validates with the engine first), the result, the timing of each stage, and the lineage of
  every field, generated from `spec/fields.json`, `spec/adam.json` and `spec/sdtm.json`.
- `pages/`: the default views of the Charts and Analysis pages and their requests.
- `group/`: the current group as conditions, for the data page and the explore page. `edit.ts`
  adds, replaces and removes top-level conditions (pure; a new condition is appended to the
  top-level `and`, never nested one level deeper per filter); `describe.ts` writes any condition
  of `docs/request-protocol.md` §1 in words (`Age (AGE): 60 ≤ … < 70`, `ADAE ≥ 1 record:
… (ATOXGRN): 3–5`, `2024-01-01 to 2024-06-30`), with the operators and connectives from the
  `groupText` dictionary, in two parts: the variable and the values, so a tag shortens the
  variable and always shows the values whole. Values are joined with the language's list
  separator (`, ` or `、`); when one of them holds that separator itself (`COLON, ASCENDING`), the
  list uses semicolons (`; ` or `；`); when one of them holds a semicolon (`;`, or `；` in
  Chinese and Japanese), every value is quoted (`“…”`; `「…」` in Chinese, `『…』` in
  Japanese, whose `not` already uses `「…」`) and joined with semicolons. A connective has no
  space next to a full-width bracket or quote (`または（…）`, `かつ『…』`).
- `grid/`: the Data page (below).

Percent bars and pies: a cell's share uses its row's bucket `value` as the denominator. That
margin also counts units of buckets hidden with `missing: false`, so a hidden missing bucket
leaves a 100% bar short of 100% instead of silently changing the denominator; the legend names
the gap and a note under the chart explains it. A pie would rescale the remaining slices to a
full circle, so for such a request the tile says so and shows the table instead of a pie. On
bars and pies a missing bucket with units is drawn last, in the missing colour; a missing bucket
of 0 is left off the chart and kept in the table. A histogram whose bins all have two finite
edges is drawn on a numeric axis with ticks on bin edges; a missing bucket has no place on that
axis, so its count is written under the chart. A histogram with an open-ended bin is drawn as
category bars.

Colours come only from the tokens in `src/app/globals.css`; `scripts/tests/design-tokens.test.ts`
fails on a literal colour anywhere else under `src/ui` or `src/app`.

Fonts: IBM Plex Sans and IBM Plex Mono for Latin text (`public/fonts/README.md`); Japanese and
Simplified Chinese use the system font stacks set per language in `src/app/globals.css`.

`window.cancerlens.group` is a small console entry point to the current group:
`cancerlens.group.set({ v: 1, population: 'ITT', where: … })` sets it (`docs/request-protocol.md`
§1), `.get()` reads it and `.reset()` clears it. The end-to-end tests use it while the site has no
group editor; it will be removed or turned into a proper debugging entry once the Explore page
can build groups.

## Data table (`grid/`)

The Data page shows the 40 tables of the three layers (19 CDASH forms, 16 SDTM domains, 5 ADaM
datasets) in one grid, with a subject panel in the right column.

- `columns.ts` builds the column metadata from the specifications (`spec/cdash-meta.json`,
  `spec/sdtmig-meta.json`, `spec/adam-meta.json`, the mapping rules and the field registry): name,
  label, type, Core, render kind, controlled terminology, registry field. Its file header gives
  the one rule per layer that sets the render kind; only `quantity` columns get length bars and
  group means. A column without metadata is an error. The specifications are loaded on demand
  (`specs.ts`), so other pages do not carry them. The cell colours (`charts/tokens.ts`, the
  site's one map) come with the tables (`dataset.ts`), and the navigation link to the page is
  not prefetched: the page's code is only loaded on the page.
- `model.ts` is the **only place of the interface that does table arithmetic** (pure, no DOM,
  checked against the engine in `scripts/tests/grid-engine.test.ts`):
  - **Rows shown.** Scope "current group": the records whose subject is in the site's current
    group (`evaluate(prepared, group).subjects`); "all records": every record. Records of no
    subject (the four dataset-level rows of SDTM RELREC) are shown in both scopes and not while
    a subject is selected. A selected subject shows only that subject's records, whatever the
    scope. A group the engine could not evaluate is an error shown on the page, never a fall
    back to every record (`scopeFrom`): the grid is then empty and the export is off.
  - **Writing the current group.** The page writes it in three ways only: a filter's Apply,
    removing a condition's tag, and "Restore the default group". Nothing else (opening or
    cancelling a filter, brushing a header, switching layer or table, sorting, grouping, a
    subject, exporting) changes it.
  - **Missing rows** of a column among the rows shown, for the headers of the columns the
    engine does not count (every column without a distribution: outside the field registry, and
    `USUBJID`); a flag that writes "no" as null has none. **Extents**: a column's smallest and
    largest number over the whole table, which alone set the bins of its header (a column joined
    from ADSL: its variable's over the whole of ADSL, `binExtent`).
  - **Subject key.** SDTM and ADaM: `USUBJID`. CDASH forms have no `USUBJID` and `SUBJID` repeats
    between sites, so a form record belongs to the DM record with the same `SITEID` and `SUBJID`;
    no `USUBJID` column is shown on a form.
  - **Sort** (one column; a header click cycles ascending, descending, dataset order): numbers
    by value, then strings by Unicode code point (the engine's `compareValues`), missing values
    last in both directions, stable. No locale or time zone is involved. A CDASH date
    (`DD-MON-YYYY`, or `UN-MON-YYYY` when the day is unknown) sorts as the ISO text it stands for
    (`YYYY-MM-DD`, `YYYY-MM`), so dates sort in time order and an unknown day comes before the
    known days of its month; any other spelling is an error. The cell, the copy and the CSV keep
    the date as written.
  - **Groups** (one column): the registry's values in its order (flags `Y`, `N`), then other
    values in value order (CDASH dates in time order, as they sort; the group shows the date as
    written), missing last. Each group has its rows, its distinct subjects and, for
    each quantity column, the mean: the arithmetic mean of the group's non-missing values,
    summed in dataset row order, with their number `n`; no mean when `n` is 0. Groups start
    collapsed.
  - **Bars** run from 0 (to the left for negative values) on the column's minimum and maximum over
    the whole table (a joined column: over the whole of ADSL), whatever the scope, subject or
    sort.
  - **Cell text**, one function for the cell, the copy and the CSV: empty when missing (the cell
    shows a grey dash, read as "missing"); an ADaM date (stored as whole days since 1970-01-01)
    as ISO 8601 `YYYY-MM-DD`; any other number as `String(n)`; text as stored.
  - **CSV**: the rows shown (scope and subject applied) in the current order, the detail rows of
    every group (collapsed ones too, no group lines); the visible columns in their order; a header
    of variable names; RFC 4180 quoting, CRLF line ends, UTF-8 with a byte order mark; named
    `orvanta-301-<table>.csv`. **Copy** (Ctrl / Cmd + C) writes the selected block as
    tab-separated text with the same cell text (tabs and line breaks inside a value become
    spaces). In a grouped view only the record lines of the block are copied (the tab-separated
    form of the same part of the CSV); a block of group lines only copies nothing and says so.
- **Column headers** (`distribution.ts`, pure) have three lines in every table: the label, a
  distribution, the missing share. Only columns of the field registry (ADaM; not `USUBJID`) have
  a distribution, and it is an engine `aggregate` request over the rows shown: the current group,
  every screened subject ("all records"), or the selected subject; ADSL counts subjects, the
  record-level datasets count records. Categories, ordinals and flags have a bar per value in the
  engine's order (more than 12 values, or an open list such as `SITEID`: only their number);
  numbers have equal-width bins of origin 0, the smallest width of 1, 2, 5 × 10^k with at most
  20 bins over the whole table (for a joined column, the whole of ADSL; at least 1 when every
  value of the whole table is a whole number; one value: width 1; a column with every value
  missing has no bars); dates have months,
  quarters or years, the finest with at most 24 periods over the whole table (for a column
  joined from ADSL, over the whole of ADSL, below). The interface computes no bucket, count or
  edge. The missing share is the engine's missing bucket for a registered column and the
  model's count otherwise: "No missing", "<1%" (never 0%), or a whole percentage, with the
  counts for screen readers. With no row shown every header's missing line is "—" (read as "No
  records"), no column has bars or an "n values" button (open categories and columns of many
  values included), and "Filter this column" is disabled. Bars are inline SVG (no chart
  library); fixed colours come from `charts/tokens.ts`, every other bar is grey.
- **Filters** (`FilterPopover.tsx`, `brush.ts`): a click or a drag on a header's distribution,
  or "Filter this column" in the column menu, opens one popover with the column's buckets as a
  listbox (arrows, Space, Shift + arrow, Enter applies, Escape closes and gives focus back to
  the header cell). Categories take any set of values, numbers and dates adjacent bins only; the
  missing bucket can be added to either. `brush.ts` turns the selection into a condition with
  the engine's bucket bounds: one bucket gives exactly `bucketCondition`; several values `in`,
  bins `between { min }` and `lt`, periods `between`, values with missing an `or` with
  `isMissing`; a record-level field puts the whole condition in one `exists`. The preview
  evaluates the group it would make (current group N → M subjects; for records, how many are
  selected and how many subjects have one). When the column already has exactly one condition
  of its own at the top level and the field appears in no other condition, the new one replaces
  it and the buckets are counted without it; otherwise it is appended. A selection that keeps
  every subject of the group, or none of them, cannot be applied.
  The selection is kept as bucket keys; when the current group changes in some other way while
  a filter is open, the filter closes and the status line says so. Filters work only while the
  rows are the current group: with all records or a subject the distribution is read only.
- **Columns joined from ADSL** (docs/data-spec.md §5.0: subgroup variables stay in ADSL and are
  joined by `USUBJID`). The four record-level ADaM tables (ADTTE, ADRS, ADTR, ADAE) can show
  every registered ADSL field but `USUBJID` (58, read from `spec/fields.json`), whether or not
  the table has a copy of its own (`TRTA`, `STRAT1R`: unregistered, not filterable). None is shown
  by default; the Columns popover lists them in a section of their own ("From ADSL"), below the
  table's columns, and the popover is one scroll area. "Show all" shows only the table's own
  columns; "Restore default columns" removes every joined one.
  - A joined column is the ADSL column's metadata with its `name` set to the field id
    (`ADSL.SEX`, which no column of the table has) and `table` set to the table it is on. Its
    header in label mode is the ADSL label and a small "from ADSL" mark; in name mode, and in the
    CSV header, `ADSL.SEX`. Cells are drawn as in ADSL (colours, flags, dates; a quantity's bar
    on ADSL's scale).
  - Values: `model.ts` `joinColumns` adds the shown joined columns to each row once (the ADSL row
    of the record's subject; missing when there is none) and returns the table itself when none is
    shown, so every rule above (rows, sort, groups and their means, missing rows, cell text, CSV,
    copy) reads them as any column. With no joined column shown the CSV is the table's own, byte
    for byte.
  - A newly shown one goes after every shown column; it is moved, resized and hidden as any
    column, and hiding it removes it: no place, no width, no sort and no grouping are kept (a
    hidden column of the table keeps its sort and grouping); the status line says so when a sort
    or a grouping goes with it. A joined column that is not shown
    is nowhere: no distribution request, no "Group by" option, not in the CSV or the copy.
  - Its distribution is an aggregate request on the table (`source`: the table, `by`: the ADSL
    field, counting records). Numbers and dates are binned as the same variable is on the ADSL
    tab: on its range over the whole of ADSL (591 rows), so the bins never exceed 20 or the
    periods 24 in any group or scope, and they keep their place between groups. The engine
    spreads the buckets of a subject-level dimension over every subject of the group (records or
    not: docs/request-protocol.md §2.3), so a bucket can have 0 records. Its filter writes a
    subject-level condition: a plain leaf on the ADSL field,
    never wrapped in `exists` (`brush.ts` `recordDataset` reads the field's dataset from the
    registry, not from the table). Its tag has no record prefix, and the column's own condition is
    found by the field id, so a filter of `SEX` on ADAE replaces a filter of `SEX` written on
    ADSL, and the other way round. The preview gives the subjects (N → M) and how many records
    the table shows once applied (the records of the selected values: the condition is on
    subjects, so these are exactly the rows); a value with 0 records but subjects (ADAE, `SAFFL`
    N) can be applied, and the table then shows no row.
  - "About this variable" shows the ADSL variable as on ADSL, says it is joined by `USUBJID`, and
    its lineage is that of `ADSL.<name>`.
- **The current group's conditions** (`GroupBar.tsx`) sit beside the rows switch: the
  population, one tag per top-level condition with a remove button, and "Restore the default
  group". A group whose `where` is not an `and` is one tag, which only the reset removes.
- Menus and popovers hang below their header and never flip over it; the page is scrolled first
  so that at least 240 px (the filter: up to 420 px) are free below the header. The Columns
  popover does the same below its button (420 px): it is always `min(360px, 100vw − 16px)` wide,
  shifted sideways to stay 8 px inside the window, and its lists scroll when the space below is
  short. The grid's focus
  ring and the active cell's outline show after keyboard use, not after a click.
- Column order: the subject key first (`USUBJID`; `SITEID`, `SUBJID` on forms), then the
  dataset order. The key cannot be hidden or moved; it is pinned on the left, except on screens
  narrower than 640px, where it scrolls with the table. `aria-colindex`, Home / End and the CSV
  follow this display order. While a table is grouped, a quantity column is at least as wide as
  its longest group mean and n.
- `Grid.tsx`: an ARIA grid with one tab stop (`aria-activedescendant`), rows virtualized with
  TanStack Virtual (the active row is always rendered), columns not virtualized (at most 83: the
  25 of ADAE and its 58 joined columns).
  Keys: arrows, Home / End, Ctrl / Cmd + Home / End, Page Up / Down, Shift to extend a block,
  Enter (sort on a header, open a subject on its key, expand a group), Shift+F10, the context-menu
  key or Alt+Down for the column menu (sort, group, filter, hide, move, width, About this
  variable), Ctrl / Cmd + C, Escape (clear the block, then close the panel).
- Column state (shown columns, order, widths, the pinned key, the joined columns shown) lives in
  `columnState.ts` and is read and changed only through `useColumnState`; header mode, sort and
  grouping are in `prefs.ts`. Both are kept in memory: they last while the page is open (across
  tables, pages and languages) and are not stored, so a reload starts from the defaults: no
  joined column shown.
- The address holds `layer`, `table`, `subject` and `scope` (`params.ts`); any unknown value falls
  back to the default. `var=<id>` (`ADSL.TRT01P`, `DM.ARM`, `F08.ARMCD`, `DERIVED.BOR`, as the
  Inspector's lineage links write it) opens the variable's table and marks the column; a derived
  field opens the variable it is computed from. The language links keep the query.
- `caseReport.ts` / `SubjectPanel.tsx`: the subject's CDASH forms by visit, in the order of the
  subject's SDTM SV records (VISITNUM). Forms collected without a visit (F08, F13, F15, F17, F19)
  have their own section. A survival contact that did not reach the patient has no SV record
  (rule M-SV); such records are listed after the visits, in dataset order. Only a record that the
  SV skip rule of `spec/sdtm.json` leaves out may go there: any other record without a visit
  number is an error. Every record appears once.
