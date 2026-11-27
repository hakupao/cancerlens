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
