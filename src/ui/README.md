# src/ui

Shared components. May import engine, pipeline and i18n; never `src/app`.

- `shell/`: the frame of every page (tool strip, module navigation, footer, inspector drawer;
  their look is in "Visual system (D74)" below). The site has two sections (`pages.ts`, D78): the
  trial's seven modules and the real-world cohort's pages under `/rwd/` (below). The module row
  starts with the two studies as a segmented pair ("Trial / Real-world", a role="group" labelled "Studies";
  the current study raised and `aria-current="true"`, the page tabs keep `"page"`; below 600 px
  only the way to the other study), then after a hairline the section's pages, which scroll on
  their own beside the pair (Step 58); on the cohort's
  pages the strip shows the cohort's code (OSKELAN-RW), its size and current group (a link to the
  cohort's search page) and its own conformance rules (not a link: the cohort has no pipeline
  page), and the footer and the data status the cohort's data. On a
  phone (below 600 px) the strip's menu button carries the current group's size (N, or "n / N"
  when the group is not every patient; its width kept from the first paint), and a module row
  wider than the screen fades at its right edge while more is hidden there and scrolls the
  current module into its middle on load, after each navigation, once the fonts are there and
  after a resize or a turn of the phone (the row scrolls, the page does not; D71 B-2). A known
  limit: the exported HTML is painted with the row at its start, so on a page whose module sits
  beyond the screen's edge the row jumps once when the script runs (a scroll, not a layout
  shift). Below 600 px the small controls inside a tile (icon buttons, segmented
  items, the actions, the destination link) and the strip's tools take a hit area of at least
  44 px high, an icon button 44 × 44 (an invisible layer; D71 C-5); not elsewhere, where the layer
  would add to the scroll range of a box that scrolls (the explore builder). The Inspector drawer casts a shadow upwards from its top edge, so it reads as a layer over
  the page (no scrim; D71 C-4).
- `data/`: the data layer. `store.ts` starts one Web Worker per page load (on a cohort page only
  once that page's first chart is drawn, its data has failed, a trial page is opened or a time
  limit has passed, Step 55b) (`pipeline.worker.ts`:
  generate → SDTM → ADaM, posted at once; then, on the same data, conformance and the SHA-256
  fingerprints of `src/pipeline/hash.ts`, posted after: shown first, checked after, Step 55a;
  `verify` in the store says whether the checks are pending, done or failed, and a failure of the
  checks keeps the data on screen) and keeps the result for every page (the conformance totals
  for the strip's badge, and every rule's result with its first 50 findings, `protocol.ts`
  `ISSUE_CAP`, for the pipeline page). The cohort's data is apart (F1): `rwd-start.ts`, imported by the
  cohort's pages and the dashboard's cohort tiles only (loaded with the first one), starts `rwd.worker.ts` once per page load and fills `rwd-state.ts`, a store
  of state only that the shell reads (so the trial's pages carry none of the cohort's code);
  `rwd-group.ts` is the cohort's own current group (key `cl-rwd-group`, never the trial's
  `cl-group`; `{ v: 1, where }` on the cohort's registry, written only on Apply, Use (a saved
  group) and Restore,
  `cancerlens.rwdGroup` in the console); `rwd-select.ts` evaluates it on the cohort's pages and
  gives its size to `rwd-state.ts` for the strip. `group.ts` is the trial's one current group, kept in localStorage
  and checked with the engine's `validate` when read back. The store reads it after mount; before
  the first paint the head script (`group/boot.ts`, after the theme's) marks `<html data-group>`
  for a stored group the reader chose, so the Charts, Analysis and Dashboard pages keep the
  current-group notice's room (D59 ①); the store's first read, every change of the group and a
  language switch (which re-renders `<html>`) write the mark again. `replay.ts` asks a worker of
  its own (`replay.worker.ts`) for the frames of the analysis page's data-maturity replay (below).
- `theme/`: the theme choice. `decide.ts` is serialized into the inline script that sets
  `<html data-theme>` before the first paint.
- `components/`: panel, segmented control, tooltip, icon button, skeleton, the arm marker, the
  field picker (explore conditions and the chart builder), a tile's destination link.
- `charts/`: the chart library.
  - `build/` turns an engine result into a model, and the model into the ECharts option, the
    table view and the text summary (pure functions, unit-tested; no DOM, no ECharts runtime).
    It computes no statistic and no count: every number is a field of the result. Shares are
    written by `format.ts` (`share`), the only place that divides, with the denominators of
    `docs/request-protocol.md` §2.2.
  - `tokens.ts` is the one map from categories to colour tokens (arms, best overall response,
    mutation status, side, stage, ECOG, adverse event grade, missing) and the arm styles: KVR-3318
    solid, control 6-4 dashed, each with its own marker. Ordered categories with fixed colours
    take a ramp of one hue, light to dark as the level rises (brighter in the dark theme; D71
    B-1): stage and ECOG (and the ECOG strata) `ord-1` … `ord-4`, blue-grey; the adverse event
    grade (`ATOXGRN`, `AEWORST`) `grd-1` … `grd-5`, a warm red; a missing value keeps `data-na`.
    Every step is at least 3:1 on the panel in both themes except the light theme's `ord-1`, drawn
    outlined as SD (the data table's distribution bars draw it without the outline, as SD there);
    the contrasts, the order and that no step is an arm colour are checked by
    `scripts/tests/design-tokens.test.ts`; neighbours were checked apart under simulated
    protanopia and deuteranopia when the values were chosen (Step 26, not a unit test). The
    overview's baseline bars use the same ramp for stage and ECOG. ECOG 4 has no step of its own
    and falls back to the neutral ramp until a fifth step is needed (no patient has it). Kaplan-Meier curves by another field than the arm take
    `KM_LEVEL_STYLE`: four colours of their own (`cat-1` … `cat-4`: green, violet, blue, teal,
    other hues than the arms', any two apart also under simulated red-green colour-vision
    deficiency (there a few sit close to an arm colour; the line types and names carry it), each at
    least 3:1 on the panel and on the raised reading box in both themes) with a
    wash each for the confidence band, by the curve's place among the curves drawn (the same place
    as the line type, so neighbours always differ), repeating after four. Only the KM chart uses
    them: every other chart keeps the neutral ramp for such categories. Thin marks of the best
    overall response (a waterfall bar, a spider line, a swimmer dot) take `BOR_MARK` (`bor-*-mark`,
    D38): the hues of the `bor-*` fills one step further from the surface, each at least 3:1 on the
    panel, the raised box and the inset in both themes, CR / PR / PD apart under simulated
    colour-vision deficiency (all pairs); SD stays the grey midpoint (the validator's chroma floor fails
    for it by design); NE is drawn hollow (an outline, a dashed line) in a slate blue: a grey one
    was too close to CR and SD under colour-vision deficiency. `theme.ts` builds the ECharts theme from the resolved
    CSS variables of the current mode; a theme change creates the chart again with the new
    theme, without a reload.
  - `runtime.ts` registers only the chart types, components and the SVG renderer in use; it is
    imported on demand by `EChart.tsx`, so pages without charts never load it.
  - `EChart.tsx` tells the data layer when a chart has been drawn (`startWaiting` of
    `data/store.ts`): on a cohort page the trial's worker waits for that (Step 55b). It is the one
    place this folder imports the data layer.
- `views/`: a chart tile (`ViewTile.tsx`: title, caption, method popover, Inspector icon,
  destination link, legend, chart or table) and the view registry (`registry.ts`). The Inspector
  icon (a small table under a magnifying glass, "see the data behind this") shows its name in a
  hint on hover and keyboard focus, as the strip's Inspector button, which shows its icon and its
  name at every width (D71 A-2). A tile with actions in its title bar (Dashboard, Charts) has a
  head of three layers (D71 A-1, B-5): the title and the actions on one wrapping row (on one line
  the actions sit at the right; when they do not fit, and always below 600 px, they go under the
  title, left-aligned on the caption's edge, every action 28 px high), the caption, then the
  legend. On the Dashboard the chart / table switch is at the caption's right (under it,
  left-aligned, in a narrow tile); on the Charts page (`switchInHead`, D74) it is in the title
  bar after "Add to dashboard", so the keyboard reaches the title's ⓘ, the action, the switch,
  then the Inspector icon. The other tiles keep the switch in the bar under the caption. A view keeps
  its request without `group`; the site's current group is added when it runs, so every view
  counts the same patients and an edited request cannot carry a group of its own. A chart wider
  than its tile scrolls sideways in it (`components/ScrollBox.tsx`); such a box, a data table's
  and the pipeline page's tables fade out at their right edge while more is hidden there, the
  fade following the scroll position (a CSS scroll timeline; none where the content fits, or in a
  browser without scroll timelines; T-8).
- `inspector/`: the drawer's content, loaded when it first opens: the request (editable; Run
  validates with the engine first), the result, the timing of each stage, and the lineage of
  every field, generated from `spec/fields.json`, `spec/adam.json` and `spec/sdtm.json`.
- `pages/`: the Charts, Analysis and Dashboard pages and the default requests.
- `builder/`: the chart builder of the Charts page and the dashboard (below).
- `storage/`: a versioned list in one localStorage key (the saved groups of the trial and of the
  cohort, the dashboard).
- `group/`: the current group as conditions, for the data page and the explore page, and the
  current-group notice of the Charts, Analysis and Dashboard pages (`GroupNotice.tsx`, D58 ①;
  `boot.ts`: the head script's mark that keeps its room before the first paint, D59 ①). `edit.ts`
  adds, replaces and removes top-level conditions (pure; a new condition is appended to the
  top-level `and`, never nested one level deeper per filter); `describe.ts` writes any condition
  of `docs/request-protocol.md` §1 in words (`Age (AGE): 60 ≤ … < 70`, `ADAE ≥ 1 record:
… (ATOXGRN): 3–5`, `2024-01-01 to 2024-06-30`), with the operators and connectives from the
  `groupText` dictionary, in two parts: the variable and the values, so a tag shortens the
  variable and always shows the values whole. Values are joined with the language's list
  separator (`, ` or `、`); when one of them holds that separator itself (`COLON, ASCENDING`), the
  list uses semicolons (`; ` or `；`); when one of them holds a semicolon (`;`, or `；` in
  Chinese and Japanese), every value is quoted (`“…”` in English and Chinese, `『…』` in
  Japanese, whose `not` already uses `「…」`) and joined with semicolons. A connective has no
  space next to a full-width bracket or quote (`または（…）`, `かつ『…』`). In Chinese no space
  stands between a curly quote and a Chinese character either (`“…”或 …`, `不是“…”`); next to
  a Latin letter, a digit or the colon after the variable it stays. A tag lists at most 5 values of one
  condition; a longer list shows its first 3 and the number of the others (`USA, CAN, DEU and 3
more`), with the full text in the tag's title and for screen readers.
- `explore/`: the Explore page (below).
- `grid/`: the Data page (below).
- `rwd/`: the real-world cohort's overview, search page and endpoints page (below), and their views as dashboard tiles (`CohortTile.tsx`, Step 44b).
- `timeline/`: the swimmer plot (its model, time scale and lane drawing), used by the Data page's
  timeline view (below) and its subject panel, and by the cohort's patient timeline (`cohortLane`,
  Step 44c).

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

`window.cancerlens.group` is the console and test entry point to the current group:
`cancerlens.group.set({ v: 1, population: 'ITT', where: … })` sets it (`docs/request-protocol.md`
§1; a group the engine rejects is refused and `set` returns false), `.get()` reads it and
`.reset()` restores the default. It stays alongside the explore page as a debugging entry: the
end-to-end tests and review scripts use it to set a starting group, and it writes the current
group exactly as Apply does (the explore page's draft follows it like any other change).

## Visual system (D74)

One set of tokens in `src/app/globals.css` for shape, edges and the shell:

- **Shape**: controls round 4 px (`--cl-radius-control`), cards 6 px (`--cl-radius-panel`); a
  segmented control's trough rounds 2 px more than its items.
- **Edges**: a card is a hairline ring, not a border (`--cl-shadow-panel`, from `--cl-line-hair`;
  the content keeps its width, so no reserved height moves), and keeps it under the hover
  shadow. A secondary button (`.cl-tbtn`, `.cl-add__btn`) has a quiet edge (`--cl-line-button`,
  below 3:1 by design: it is read by its label) that darkens on hover. Inputs and selects keep
  `--cl-line-input` (at least 3:1: a field needs a visible edge). The pressed item of a segmented
  control takes `--cl-shadow-thumb`.
- **Controls**: every native select and the field button look alike (no native arrow, the same
  chevron and right padding). A dashboard tile's actions are one quiet toolbar: the link and the
  button alike, no underline and no edge, a fill on hover, the link with the "opens in" arrow of
  a destination link. The Analysis page's sections open with a rule and more room above (the
  first, under the plain-language bar, keeps closer); its option bars (plain language, confirmed
  responses) are a quiet inset band.
- **Text measure**: prose fills its card up to a readable ceiling: tile captions and long
  descriptions (`.cl-panel__cap`, `.cl-section__hint`, `.cl-readout__plain`, `.cl-dt__what`,
  `.cl-dt__intro`, `.cl-dt__empty`, `.cl-pipe__plain`, `.cl-pipe__real`) 112ch, page intros
  100ch; in Japanese and Chinese, whose characters are about 2ch wide, 58em and 52em. Body text
  wraps with `text-wrap: pretty` (no lone last word); only headings are balanced (two balanced
  lines of prose would be two half-empty ones). Narrow things keep their own limits: tooltips and
  popovers (320 px), menus (260 / 320 px), a group's tag (56ch), the reason under "Add to
  dashboard" (36ch), the field button (360 px), a pipeline code cell (24em).
- **Header**: the dark strip (48 px) groups its tools as the data's status (the group's size, no
  fill until hovered, and the checks), the reader's settings (language and theme, outlined
  troughs) and the Inspector, a hairline between the groups (in the row only: the phone's menu
  lays the same tools out as a list); a hairline also sets the study code apart. The module row
  (42 px) is on the card surface, apart from the strip and the page in both themes. The shell is
  `--cl-shell-h` (90 px) high at every width; `scroll-padding-top` and the data page's subject
  panel are computed from it.
- **Footer** (`shell/Footer.tsx`): inside the page's width, under a hairline. Line 1: what the
  data is and that this is a portfolio demonstration, not for clinical use, with the source code
  and its MIT licence (on GitHub, `i18n/site.ts`) at the right; line 2, in small mono: the seed,
  the fingerprints' state from the same checks as the overview's fingerprint panel (being
  checked, n of 3 reproduced, or not checked; its box keeps the width of "3 of 3 reproduced" from
  the first paint, so the line does not move) and the fixed data cut-off. Stacked on a phone. It
  stays inside `<main>`, so the Inspector drawer's padding and the Dashboard's screen-high
  minimum (T-3) are unchanged.

## Motion (D72)

Every duration is a token (`--cl-motion-fast` 120 ms, `--cl-motion-base` 200 ms,
`--cl-motion-appear` 140 ms, `--cl-motion-flash` 160 ms), all 0 under `prefers-reduced-motion`;
the script checks `matchMedia('(prefers-reduced-motion: reduce)')` before any motion of its own.
Charts keep `animation: false` (their shape is the data; the Inspector times their drawing).

- Theme switch (`theme/useTheme.ts`): `<html data-theme-switching>` stops every transition while
  the colours change, so the page changes at once; with view transitions and motion allowed, the
  old and new page cross-fade for 160 ms (4/3 of `--cl-motion-fast`).
- A chart area is a still inset block until its first drawing (`data-rendered`), which fades in;
  a skeleton shows only after 150 ms (`--cl-delay-skeleton`), so a fast block never flashes one.
- Buttons ease their hover colour like the segmented control and answer a press with their colour
  one step further, never with movement; new hover colours only where the device hovers.
- Popovers, the method box, menus and the field picker fade out as they close (Radix unmounts them
  at the animation's end); the tooltip closes at once. The Inspector drawer slides up from the
  bottom edge; the page it pushes up moves at once.
- A number of the current group that changes (the strip's badge and the phone's count, the
  explore count, the key results' figures) is underlaid for a moment (`components/Changed.tsx`),
  never on the first load. After a navigation or a language switch (not the first load) `<main>`
  fades in once. A chart first drawn during that fade, or drawn again for a theme switch, is
  marked `data-quiet` (it stays) and does not fade in on its own, then or later. Known limit: a
  second navigation within the 120 ms fade does not restart it; the new page finishes the old fade.
- The end-to-end tests run under reduced motion (`playwright.config.ts`); `e2e/motion.spec.ts`
  runs with motion and checks that the exits end, the layers unmount and the highlights and fades
  start only where they should.

## Browsers and the mobile performance scores

Supported browsers are Next.js 16's defaults (Chrome and Edge 111+, Firefox 111+, Safari 16.4+;
no `browserslist` of our own). Next.js adds a small polyfill module to every page
(`next/dist/build/polyfills/polyfill-module`: `Array.prototype.at` and `flat`, `Object.hasOwn`,
`Object.fromEntries`, `String.prototype.trimStart` / `trimEnd`, `URL.canParse` …). It is required
unconditionally by the framework's client entry, whatever the `browserslist`, and Next.js has
no option to leave it out; only an alias of that internal file in `next.config.ts` would, which
an upgrade could silently undo. It is about 400 bytes compressed (Lighthouse's "legacy
JavaScript" audit estimates 13 KiB from its own table of polyfill sizes), so it stays.

Lighthouse (Step 22: mobile and desktop, three runs each, the median) was run on nine routes: the
seven English pages (`/en/`, `/en/data/`, `/en/explore/`, `/en/charts/`, `/en/analysis/`,
`/en/dashboard/`, `/en/pipeline/`) and the Japanese and Chinese overviews (`/ja/`, `/zh/`). Each of
them scores at least 90 for performance on desktop and for accessibility on both. On its mobile
preset the analysis, data and pipeline pages score 86 to 89. That preset simulates a slow 4G
connection and a CPU four times slower, and counts every script the first paint's HTML asks for: the
page shell, the data layer and the key results, about 230 KB compressed before the charts
(`e2e/weight.spec.ts`). In a real browser on the development machine the largest paint comes 0.05 to
1 s after the start (the data page's intro, which appears once its script has run, is the slowest).
Scoring 90 there too would take loading most of that code later than the first paint, a change of
how the pages load that this step does not make (D60 ①).

## Chart builder and dashboard (`builder/`)

Code that only the Charts and Dashboard pages import. The navigation does not prefetch the
overview, data, explore, charts, analysis or dashboard pages (`ModuleNav.tsx`, and the wordmark
in `Strip.tsx` for the overview; `e2e/weight.spec.ts` checks that the overview fetches none of the
others and that the Charts and Explore pages do not fetch the overview): the analysis page alone
pulled the whole chart library (about 33 KB) into the overview's download, and the overview's
key results compute in the page (Step 19a). They are fetched when the reader shows the intent to
go (the pointer over the link, its focus, a touch), and a module clicked to open here (not with a
modifier key or another button, which opens it elsewhere) is marked at once (`data-pending`)
until its page is there, or until the navigation turns out not to happen (Back, the page shown
again from the browser's cache, 15 s).

**The address is the chart** (`config.ts`). The builder's state is a source, up to two dimensions,
a metric, a form and a direction; every control writes the address (a new history entry, so Back
and Forward step through the charts; typing a bin width replaces the entry while the box keeps the
focus), and the page reads it back, so a reload, a language switch or a copied link shows the same
chart. No parameter is the default chart (arm × best overall response, grouped, vertical).

| Key          | Value                                                                   | Left out when                                                                  |
| ------------ | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `src`        | `ADAE`, `ADRS`, `ADTR`, `ADTTE`                                         | ADSL                                                                           |
| `d1`, `d2`   | a field id                                                              | (`d1` and `d2` both left out with a count: the default chart's two dimensions) |
| `d1w`, `d2w` | bin width of a number field, a decimal above 0                          | the default width                                                              |
| `d1i`, `d2i` | `week`, `quarter`, `year`                                               | month                                                                          |
| `d1m`, `d2m` | `0`: hide the missing bucket (`missing: false`)                         | shown                                                                          |
| `m`, `mf`    | `records`; `summary` with the number field `mf`                         | patients                                                                       |
| `form`       | `grouped`, `stacked`, `stacked100`, `pie`, `histogram`, `line`, `range` | the first form available                                                       |
| `o`          | `h`                                                                     | vertical                                                                       |

A value that cannot be read falls back to its default or is left out, and the address is left as
written: an unknown source is ADSL, a second dimension that is unknown, not allowed with the
source or the first one again is dropped, a count without a usable `d1` takes the default
dimensions, a width that is not a number above 0 is the default width, a form that cannot draw
the request is the first one that can. Other parameters (`?theme=`) are kept.

- Horizontal bars below 600 px: the value axis has as many ticks as the plot's width has room
  for (`layout.ts` `tickCount`, one per 56 px), none drawn over another, and its name on a line
  of its own under them (D60 ④).
- Dimensions: with `ADSL`, the subject-level fields (ADSL and derived); with a record-level
  source, its own fields and the subject-level ones (`docs/request-protocol.md` §2.1). The field
  picker names them as the data page does. Numbers take a bin width (default: of 1, 2, 2.5 and 5 ×
  10^k, the one that gives the whole data closest to 10 bins; whole numbers at least 1), dates a
  period; every field but a flag without a missing value has "Show missing".
- `formsFor(request)` says which forms can draw a request and why the others cannot, from the
  request and the field registry only: stacking needs two dimensions and no overlap (a
  record-level source counted in patients); a pie needs no overlap, a shown missing bucket on the
  sliced dimension, categories as slices (no identifier, no number bins, no date periods), and
  with two dimensions a first one of at most 4 values, its missing bucket counted when it is
  shown; a histogram one number dimension and no overlap; a line a date first and no rate
  (bars of a record-level source in patients with a subject-level dimension are shares; a line
  would count); the median-and-range chart (`charts/build/range.ts`) a summary metric, which no
  other form draws. Unavailable buttons stay visible in the same segmented control, in lighter
  text only (no strike-through or dashed box, D71 B-4), marked `aria-disabled`, with the reason
  (`aria-describedby`, and a line under the switch on hover or focus). A control that makes the
  current form unavailable switches to the first available one and says so.
- The builder runs the request before the tile does. A limit of the data (more than 1,000 bins or
  periods, a width too small to separate values, more than 10,000 cells) is written at the
  control that causes it; the tile keeps the last chart that could be drawn, or says that this
  chart cannot be drawn. A dashboard tile runs its request first too and says the same in
  words, with "Open in Charts" to change it; and any tile shows these two limits
  (`TOO_MANY_BUCKETS`, `BINS`) as a sentence, not as the engine's text.
- Titles, captions and ⓘ methods are written from the request in the language shown
  (`texts.ts`): fields by the chart layer's one name function (`charts/labels.ts`: the
  dictionary's name in the language shown, else the ADaM label, never the id; a date with its
  period; with its unit on an axis or a table head, without it in running text), connectives
  and metrics translated; the caption says what each number is out of
  (`docs/request-protocol.md` §2.2). A record-level source counted in patients by two
  subject-level fields shows each combination's share of its own patients (the same `by`
  counted on ADSL for the denominator, `views/joint.ts`).
- The Inspector: any control replaces an edit (as `setOriginal` does); while there is an edit a
  line above the controls says so, with "Restore", and "Add to dashboard" is off, because the
  dashboard keeps only what the address can express. An edit does not outlive the page.
- A change of the chart is read out 600 ms after the controls stop; opening a page with an
  address reads nothing out. The exported page has no address: the builder waits for it under
  Suspense (a placeholder of the tile's size), so the default chart is never drawn first.

**Dashboard** (`dashboard.ts`, `presets.ts`, `store.ts`, `pages/DashboardPage.tsx`,
`dashboard/`). One dashboard per browser, `cl-dashboard`, version 3 (Step 43):
`{ "version": 3, "tiles": [...], "layout": [{ "id", "x", "y", "w", "h" }], "held": [...] }`,
strict (no other key at the top, in a tile or in a layout entry; `held` only when not empty).

- Tiles: at most 24 (both datasets together), each a **dataset and a view**,
  `{ "id", "dataset", "view", ... }` (D85: `dataset` is the data the tile counts, `trial` or `rwd`,
  the observational cohort, Step 44b; the cohort's tiles below). `view` is `chart` (a chart of the builder, with `body`, a request without group that the
  builder can make, and `draw`, `{ "form", "orientation" }`) or a fixed view with its `params`
  (below). `"pinned": true` marks a tile pinned to the top (left out when not). On reading each
  tile is checked (a chart: expressible, valid with the default group, a form `formsFor` allows in
  a direction it has; a view: exactly its own parameters) and a bad one is dropped with one
  sentence. The same chart (canonical request and normalized drawing), or the same view with the
  same parameters, is kept once. Titles, captions and methods are never stored: a chart's are
  written from its request, a view's are its page's, in the language shown.
- The Charts page's two examples are views of their own, `age` and `enrolment` (no parameter), so
  they keep their titles and captions on the dashboard (triage 16.1: they used to take the title
  written from their request). A chart with the same canonical request and drawing as an example
  is that example, whichever page added it (the builder's default age histogram and monthly
  randomizations are the same charts): it is stored and read as the example, and the builder shows
  it "On the dashboard".
- Entries this version cannot read as any kind it knows (another dataset, another view: a later
  version's) are not dropped: they are kept in `held` as they were, at most 24, never shown, and
  written back with every change; a preset or a reset keeps them. The Dashboard page says how many
  there are, with "Remove them" (undoable like a preset). A tile of a known kind that is not valid
  is dropped with the sentence, as before.
- Layout: one place per tile on a grid of 6 columns (column, row, width in columns, height in
  rows, whole numbers): the one layout of the widest grid, kept compacted upwards as the grid
  draws it. A place that is not valid (off the grid, under the tile's minimum size, over a place
  before it, missing) does not drop its tile: the tile is placed again at the first free place
  (top to bottom, left to right) at its default size, without a sentence. Every chart's minimum
  and default size is 3 columns × 11 rows (half the grid; 560 px): at 1024 px, where a column is
  narrowest, that leaves each chart at least 220 px under its title, caption, controls and legend
  in every language (`e2e/dashboard.combo.ts`).
- Nothing stored means the reader has never changed the dashboard: every page shows and counts
  the **default preset** (`presets.ts`), without writing it, so the Charts page's "On the
  dashboard" and the 24-tile limit already count its charts; the first change on any page writes
  it together with the change. A stored value with no tiles is a dashboard the reader emptied (the
  empty state, with the way to the Charts page and the presets). A whole value that cannot be read
  is cleared with one sentence, and the default preset shows. Storage that cannot be read at all
  shows the default preset and says changes cannot be kept.
- Fixed views (`dashboard/FixedTile.tsx`, `dashboard/views.ts`), each with a closed set of
  parameters mirroring the page's address keys, read strictly (another parameter or value drops
  the tile with the same sentence):

  | View          | Params                                        | From the page's                               | Min. size |
  | ------------- | --------------------------------------------- | --------------------------------------------- | --------- |
  | `age`         | `{}`                                          | Charts: age at informed consent (5-year bins) | 3 × 11    |
  | `enrolment`   | `{}`                                          | Charts: randomizations per month              | 3 × 11    |
  | `km`          | `{ "ep": "PFS" \| "OS" }`                     | KM curves by planned arm                      | 4 × 14    |
  | `tte`         | `{ "ep": "PFS" \| "OS" }`                     | comparison of the arms (stratified)           | 3 × 12    |
  | `forest`      | `{ "ep": "PFS" \| "OS" }`                     | subgroup forest plot, empty levels hidden     | 6 × 26    |
  | `response`    | `{}`                                          | best overall response                         | 3 × 18    |
  | `borbar`      | `{ "cbor": false \| true }`                   | response bar, unconfirmed or confirmed        | 3 × 10    |
  | `flow`        | `{}`                                          | subsequent therapy                            | 6 × 12    |
  | `aebutterfly` | `{ "g3": false \| true }`                     | butterfly plot, every event, the common terms | 6 × 17    |
  | `cif`         | `{ "cif": "pfs" \| "pd" \| "ae" \| "other" }` | competing risks                               | 3 × 18    |
  | `cutpoint`    | `{ "cut": 20 \| 25 \| … \| 80 }`              | the ORV-BM1 cut-point at that percentile      | 4 × 19    |
  | `oncoprint`   | `{}`                                          | OncoPrint                                     | 6 × 9     |
  | `lollipop`    | `{ "gene": a panel gene but ERBB2 }`          | lollipop plot of that gene                    | 4 × 13    |

  Each runs its page's own request or computation for the current group with the page's rules
  (the butterfly plot in the safety population of the current group, D41 ①; competing risks, the
  cut-point, the OncoPrint and the lollipop plot are the analysis page's own `CompetingSection` and
  `GenomicsSection`, one tile each, `only` and `board`), with the page's titles, captions and
  methods. Left out on the dashboard: the KM crosshair, band and curves by another field, the
  forest rows that pick a subgroup, "every level", "every term", treatment-related events only,
  the competing-risk and gene switches, the cut-point's slider (the tile says the cut it shows) and
  the lollipop's split by arm. "Open in Analysis" opens the view with the tile's parameters at its
  tile (`?ep=OS#analysis-km-title`); an example's "Open in Charts" opens its chart in the builder.
  The Inspector shows the tile's request like any other (the views drawn in the browser, what they
  are drawn from). The minimum sizes are the default sizes, measured at 1024 px in the three
  languages so that no tile scrolls inside at its minimum (Step 43). The forest and butterfly plots
  draw their rows at their own heights; the response bar fills its cell (its bars grow with it, up
  to 64 px, P2-3); the subsequent therapy flow takes the cell's height. In the one column below
  1024 px the Analysis page's views keep that page's reserved heights (`analysis/reserve.ts`, and
  the sections' own), the KM and forest plots scrolling sideways inside their tiles as on that
  page; the examples are drawn as charts.

- **The cohort's tiles** (Step 44b, D85): `{ "id", "dataset": "rwd", "view", "params" }`, a view
  of a cohort page with a closed set of parameters (`builder/dashboard.ts` `cohortParams`; view
  names of their own, so a view name says its dataset, and a dataset with a view it does not have,
  such as a cohort `chart`, is a later version's kind, held). Still **version 3**: Step 43 and this
  step go online together, so no reader of a trial-only version 3 was ever published, and a new
  version would make this release's own pages read-only for what they write. A cohort tile Step
  43's code held is read from `held` as a tile (at the first free place) when valid and there is
  room, and the Dashboard page writes the value back; at 24 tiles it stays held.

  | View                                                   | Params                                                            | From the page's (min. size)                             |
  | ------------------------------------------------------ | ----------------------------------------------------------------- | ------------------------------------------------------- |
  | `rwSurvival`                                           | `{}`                                                              | overview: rwOS by cancer (5 × 16)                       |
  | `rwCancers`                                            | `{}`                                                              | overview: patients by cancer (3 × 10)                   |
  | `rwYears`                                              | `{}`                                                              | overview: by year of advanced diagnosis (3 × 12)        |
  | `rwCompleteness`                                       | `{}`                                                              | overview: the completeness matrix (4 × 14)              |
  | `rwAge`, `rwStage`, `rwEcog`, `rwMarkers`, `rwTesting` | `{}`                                                              | search page: the distributions (3 × 12, 11, 12, 14, 13) |
  | `rwFlow`                                               | `{ "cancer": NSCLC \| BREAST \| PROSTATE \| RCC }`                | search page: the flow of that cancer (6 × 15)           |
  | `rwKm`                                                 | `{ "ep": "rwos" \| "rwttnt", "by": a split field \| null }`       | endpoints: the KM curves (5 × 17)                       |
  | `rwCif`                                                | `{ "by": a split field \| null, "cause": "nextLine" \| "death" }` | endpoints: the CIF (3 × 21; `nextLine` when not split)  |

  Which views: the trial's criteria (one chart, a few fixed parameters, the current group). Not:
  the five figures, the medians' table, the banner and notes, the patient time line (one patient,
  picked), the definitions and the hazard ratio panel (a table read with its warning). The button
  is the trial's (`AddCohortView`, in the title bar with the view switch after it), with the same
  feedback and reasons; it waits for the cohort's data. The flow keeps its cancer (named in its
  title, `rwd.explore.flow.titleOf`; no switch on the dashboard), the CIF its event; a split tile
  says what the split does in the group as the page's split control does (`splitLines`; a field
  with too many levels or one level in the group draws as the page does then). The tiles are the
  pages' own components (`rwd/overviewTiles.tsx`, `exploreTiles.tsx`, `endpointsTiles.tsx`, with a
  `board` prop), drawn by `rwd/CohortTile.tsx`, which the Dashboard page loads on demand **only
  when the dashboard has a cohort tile**: it starts the cohort worker and reads `cl-rwd-group`
  then (also for a tile another tab adds); a dashboard of trial tiles never loads it nor starts the
  worker (`e2e/dashboard-rwd.spec.ts` counts the workers). Each tile counts its own data's current
  group: the trial's `cl-group`, the cohort's `cl-rwd-group`; models are computed once per
  selection (`rwd/models.ts`, `rwd-select.ts`). With a cohort tile on the dashboard, every tile
  shows a mark of its data in its title bar ("Trial" / "Cohort", the full name for screen readers,
  the cohort's with the hatch of its banner) and two lines under the head say each data's current
  group with the way to change it (`dashboard.set`, `dashboard.sets`); without one, nothing of this
  is drawn (the `dashboard-default-*` baselines). "Open in …" opens the cohort's page at the tile;
  those pages keep no choice in their address, so the flow's cancer and the split are not carried
  over (the link's hint says so). Known debt: the Dashboard page carries the whole `rwd` part of
  the dictionary (about 9 KB gzipped) even without a cohort tile; loading it with the cohort's
  code is left for a later step. The Inspector traces a cohort tile's variables in the cohort's specification on the
  dashboard too (DataTile `cohort`). Presets and the reset are the trial's, unchanged.

- A value of a later version (`version` above 3) is shown as far as this version can read it
  (its tiles of known kinds; nothing is said dropped) and is **read-only**: no page cleans, writes
  back or removes it, every change on the Dashboard page is refused with one sentence, "Add to
  dashboard" is unavailable with the reason, and the notice says so. A later version can therefore
  raise the version without a page of this one, left open in a tab, deleting its data. Phase 1's
  code has no such rule: a phase 1 Dashboard page still open while the site is updated reads
  version 3 as unreadable and removes it (a known limit of this update).
- Versions 1 (`{ "version": 1, "tiles": [...] }`, Step 16) and 2 (`{ "version": 2, "tiles",
"layout" }`, Step 18; its `view` tiles came without a new version) are read as version 3: a
  tile `{ "id", "kind": "aggregate", "body", "draw" }` is a chart of the trial (or the example it
  is), `{ "id", "kind": "view", "view", "params" }` a fixed view of the trial, another `kind` is
  held. Version 1's tiles are placed in their stored order two to a row, version 2's keep their
  places. The Dashboard page writes the result back as version 3 when it reads it; the other pages
  read it without writing and write version 3 with their next change; an undo can put an old value
  back, which is read the same way. Reading is idempotent. The unit tests read values written by
  phase 1's own code (`builder/fixtures/`, made by running `dashboard.ts` of 5c900dc, e9c7464 and
  d91a891) and check every tile, place and preset.
- Only the dashboard page cleans the stored value (removes a whole value that cannot be read,
  writes back one without its bad tiles or of an earlier version as version 3, and drops a tile whose bin width makes more than 1,000
  bins over the whole data, `binsFit`); every other page (the Charts and Analysis pages) reads it without
  writing back, and when "Add to dashboard" writes a value that had bad tiles, the same sentence is
  said beside the button. Every change reads the stored value again first, so another tab's change
  in the meantime is kept, and another tab's change is read and shown (`storage` event).

**The grid** (`dashboard/DashboardGrid.tsx`, react-grid-layout, imported by the dashboard page
only: the Charts page never downloads it). From 1024 px: 6 columns, rows of 40 px and gaps of
12 px, so every tile is a whole number of pixels high; the chart takes the height its tile leaves
under the title, caption, controls and legend (a pie no taller than 0.8 × its width), a table or a
note scrolls inside the tile. A tile moves by its handle (the four arrows in its title bar, not the
whole tile, so text, the Inspector and the buttons keep working) and is resized by its lower right
corner; tiles move with the motion tokens, not at all under reduced motion. The layout is written
only when the reader acts: drag stop, resize stop, a step by keyboard, remove, undo, a preset,
reset, an add from the Charts page. Never on mount, compaction, a change of width or another tab's
change (the grid's `onLayoutChange` is not used). Below 1024 px the tiles are one column in the
grid's reading order (top to bottom, left to right), with the charts' own heights, no handles and
no writing, and the page scrolls by touch as any other; there the introduction does not speak of
moving and resizing (`intro.dashboardList`, chosen by CSS at the same width, D71 C-1).

- Keyboard: the handle is a button; it opens eight steps, "Move left / right / up / down",
  "Wider / Narrower / Taller / Shorter". A move swaps the tile with its neighbour in that
  direction: left and right, the nearest tile on that side whose rows overlap the tile's (side by
  side, whatever their heights or top edges; the two keep the span they shared across and
  exchange their top rows); up and down, the nearest tile above or below that shares a column
  (the two exchange places). The layout is compacted as the grid draws it, so a move leaves no
  gap and no half column; with no neighbour the step says so and nothing moves. A drag keeps the library's own rule. A size
  changes by one column or row within the minimum and the grid (a tile at the right edge grows to
  the left), the tiles it would cover moving down. The focus stays on the step; the status line
  says what happened ("Moved to row 2, column 4.", "Now 4 of 6 columns wide and 11 rows high.",
  or why nothing moved). The steps stay open across steps; after a step that takes the tile out
  of view (or under the sticky header) the page scrolls so that its title bar is just below the
  header, and the steps follow the handle (B1 of Step 21). Escape, a click outside or the steps'
  own close button (×) closes them, the focus back on the handle. The handle has a hint on hover
  and focus ("Move or resize" and how), not a native `title`; not while the steps are open, nor
  for 500 ms after they close (the focus coming back). The steps open with the focus on the first
  one ("Move left"). A move that leaves columns empty beside the tile, in the grid row at its top
  (a half-width tile moved above a full-width one), says so with the place: "3 columns beside it
  are empty: “Wider” fills them" (D53 ①; a move never changes a size).
- **Pin to top** (Step 43): under the steps, "Pin to top" pins the tile; the same button then
  reads "Unpin" and keeps the focus. A pinned tile goes to the first free place among the pinned
  tiles (top to bottom, left to right) with its size, and the tiles it covers move down; it is a
  static item of the grid, so it is not dragged or resized and no other tile pushes it or takes
  its place (a drag over it goes below it; a step that would swap with it or cover it says "A
  pinned chart is in the way", `arrange.ts` returns `pinned`). Other tiles may sit beside it in
  free columns. Its handle shows a pin (no drag cursor), with the hint "Pinned to the top"; the
  handle's buttons then hold only "Unpin" and why the steps are gone. Unpinned, it stays where it
  is and moves with the others again. The pin is kept with the tile (`"pinned": true`), through
  reloads, other tabs, a removal and its undo (put back pinned, never over another pinned tile);
  a preset or a reset has no pinned tile. `compact` never moves a pinned tile and moves every
  other tile below any it overlaps, then up: what react-grid-layout's compactor draws with static
  items (`dashboard.test.ts` compares the two on 400 random layouts). So unpinning one of several
  pinned tiles moves none of them; removing a pinned tile is the one change that closes the other
  pinned tiles up at the top. A pinned tile without a valid place goes to the top left among the
  pinned tiles. Pinning also ends the offer to undo the change before it, as a move does. Below 1024 px the pinned
  tiles come first in the one column; there is no handle, so nothing is pinned or unpinned there.
  Pinning is not undone by "Undo" (it is undone by "Unpin", as a move by another move).
- "Start from a preset" lists the presets (the default "Trial overview": the KM curves of PFS across the top, D44, and
  four charts under them; "Patients at baseline",
  "Efficacy overview" with both KM curves, the response bar and the PFS forest plot, and "Safety
  overview" with the butterfly plot and three adverse event charts; one Tab stop, the arrow keys,
  Home and End move between them); one replaces the dashboard, "Replaced with … · Undo". "Reset" puts the default preset
  back, "The default dashboard is back. · Undo". "Remove from dashboard" takes one tile off,
  "Removed. · Undo". Undo lasts 10 s and has the focus; it puts back the exact stored value from
  before the change (tiles and places; for a dashboard never changed, nothing stored), but only
  while the stored value is still the one the change wrote: after a later change elsewhere (another tab) a
  preset or reset is not undone (one sentence says so, without naming where), and a removed tile comes back at its place
  and size, the tiles there moving down. No change asks for confirmation. After an undo the focus
  goes to the tile put back, or to the control that made the change.
- A change the browser refuses (storage full or not writable) is said in the status line, nothing
  is written, the tiles stay where they were, and the focus stays on a control: on the one used
  (a step, the handle, "Remove", "Reset"); a preset chosen in the list returns it to "Start from a
  preset"; a refused undo (after a removal, a preset or a reset) removes Undo either way and gives
  the focus to the status line, which says why. The focus never falls to the page.
- Each tile runs its request with the current group first: one the data of that group cannot count
  shows a sentence and "Open in Charts" instead of a chart. Nothing is shown before the dashboard
  has been read, so the empty state never flashes and the default preset is there at once.

## Overview page (`home/`)

The study at a glance for the current group (`HomePage.tsx`):

- **Key results** (`Readout.tsx`, sentences in `results.ts`): the PFS hazard ratio (stratified,
  as the Analysis page's comparison) with its interval, p, the plain sentence of `charts/build/tte.ts`
  `hrPlain` and a small scale (log axis 0.25–4, ends clamped); per arm the patients, median PFS,
  the objective response rate with the difference, median OS with the deaths, the ratio and the
  fixed caution that OS is an early, descriptive look, grade ≥ 3 adverse events in the safety
  population of the group's conditions (D41 ①), and the median follow-up (reverse Kaplan–Meier
  on OS, `requests.ts` `FOLLOW_UP`). Every sentence is correct for any group (a ratio above or
  below 1, an interval across 1, no estimate, an empty arm, no patients) or says why there is
  nothing (`home.test.ts`).
- The tiles (`HomeCharts.tsx`): the KM curves (PFS by default, a PFS / OS switch), best overall
  response, subsequent therapy, the most common adverse events (the Analysis page's AE table
  request in the safety population, drawn as HTML bars: each arm's share for the 8 terms with the
  most patients, `aeTop.ts`, one under another, and one row of grade ≥ 3, any event; D46; a 0–100%
  scale under the bars, D60 ③) and the baseline
  characteristics (the Analysis page's Table 1
  request drawn as four blocks of its total column, and the age histogram of the Charts page's
  request). The same requests as the Analysis page (`pages/requests.ts`), so the same numbers.
- From 1280 px two columns whose bottoms line up (the last tile of the shorter column grows to
  the other's bottom, D71 B-3; nothing above it moves): the key results and best overall
  response at the side, the curves, subsequent therapy and adverse events in the main column.
  The columns share the width 7 : 5 (G1, D74; the side column 575 px at 1440, 662 from 1648,
  never under 440), the main column at least 728 px (the subsequent therapy chart's 680 px and
  the tile's padding, so it never scrolls sideways; below about 1330 px the side column takes
  the rest, 477 px at 1280 with a classic scroll bar), so the side column's labels and legends do
  not crowd as the screen grows;
  one column below, in the same order (key results first). The dataset fingerprints
  (`home/HashPanel.tsx`) close the page.
- Beside the introduction, a card for the site's other study, the real-world cohort (Step 58,
  `src/app/[locale]/rwd-entry.tsx`): rendered on the server and passed in as `HomePage`'s
  `entry`, so it is in the exported HTML and adds no code; its link is a plain `<a>` (not
  prefetched: the cohort's code is fetched on its own pages only), stretched over the card. From
  1280 px it sits in the head's empty right side, no taller than the title and introduction, so
  the tiles below do not move; below 1280 px it follows the introduction. Its left edge carries
  the cohort's four cancers in their chart colours (`--cl-cat-1..4`).

**Links with the tile's state** (`links.ts`). Each tile has one destination link
(`components/DestLink.tsx`, fetched on intent only, as the module row): the KM tile opens the
Analysis page with its endpoint (`?ep=OS`, the address keys of `analysis/address.ts`) at the KM
tile, the key results at the comparison of the arms, best overall response at the response
section, subsequent therapy at its tile, adverse events at the safety section, the baseline at
the Explore page. The current group needs no parameter. The Analysis page brings the anchor
into view under the sticky shell once its blocks are there.

**Chart code after the first paint (D45 ①).** The first paint is the page head, the key results
(skeletons until the data is generated) and every chart tile as a frame of its final size (the
same title, caption, controls, view switch and reserved height as `ViewTile`; `home/reserve.ts`).
The chart code (`ViewTile`, the builders and the ECharts runtime) is imported once the browser
reports the first contentful paint (performance mark `cl-home-charts`), and each frame becomes
its tile. The reserved heights are measured on the default group (all randomized patients), the
rule of the Analysis page: for that group nothing moves when the data or the chart code arrives.
Below 600 px the key results reserve their height in steps per language and width (`globals.css`):
the tallest the block is drawn in each step plus 16 px, so a font that wraps a line earlier than
the fonts they were measured with moves nothing, and from 320 to 599 px at most 60 px stays empty
under them. A group whose sentences or tables are longer (an interval across 1 adds a sentence; the screened
population adds a column of patients without an arm) can make a tile taller than its reserve,
and the tiles below it move down once. The tiles' heights and tops are whole pixels. A failed
load says so in every frame, with a retry (a time-out: reload). The key results do not import `charts/labels.ts` (it reads the datasets' metadata) or
the chart builders: `results.ts` restates the two pieces it needs (the arms' names, the
difference sentence), each kept equal to the original by a unit test. `e2e/weight.spec.ts`
checks the JavaScript before the mark (at most 236,817 bytes) and after network idle, and that
no script carrying the chart code starts before the mark.

## Real-world cohort (`rwd/`, `/{lang}/rwd/`)

The OSKELAN-RW cohort (`docs/rwd-data-spec.md`) as a section of its own (D78): its overview
(`RwdOverviewPage.tsx`, Step 44a), its search page (`RwdExplorePage.tsx`, `/rwd/explore/`,
Step 44c) and its endpoints page (`RwdEndpointsPage.tsx`, `/rwd/endpoints/`, Step 44d); the module row lists only the pages that exist. Each shows the current group in one
line under the page head (`GroupLine.tsx`, a line's height from the first paint, cut with an
ellipsis), and count it.

- **Data**: the page starts the cohort worker on mount (`data/rwd-start.ts`), directly or after a
  navigation from a trial page. The worker posts the analysis datasets only: receiving the whole
  data (about 56 MB as JSON) held the main thread for about 70 ms (about 275 ms with the CPU four
  times slower), the analysis datasets for about 8 ms (22 ms) (Step 44a). The footer shows the
  cohort's seed and its three layers' fingerprints against `spec/golden/rwd-*.json`.
- **Numbers**: `engine/analysis/rwd-overview.ts` counts and estimates; `overviewBuild.ts` writes
  the options, tables and summaries (the KM chart is `charts/build/km.ts` with the cohort's axes:
  months since the advanced diagnosis, a tick and a number at risk every 12 months; each curve
  stops at its last time with at least 10 patients still followed, `KM_MIN_AT_RISK`, so a tail of
  two patients cannot fall to 0% and read as the worst; the numbers at risk and the medians use
  every patient). The group
  is the cohort's current group; the Inspector shows it with each tile's variables (`DataTile`
  `group`). A cancer without patients in the group has no curve, "–" for its median and a plain
  "no patient" cell in the completeness matrix (not the hatch of "does not apply").
- **Page**: a note that the data is observational and synthetic; five figures (patients,
  cancers, median follow-up by reverse Kaplan–Meier, recorded deaths, two or more treatment
  lines); rwOS by cancer with the numbers at risk and the medians' table; patients by cancer and
  by year of advanced diagnosis; how complete the records are, a table of variables × cancers
  whose cells carry their share as text over five steps of one hue (`--cl-ord-3` mixed into the
  panel up to 52% in the light theme and 40% in the dark, so the text keeps 4.5:1,
  `design-tokens.test.ts`; the step is that of the share as shown, to one decimal), hatched where the variable
  does not apply to the cancer. Every chart has its table view. Each cancer has one colour on
  every chart (`KM_LEVEL_STYLE`, in the order NSCLC, breast, prostate, kidney). The tiles' terms
  are the cohort's own (`rwd.term`: its survival runs from the advanced diagnosis to a recorded
  death), not the trial's.
- Not shown: metastasis sites or their number, survival by the number of treatment lines (§9 of
  the specification), any comparison of the cancers.
- Every tile keeps its height from the first paint (`RWD_RESERVE`, measured in the three
  languages; the figures' notes keep their room with their own text) (`e2e/rwd.spec.ts`).

**Search page** (`RwdExplorePage.tsx`, Step 44c).

- **Builder**: the explore page's `Builder` with a `BuilderHost` of the cohort's: its fields
  (`rwd/fields.ts`, `spec/rwd-fields.json` through `explore/fieldset.ts`; ids such as
  `ADSL.AGE` exist in both registries, so nothing is looked up across them), its names
  (`rwd.fields`, `rwd.values`, never the trial's `fields` / `values`), its own draft store
  (`exploreStore.ts`, `explore/draftUi.ts`), no population choice and no `exists` (the cohort
  registers no record dataset), its example (lung cancer, EGFR positive). The count card is the
  trial's markup: all of the cohort → this group, Apply, Discard, Back to every patient, the
  example. Treatment lines, metastasis sites and outcomes are not
  conditions (`spec/rwd-fields.json` `notRegistered`): with the overview's rwOS following the
  group they would give survival by lines received (immortal time) or by sites; a sentence under
  the builder's caption says so in plain words. A group the engine refuses (it is checked when
  read, so this should not happen) shows an error on both pages, never every patient.
- **Saved groups**: the explore page's panel (`SavedPanel` with a `SavedHost`) and rules (names,
  limit, versions, failures, tabs: "Storage failures" below) over the cohort's own list,
  `cl-rwd-saved-groups`: `{ "version": 1, "groups": [{ "id", "name", "group" }] }`, at most 50, a
  group being `{ "v": 1, "where" }` as in `cl-rwd-group` (`exploreStore.ts`). Never the trial's
  key: each page drops, and writes back without, the entries it cannot read. A list of another
  version is discarded and its key removed, unlike `cl-rwd-group`, which is ignored and left. The
  panel is where the explore page has it but folded (D109): one row of 44 px, in the exported
  HTML too, with the title, "Saved as …" when the draft is a saved group, ⚠ and what went wrong
  when the list could not be read, and how many are saved; so the charts start at the same place
  whatever is saved. Opened (never stored), it pushes them down; the groups are counted only then.
- **Views** of the current (applied) group, each with its table view: age at the advanced
  diagnosis in five-year bands stacked by cancer (the first band open below, ≤ 34, the last open
  above, ≥ 90: an age from a birth year alone can be one year off); stage and ECOG as each cancer's shares, "not
  recorded" a level of its own (ECOG 4: the neutral ramp with a texture); the markers, every
  marker of the cohort in a fixed row (its cancer named), each result's share then "not tested"
  (or "not recorded" for the two assessments), in-bar names where they fit; the share tested
  by index year (EGFR/ALK, PD-L1, receptor, HRR). Builders: `exploreBuild.ts` (pure).
- **Treatment-line flow**: one cancer at a time (a switch; each has its own regimen classes; it
  opens on the group's largest cancer),
  the charts' Sankey builder (`build/flow.ts`, a `FlowInput` and the page's node colours: classes
  in the cancer's colour, the ends neutral). The note and the table view name the patients
  without any line (not drawn) and the ends' rule. The chart keeps 720 px and scrolls sideways
  below that. A node's name is drawn only where it cannot touch another (`flowLabelPlan`: the
  Sankey's node layout recomputed; a name at least 22 px below the last one shown in its column,
  cut with an ellipsis at the next column); the others are named on hover and in the table view,
  whose rows carry their step (`e2e`: no two names' boxes meet, three languages, 1440 / 1024 /
  390 px, every cancer).
- **Patient timeline** (`CohortTimeline.tsx`): a patient of the group (a list of id, cancer and
  number of lines, previous / next,
  "next with a long gap"; a group starts with its first patient with two lines or more and a
  long gap). The lane model of `timeline/` (`cohortLane`: day 1 the index date, a bar per ADLOT
  line, odd filled and even hatched, the end a recorded death or the last record), a tick per CDM
  visit by kind, a bracket over every stretch of more than 180 days between visits. The axis
  starts 90 days before the index date; earlier visits (a first diagnosis long before) are
  counted under the chart, not drawn. The visit dates come from the worker as three typed arrays
  (`pipeline/rwd/visits.ts`, 54,525 visits, about 270 kB, transferred) with each person's source
  id, by which a patient's visits are found (ADSL `SUBJID`, never the row order): the only part of
  the CDM that reaches the page.

**Endpoints page** (`RwdEndpointsPage.tsx`, `/rwd/endpoints/`, Step 44d).

- **Split**: one select splits every view by a baseline field (`engine/analysis/rwd-endpoints.ts`
  `SPLIT_FIELDS`, the fields a group can be built from); a field with more than 5 levels in the
  current group is listed but cannot be chosen, and a line under the select says what the split
  does (not split, from the first paint; a marker keeps its cancer's patients, one level, too many
  levels, the levels and their sizes). The default is no split; the choice is not kept in the
  address.
- **Views**: rwOS and rwTTNT as the overview's KM chart with their own axes and numbers at risk
  (`endpointsBuild.ts`), the "Median" label at the right end of the 50% line (`kmBuild`
  `medianRight`: on the cohort's long axis a curve can cross 50% near the y axis, over the label;
  the trial's charts keep it at the left); a level whose curve stops at once (fewer than 10
  patients) is named in a note. The cumulative incidence (`cifView`), each curve cut where fewer
  than 10 are followed as the KM curves (the table view reads the whole estimate) and its axis
  ending with the longest curve drawn: not split, or one level only, the next line and death
  before it (two curves that add up to one minus the rwTTNT curve); split into levels, the event
  chosen with a switch per level, colours and line types as the KM curves', Gray's test in words
  under it with the analysis page's sentence on 1 − Kaplan–Meier, and for sex and the cancer a
  sentence on their plainest confounding. The hazard ratio panel (`hrTable`) only with exactly two
  levels, neither of them "not recorded" (then one sentence says why), with its warning
  (observational, unadjusted); otherwise one line says when it is shown. Then two notes (deaths
  never recorded; why survival is not compared by the number of lines) and the definitions of
  rwOS, rwTTNT and rwTTD.
- **Inspector**: a data view on any of the cohort's pages says it reads the cohort's analysis
  datasets and traces its variables in `spec/rwd.json` only (`inspector/cohortLineage.ts`,
  `RwdLineage.tsx`, loaded on demand; a failed load says so): an ANL variable with its label and
  that the specification records no rule from the CDM to it (the time-to-event variables: derived
  by the endpoint definitions of `docs/rwd-data-spec.md` §9), a CDM column with the mapping rules
  of its table; never the trial's ADaM or SDTM.
- **Numbers at risk on a phone** (`charts/riskShown.ts`, every KM chart): every k-th time, at most
  5 a row and the widest number plus 8 px apart, a step of whole half years first (the trial's
  every 6 months as before; the cohort's every 24 or 36).
- Every tile keeps its height from the first paint in the default state (`ENDPOINTS_RESERVE`,
  measured in the three languages); a split may make a tile taller (`e2e/rwd-endpoints.spec.ts`).

## Pipeline page (`pipeline/`)

How the raw records become analysis datasets (`PipelinePage.tsx`):

- **The flow**: the three layers (CDASH collection → SDTM tabulation → ADaM analysis) as tabs,
  each with its datasets and record counts from the live data, its version (the generator's;
  the SDTM and ADaM specification versions and standards) and its conformance summary; between
  them the number of mapping and derivation rules. The chosen layer is the address's `layer`
  (`address.ts`: `sdtm` or `adam`; none is CDASH; any other value falls back to CDASH and the
  address is left as written). A click is one history entry (none for the layer shown); the
  arrow keys, Home and End move between the layers and replace the entry (Back leaves the
  steps at once, as the analysis page's keyboard steps). Below 1024 px the flow is one column. When
  Back or Forward replaces the panel's content while the focus is in it, the focus goes to the
  chosen layer's tab.
- **The specification** (`spec.ts`): `SPECS` holds the very objects the engines run
  (`SDTM_SPEC` from `pipeline/sdtm/index.ts`, `ADAM_SPEC` from `pipeline/adam/index.ts`, the
  CDASH form metadata), never a copy (`spec.test.ts`: identity, and a change to the object
  changes what `toSdtm` / `toAdam` write). In the browser the page and the data worker are two
  realms with their own copies of the modules: the worker posts the SHA-256 fingerprints of the
  mapping and derivation specifications it ran, and the page compares them with its own
  (`SpecCheck`; a difference shows an alert). One table per dataset, one row per variable, every
  key a rule carries as a column (structured values as compact JSON, as in the file; a column
  with no value in the dataset is left out on the page). A dataset picker with the number of
  variables (matching ones while searching) and a search box (any case, a plain substring, not
  locale-sensitive). Labels, descriptions and rule texts stay in English, as in the files.
- **The workbook** (`xlsx.ts`, loaded on the click only): a hand-written xlsx writer (D45 ②):
  inline-string text cells, a bold frozen header row, column widths; zip entries stored (not
  deflated: deflate output may differ between engines), in a fixed order, dated 1980-01-01, no
  document properties, so the bytes depend only on the specifications (`xlsx.test.ts` pins the
  hash and reads the file back, checking each entry with Node's CRC-32). No cell is a formula; a
  cell that starts with `=`, `+`, `-` or `@` also carries the quote-prefix style. Seven sheets:
  About, CDASH fields, SDTM domains, variables and codelists, ADaM datasets and variables
  (`cancerlens-spec-v{sdtm}-{adam}.xlsx`). The end-to-end test compares the download with the
  file Node writes, byte for byte.
- **Conformance** (`conformance.ts`): the rules of the chosen layer (the rules across layers
  with ADaM, as a group of their own) by severity, each with its result (passed, findings, not
  run, the rule failed); findings open as a list of where (dataset · subject · record ·
  variable = value) and the message, the first 50 with the number of the others. The results
  are the data worker's run, the same as the strip's badge: nothing is checked again here.
- **The dirty-data demonstration** (`demo.ts`, `demo.worker.ts`): on the click, a worker of its
  own generates the published data again, writes the twelve kinds of defects of
  `injectDefects` (two places each, seed 1), runs the rules and posts back where each defect
  went, which rules reported it and the totals; the table says, per kind, found / places. The
  result lives in the panel's state only: the store, the badge, the group, the address and
  localStorage are untouched (`e2e/pipeline.spec.ts`), and Reset or leaving the page drops it.
  Its watchdog limits are the data layer's; a failure says why and keeps the focus on the
  button.
- The pipeline page is fetched on intent only (module row and the strip's badge), as every
  other module.
- **Lookup tables and reference data** (`refdata.ts`, `RefLinks.tsx`): under the SDTM and ADaM
  specifications, a section that opens and closes with every reference structure the engines
  read from the same objects: the operations, the lookup tables, the codelists, the visit
  numbering, the reference dates and the CRF fields left unmapped (SDTM); the operations, the
  constants and date convention, the assessment schedule and the lookup tables (ADaM). A lookup,
  a codelist or an operation named in a rule cell is a link: it opens the section, brings the
  table (or the row) into view with the focus on it, and the table offers the way back to the
  cell. `refdata.test.ts` requires every reference of every rule to resolve to a table shown.
  The workbook has the same tables as sheets (`workbook.ts`).
- **Seed reproduction** (`SeedPanel.tsx`, `seed.ts`): the reader types a seed (a whole number
  from 1 to 999,999; anything else says why and starts nothing; not in the address); a worker of
  its own (`demo.ts` `runSeed`; the worker runs `demoRun.ts`, which the unit tests import) runs generation, SDTM, ADaM, the conformance rules and
  `judgeSeed` (the scan's judge) and posts the three fingerprints, the record counts, the
  conformance totals and the judgement per check. The panel compares the fingerprints with
  `spec/golden/` (equal for the published seed), quotes study-design §6 that another seed may
  not be significant and may raise a conformance warning, and says that the rest of the site
  keeps the published seed. A run can be cancelled (the worker is terminated).
- **How the published seed was chosen** (`ScanPanel.tsx`): the scan record (spec/seed-scan.json,
  read at build time without the per-seed values) and the targets (`SEED_TARGETS`, the judge's
  own object), with the interval wording of study-design §6 and its revision record.
- **Stack and tests, and a real process** (`AboutPanels.tsx`): the packages and versions of
  package.json, the test files by kind and the steps of `pnpm verify`, all read or counted when
  the site is built (`src/app/[locale]/pipeline/facts.ts`); and five differences between a real
  study's process and this demonstration, with the numbers taken from the pipeline.

## Analysis page (`analysis/`, `pages/AnalysisPage.tsx`)

Seven sections, each with its own heading: **Population** (the CONSORT diagram, the baseline
table), **Time to event** (Kaplan-Meier curves beside the comparison of the arms, the subgroup
forest plot beside best overall response), **Response and subsequent therapy** (the objective
response rate table beside the stacked response bar, then subsequent therapy), **Safety** (the
adverse event table, then the butterfly plot), **Further analyses (exploratory)** (competing
risks, then the ORV-BM1 cut-point), **Tumour genomics (descriptive)** (the OncoPrint, then the
lollipop plot) and **Data maturity (replay)** (one tile). The tiles of a section have `h3` titles.

**Contents strip** (`analysis/AnalysisToc.tsx`, Step 59). Under the page's head, a 40 px strip held
under the shell while the page scrolls: a `nav` ("On this page") with a plain link to each
section's heading, outside the page's Suspense, so it is in the exported HTML and works before the
page's code (the page scrolls to the address's anchor once its sections are there). Its rule is
in one part per section: the section in view in ink, the ones before it grey, the ones after it a
hairline; the browser marks the section in view (`scroll-target-group`, `:target-current`), and a
browser without that mark shows the links unmarked. Below 1024 px the links scroll sideways in the
strip and the marked one is brought to its middle when the page's scroll ends. On this page
`scroll-padding-top` adds the strip's height (an inline style of the strip: an `html:has(…)` rule
in the style sheet made the mobile Lighthouse LCP 26 ms later).

**Boxes that scroll once chosen** (Step 59). With a mouse or a trackpad, a table box that scrolls
inside (`.cl-tile__table`, 560 px) and the swimmer plot's lane list leave the wheel to the page
until they are clicked or reached by Tab; then the wheel and the arrow keys scroll them, and a
click elsewhere gives the wheel back. A table box says so in a line over its foot ("Click to scroll
inside", no room taken) while there is more below; the lane list does not (a click there also
picks a patient). A browser without scroll timelines (`animation-timeline`) cannot show that line,
so there a table box scrolls inside at once, as before; only the lane list still waits to be
chosen. Touch screens scroll inside at once. Only on this page (`.cl-analysis`): the
dashboard's cells, the Charts page and the cohort's pages keep their boxes as they were.

**Add to dashboard** (Step 43, D44 ③). A view can be added when it is one chart (not a table read
at its own length, not one mark per patient, not a sequence of frames), whatever it shows is fixed
by a few address parameters (a closed set the dashboard keeps), and it counts the current group.
So: the KM curves, the comparison of the arms, the forest plot, best overall response, the
response bar, subsequent therapy, the butterfly plot, competing risks, the cut-point, the OncoPrint
and the lollipop plot (`builder/dashboard.ts` `ANALYSIS_VIEWS`). Not: CONSORT (always the whole
study, not the current group), Table 1, the response rate and adverse event tables (tables), the
waterfall, spider and swimmer plots (a mark per patient, made to pick one) and the replay (frames
over cut-offs; its last frame is the KM tile). Those have no button. The button is the Charts
page's (`AddView`, in the title bar with the view switch after it, `switchInHead`; DataTile does
the same), with the same "On the dashboard · Open dashboard" and messages. A state of the page
the dashboard does not keep leaves it visible and unavailable, with the reason beside it
(`builder.whyView`): DoR (D44 ①: the dashboard keeps PFS and OS), curves by another field, a
subgroup on the curves or the comparison, treatment-related events or every term on the butterfly
plot; an Inspector edit says so as on the Charts page. Display switches (the KM band, "every
level", the lollipop's split by arm) are not kept and do not block.

**The address is the view** (`address.ts`, written with `pushState` as the chart builder does: a
new history entry per change; no parameter is the default view; a value that cannot be read falls
back to its default on its own and the address is left as written; other parameters are kept).
The page reads it under Suspense, so the exported page shows placeholders and never draws the
default view before the one asked for. The placeholders and the tiles reserve the same heights
(ViewTile `reserve`): per layout width the tallest drawn default view in the three languages,
measured at the bounds of each width, Table 1 with and without its tests. Two tiles change much
below 1024 px, so they give a fourth width (`tablet`, 600–1023 px; `mid` is then 1024–1279 px),
and the CONSORT stages have one box per line below 1024 px and two above, so the diagram's
height changes little within a width. A page opened with a scroll position (reload, Back) does
not jump (e2e: layout shift below 0.1 at 768 and 1280 px).

| Key     | Value                                                                    | Left out when     |
| ------- | ------------------------------------------------------------------------ | ----------------- |
| `ep`    | `OS`, `DOR`                                                              | PFS               |
| `km`    | a subject-level category, ordinal or flag (not an open one)              | the planned arm   |
| `sub`   | `field:value` of a forest subgroup; `field:` the missing level           | no subgroup       |
| `t1`    | `1`: Table 1 shows its tests                                             | tests hidden      |
| `cbor`  | `1`: the response section counts confirmed responses (CBOR)              | unconfirmed       |
| `subj`  | a patient id: the patient selected in the waterfall, spider and swimmer  | none              |
| `aerel` | `1`: the safety section counts treatment-related adverse events only     | every event       |
| `aeg3`  | `1`: the butterfly plot shows grade 3 or higher                          | any grade         |
| `aeall` | `1`: the butterfly plot shows every event term                           | the common ones   |
| `cif`   | `pd`, `ae`, `other`: the competing-risk tile shows death of that cause   | progression       |
| `cut`   | `20`, `25`, …, `80`: the ORV-BM1 cut's percentile                        | 50                |
| `gene`  | a panel gene with protein changes (not ERBB2): the lollipop plot's gene  | KRAS              |
| `rcut`  | an earlier replay cut-off (`2023-06-05` … `2024-09-05`): the frame shown | the published one |
| `rep`   | `OS`: the replay shows overall survival                                  | PFS               |

A number value (`ADSL.ECOGBL:1`) takes the registry's type. With `sub`, `km` is not read: a
subgroup always shows the treatment arms.

- **CONSORT** (`consortModel.ts`, `Consort.tsx`) always describes the whole study: its tile runs
  with a fixed group (all screened patients, no condition; registry `scope`), whatever the current
  group; the ⓘ text and the Inspector say so. The trunk is one `flow` request (RANDFL → TRT01P →
  TRT01A; the Inspector can edit it, and an edited trunk is shown as its table); a flow links only
  adjacent steps, so the per-arm boxes further down come from 8 aggregate requests listed
  read-only in the Inspector. Allocation, ITT and response-evaluable count by planned arm
  (TRT01P); treatment received and the safety population by actual treatment (TRT01A), so a
  patient treated in the other arm shows as a box of its own. Boxes and reasons are the values in
  the data; a screening failure is stored as the criterion's text, so the diagram writes it as
  what happened (`analysis.consort.screenReason`: "Not met: …" for an inclusion criterion,
  "Exclusion criterion met: …", the withdrawal as such); the data page keeps the stored text.
  Only the trunk request itself (its canonical form) is drawn as the diagram: an edit, even of
  `missing` alone, is shown as its table. Boxes are buttons: a popover gives the condition in words (the engine's
  `bucketCondition`), the count and "Set as current group"; then "Set as the current group ·
  Undo" for 10 s, focus as on the dashboard. HTML, not SVG: keyboard, screen readers and the
  geometry tests reach every box; below 600 px the arms stack.
- **Table 1** (`charts/build/table1.ts`, `Table1View.tsx`): the engine's `table1` request
  (`docs/request-protocol.md` §4.7) with the current group; shares out of each column's patients
  with a value; numbers as the summary table of the builder, with the brackets of the language.
  **Tests are hidden by default**: in a randomized trial baseline differences arise by chance, so
  a switch shows them (χ² with `*` when an expected count is below 5, Fisher, Wilcoxon); the data
  table (the tile's second view, "Data table": the first is a table already) has its test columns
  only with the switch on, a low expected count said in words. A value no patient of the group
  has (ECOG 2–4, excluded by the eligibility) is left out of the drawn table as on the forest
  plot; the data table keeps it. With no patient in the group the tile says so. Every row field
  and listed value has its name in the dictionaries (a test). On a narrow screen the table
  scrolls sideways with the first column held.
- **Kaplan-Meier**: endpoint PFS / OS / DoR (DoR: the responders only; the non-responders left out
  are counted under the title), curves by any subject-level category (the field picker, with the
  field's name and no code on its button; the list keeps the data-page label and the variable;
  the engine's limit of 50 curves is a sentence, never the engine's text). Curves by another field
  than the arm each have their own colour (`KM_LEVEL_STYLE`, repeating after four) and line type
  (`LEVEL_DASH`, after five: twenty different pairs), in the legend, the risk table, the median
  guides, the band and the reading too (the guide lines to the names stay neutral; a missing
  value keeps the neutral missing colour), and their names in a column right of the plot at the height of each curve's
  end, kept one name apart (`nameHeights`; the gap from the name size and the chart height),
  with a thin guide line from the curve's end where a name had to move or the curve ends early,
  so they differ by more than colour even past five curves. The column is as wide as the longest
  name, measured. The names are in the order of the curves' ends, except that two names whose
  guide lines would cross trade places (and of curves ending at the same height, the one ending
  sooner is named higher), so no two guide lines cross (D60 ②). Below 600 px there is no column
  (nor names at the ends): the legend above names the curves and the plot takes the room (D60
  ④), the arms' chart too (D61 ⑤). With more than two curves the medians'
  numbers are not written on the plot (they would overlap on the axis): their guides stay, in the
  curves' colours, and a note under the chart says the medians are in the table view (D60 ②).
  From 600 px the risk table scrolls sideways with the chart, its names held at the left edge.
  Below 600 px every KM chart (the arms' too) has each risk-table name (with its line sample) on a
  line of its own above its numbers, and the plot's left margin is the y axis' labels only
  (`KM_AXIS_LEFT`, D61 ① ⑤): the chart fits the tile from 300 px (no sideways scroll at 375 px
  for any field), the numbers still under the x ticks; narrower (a 320 px screen) it scrolls
  rather than squeeze the numbers. There the risk table shows the numbers every 6 months only
  (0, 6, 12, 18, 24: three-digit numbers every 3 months run together on a phone); the table view
  keeps every time. A level no patient of the group has is not drawn (it would be a flat line at 100%) nor
  read; a note under the chart names it and the table view keeps it with n = 0. **Crosshair**
  (`Crosshair.tsx`, `crosshairReading.ts`): a layer over the plot, transparent until used; the
  chart has no tooltip. The reading at t (days, a pointer rounded to a whole day): S(t) and its
  interval from the last row at or before t (a step function, no interpolation; before the first
  row S = 1 and no interval), at risk = patients with time ≥ t (the protocol's `atRisk`), events
  = the events at times ≤ t (a sum of the rows' `nEvent`: the one count the chart layer adds). The
  layer is focusable; ← / → move between the curves' row times, Home / End to the ends, Esc hides
  the line; the reading is read out 600 ms after the last move; the risk table marks the column of
  the last risk time it shows at or before t (below 600 px the last 6-month one) and names it
  beside its title, since the reading's number at
  risk (at t) may differ from that column's. A tap places the line on a touch screen. The reading never
  covers the line. From 600 px it sits on the side with more room within the part of the chart
  in view (at least 160 px there), as wide as that side allows, and is hidden while the line is
  scrolled out of view. Below 600 px it is in the page's flow under the risk table (ViewTile
  `after`), one line of prompt until a time is chosen, so every row can be read however many
  curves there are. A key that moves the line out of view scrolls to it.
- **Comparison** (`tte`): the endpoint of the curves, always the treatment arms (stratified); its
  caption says so when the curves are drawn by another field. The forest plot's title and caption
  follow the endpoint too (DoR written as such).
- **Forest plot → curves**: the rows are buttons over the chart (`ForestRows.tsx`, positions from
  the chart; transparent at rest, `aria-pressed`). A level shows its subgroup (the current group
  AND the level, `subgroup.ts`, through `bucketCondition`, the missing level `isMissing`) on the
  curves and the comparison, which turns unstratified, so its hazard ratio is the row's; a tag
  under the curves' title with × (the focus goes back to the row), the same row again or the
  overall row go back. A subgroup sets the curves back to the arms and says so. A current group at
  the limits of §1.8 cannot take the subgroup: a sentence, nothing applied.
- **Response section** (`charts/build/orr.ts`, `analysis/OrrTable.tsx`): one switch over the
  section, "Confirmed responses only" (off: unconfirmed best overall response, BOR, the trial's
  primary response analysis, study-design §2; on: confirmed, CBOR, the sensitivity analysis; in
  the address as `cbor`). Both tiles run the one `response` request of the best-response tile
  beside the forest plot (`requests.ts` `responseBody`: the same body with the switch's
  parameter) with the current group, as every tile does: the denominator is the group's patients
  of each arm, those without an assessment included (the response-evaluable population is the ITT
  population in the published seed: the default group's numbers are the ORR of the protocol).
  The best-response tile itself is not switched (D36: it stays as it was). The **ORR table** is
  HTML (a caption, column heads with each arm's n, a row per response by its name and
  abbreviation, "Complete response (CR)", never the code alone; "No response assessment" only
  when a patient of the group has none; the rate with its responders and the Clopper-Pearson
  interval; under the table the difference other arm minus control with its Wald interval, or the
  engine's status as a sentence). Its second view is the data table, shared with the bar. Below
  600 px each share goes under its count and an interval may break after its dash, so both arms
  fit a phone's width; with longer column names it scrolls sideways with the first column held.
  The **stacked bar**: one 100% bar per arm, CR to NE in the `bor-*` colours (NE hatched, SD and NE outlined), a share written in a
  segment only where it fits (`labelRoom`: the text at a generous width per character), every
  share in the tooltip and the data table. No counts table under it: that is the ORR table.
- **Waterfall, spider and swimmer** (`analysis/responseRows.ts`, `ResponseCharts.tsx`,
  `charts/build/waterfall.ts`): drawn from the data in the browser (the ADaM rows and the current
  group's subjects through `evaluate`), as the data page's Timeline: no engine request. Their
  tiles (`views/DataTile.tsx`) look and behave as the others (ⓘ with the population and n,
  chart / table, reserved heights, loading, empty group, a failed load); the Inspector shows "drawn
  from the data in the browser", the current group, the variables read and the rows drawn, and
  nothing to edit or run. The **waterfall**: a panel per arm (both always), a bar per patient of
  the group with an ADTR `DTYPE = MINIMUM` record, its `PCHG`, largest increase on the left; the
  colour is the response as a thin mark (`bor-*-mark`, D38; NE hollow); a bar at 0% is 2 px
  tall; the RECIST lines at +20% and −30%; the change axis has 0 as a tick (both ends whole
  steps); the patients without a bar are counted under it by reason (no measurement after
  baseline; measurements only after progression or a new treatment). The **spider**: a line per patient
  with a post-baseline sum (`ANL01FL = Y`) from (0, 0), by response (default) or by arm,
  translucent. The **swimmer**: the Timeline component (opt-in props: an order, a first-response
  dot, the arrows selecting, a fixed height) for the responders of the group (CR or PR under the
  switch's parameter), or every patient with "All patients"; the order is the waterfall's.
- **One selected patient** links the three (`subj` in the address; a keyboard step replaces the
  address entry, a click pushes one). A click or a tap selects; the pointer only outlines, in its
  own chart. Each chart's layer is focusable: ← / → in the chart's order (the waterfall's), Home /
  End, Esc clears; the selection is read out. Each chart has a reading line under it, in the
  page's flow at every width (nothing floats over a chart): id, arm, best response, best change,
  duration of response (for a responder of the parameter shown only; in days under a month;
  "at least … (censored)" when censored) and a link to the patient's record on the data page; a chart the patient
  is not in says why (no measurement after baseline; measurements only after progression or a new
  treatment; not a responder; not randomized). An address patient outside the group is no
  selection, the address left as it is; a group change that loses the selected patient says so
  and takes it out of the address (replacing the entry).
- **Subsequent therapy** (`flow`) is the last tile of the response section: listed values without
  patients are not drawn, node names are the dictionary's ("None after progression", "No
  progression recorded": a missing line-2 or line-3 class means no progression by the cut-off;
  its tooltip says that a few of these patients began a further line before any progression).
  Below 768 px (`useStack`, `ctx.stack`; its reserved height has a `stack` width for 600–767 px)
  it is drawn as one two-column Sankey per pair of steps, stacked, the labels wrapped and never
  clipped: from 600 to 767 px the three columns and their names would scroll sideways (T-8).
  Its bands are more opaque in the dark theme (0.5 from the arms, 0.4 later; light 0.3 / 0.28,
  `flow.ts` `linkOpacity`), where the arms' hues on the dark panel read much weaker (D71 C-7).
- **Safety section** (`charts/build/ae.ts`, `analysis/AeTable.tsx`): adverse events by the
  CancerLens demo dictionary's organ-system groups and event terms (data-spec §6, not MedDRA;
  names through `values.ADAE_AEDECOD` / `values.ADAE_AEBODSYS`, never a code). One switch over the
  section, "Treatment-related events only" (`AEREL`; `aerel` in the address). Both tiles run with
  the current group's conditions **in the safety population** (registry `scope` `safety`:
  the group's population replaced by SAF), by the treatment actually received (`TRT01A`); the ⓘ
  and the Inspector say so. Every count is an aggregate request on ADAE (`requests.ts` `aeBody`,
  `docs/request-protocol.md` §2.8 example 5): patients with a treatment-emergent event, so a
  patient counts once per term, once per group and once in "any adverse event", at their worst
  grade; "grade ≥ 3" filters the records on `ATOXGRN`. The first-worst-occurrence flags
  (`AOCCPIFL` / `AOCCSIFL`) give the same patients for every event, but not with the related
  filter (they mark the worst event of any relatedness), so the requests count distinct patients.
  The **AE table**'s own request is by term and arm; the page runs six more with the same group
  (by group, by arm only, each at grade ≥ 3, and the term-to-group map), read-only in the
  Inspector. HTML: per arm any grade and grade ≥ 3, "n (%)" of the arm; "any adverse event", then
  each group (a button, `aria-expanded`, closed at first; "Expand all groups") with its terms,
  groups and terms by their patients in both arms, ties in the dictionary's order. Below 600 px the
  shares go under the counts and the table shows one grade (see the narrow layouts below). The
  **butterfly plot**: a bar per term and arm (KVR-3318 to the left, control to the right, one
  scale, the share written at the bar's end: 0.0% has no bar), and the difference KVR-3318 minus
  control in percentage points with its Wald 95% interval (`riskDifference` of the statistics
  engine; "not estimable" when both shares are 0% or 100%, as for the response rate). Rows: by
  default the terms reported in at least 10% of either arm's patients at any grade (`COMMON_AE`),
  or every term (`aeall`); the same rows at grade ≥ 3 (`aeg3`), so the two grades compare. Its
  table view has a Total column after the arms when both have patients: their sum over both arms'
  patients (an arm is the treatment received, so each patient counts once). The AE table has one
  too, under the same rule (both arms have patients), after the arms: "Total (n = 460)", all
  grades and grade ≥ 3, the two arms added (D58 ③; below 600 px its one grade). The AE table's first column is headed "Organ-system group / event
  term": its bold rows are groups, not events.
- **Narrow safety layouts**: below 1024 px the butterfly plot's table view keeps its term column
  at least 8em wide (a short Japanese or Chinese term on one line) and held at the left edge while
  the arms' columns scroll (T-8). Below 1024 px (and below 720 px of chart width) the butterfly plot
  has no label column: each term's name is on its own line above its two bars, so both arms and
  the difference fit without scrolling sideways (`BFLY_NARROW`, `ctx.tablet`). Each bar panel has
  44 px of its own beyond 100% for the share labels, so a label never reaches a term name or the
  difference panel. Below 600 px the AE table shows one grade at a time, chosen with the same
  grade switch (`aeg3`) as the butterfly plot, so the two arms fit a phone. The butterfly plot
  keeps its reserved height only for its default rows; "treatment-related" or "every term" draws it
  at its own height (the safety section's last tile: only the further analyses below it move).
- **Plain language** (`analysis/plain.ts`): one switch at the top of the page, off by default, in
  the address (`plain=1`; `plain=0` off) and remembered in the browser (`localStorage`
  `cl-plain`; an address without the key takes the remembered choice, written in with
  `replaceState`). The numbers never change: the page's messages get the dictionaries'
  `plain.overlay` laid over them (a nested `NextIntlClientProvider`), so titles, captions, table
  heads, axes, legends and readings take everyday words wherever they are written, and each tile
  shows one line on how to read it (`plain.read.<tile>`), never what the result means. The ⓘ
  method texts and the Inspector keep the statistical terms. The AE table keeps the wording data-spec
  §6 requires. `e2e/plain-words.ts` lists the words that must not appear.
- **Term explanations** (`components/Term.tsx`): the dictionaries' `term.<key>` (keys of
  data-spec §8: a one-sentence `def` and the `match` words, technical and plain). In each tile the
  first occurrence of a term in its title or caption (and the ORR table's interval row) is a
  button with a dotted underline; `aria-describedby` names a hidden copy of the explanation. It
  opens on hover, keyboard focus and click or tap; Esc closes it, the focus staying on the term;
  one is open at a time. From 600 px it floats (fixed, in a portal: no tile clips it) below the
  term, or above it when that does not fit, moved sideways into the window; below 600 px it opens
  inline in the page's flow.
- **Further analyses** (`analysis/CompetingSection.tsx`, `competing.ts`, `competingBuild.ts`;
  docs/statistical-methods.md §8–§9): two tiles drawn from the data in the browser as the
  waterfall (`views/DataTile.tsx`: no engine request, the Inspector says what they read). The
  engine's `competingRisks` and `cutpointRun` run on the ADTTE and ADSL rows of the current
  group's subjects; they and the builders are one chunk loaded when the data is there, so the
  rest of the page does not carry them (the tiles show their reserved heights meanwhile). The
  **competing-risk tile**: CIF-A (progression; death without documented progression competing)
  or CIF-B (death of one cause, chosen with a second switch; deaths of other causes competing;
  `cif` in the address, one history entry per choice), the curves per planned arm in the arms'
  colours, line types and markers with the 95% band (on by default, a switch), the y axis' top the
  smallest of 5, 10, 20 … 100% above every estimate and interval end (a cause of a few per cent is
  not flat along the bottom); under it per arm the patients, events of interest, competing events
  and censored, Gray's test stratified by the randomization factors (as the comparison of the
  arms; a status in words, never a bare p = 1 for `negative-statistic`), a notice under 10 events
  of interest (`FEW_EVENTS`: the χ² approximation is unreliable; driven by the group's data, not by
  the cause) and, for "other", what that cause holds. A line under the caption says why this is
  not 1 − Kaplan–Meier. The table view: a row per 3 months (as the KM risk table), per arm the
  estimate from the last row at or before the time, its interval, and the patients at risk from
  the first row at or after it (`cifAt`). The **cut-point tile**: the exploratory label and how
  the data were made (one planted interaction) always shown, for every group; a native range
  input (percentiles 20 to 80, steps of 5, `aria-valuetext` "Percentile 55: 108.1 U/mL", the
  value beside it; 44 px high below 600 px), `cut` in the address, each step replacing the entry.
  The 13 cuts are computed once per group (about 4 ms on the published seed, performance measure
  `cl-cutpoint`), so a step only picks a row. The chart: the hazard ratio and its interval of every
  patient with a value, at or above the cut and below it, on a log axis with the line at 1 and a
  dashed line at the overall ratio; under it a table of the three rows (n with each arm's, events,
  ratio and interval, log-rank p), a side that cannot be compared said in words (`empty`,
  `one-arm`, `no-events`, a fit that cannot be estimated), the difference between the sides
  (z and p, "exploratory, not adjusted", or why it is not computed), and the smaller side's n with
  a warning under 100 patients (`SMALL_SIDE`; not disabled). The table view lists all 13 cuts.
  The percentiles are those of the current group's ITT patients with a value (the ⓘ says so).
- **Tumour genomics** (`analysis/GenomicsSection.tsx`, `genomics.ts`, `genomicsBuild.ts`,
  `Oncoprint.tsx`; data-spec §5.0 ADGF): two tiles drawn from the data in the browser as the
  waterfall (`views/DataTile.tsx`), on this page rather than the Charts page because they are not
  aggregate requests (so not for the dashboard) and they need the page's plain language. They read
  the ADGF rows of the current group's subjects; the denominator is the group's patients with
  panel results (the panel tests randomized patients only: a group of screened patients counts
  its randomized ones and says how many it leaves out; one with none says so). The table views and
  the lollipop's chart are one chunk loaded when the data is there (`cl-oncoprint`,
  `cl-lollipop`: about 1 ms each on the published seed). The **OncoPrint**: a row per gene, the
  most often altered first (ties in panel order), with its share; a column per patient, one panel
  per planned arm (ADGF `TRTP`), each as wide as its share of the patients, the columns sorted gene
  by gene in the row order (altered first: amplification, truncating, missense; then the patient
  id). Inline SVG, not ECharts: per panel a background bar per gene and one path per gene and
  class (at most 27), so 467 patients are a few dozen elements and the colours are the tokens'
  CSS variables (no redraw on a theme change). The class is colour and shape: an amplification
  fills the cell, a truncating change its lower half, a missense change a band across its middle
  (the legend draws the same glyphs). A column is at least 1.5 px wide (narrower, the panels
  scroll sideways with the gene names held, and a line over the chart says what is further right,
  naming the arm) and at most 24 px. A pointer over a column or the
  arrow keys on the focusable layer (across both arms; Page Up / Down by ten, Home / End, Esc)
  pick a patient; the reading under the chart lists their alterations, read out 600 ms after the
  last move. Only a key scrolls, and only the box sideways (its `scrollLeft`): a pointer never
  moves the page. Its table view: per gene, any alteration and each class some patient has, "n (%)"
  per arm and in total. The **lollipop**: one gene (`gene`; the eight with protein changes:
  ERBB2's alterations are amplifications, with no position), a stick per codon (ADGF `AAPOS`) as
  tall as the patients with a change there, the changes of one codon counted together (KRAS 12:
  G12D, V, A, C); the head is the class of most of them by colour and shape (circle missense,
  diamond truncating; an HTML legend with the same shapes); the x axis is the reference protein,
  1 to its length, ticked at whole steps and at the length (`lengthTicks`: a step within 8% of the
  length is left out) (`genomics.ts` `PROTEIN_LENGTH`, checked against `spec/sdtm.json` `panel` by a
  unit test, so the page does not load the spec). Up to three codons are named with every change
  there (`p.G12D/V/A/C`): the most patients first, each with at least half the patients of the
  tallest stick, none within 6% of the protein of a named one (a quarter below 600 px). "By arm"
  draws KVR-3318 above the axis and control below it on one scale (the box is unchecked and
  disabled for a group of one arm). Its table view lists every change with its codon, class and
  patients per arm. A gene no patient of the group has a change in is a sentence. Protein changes
  are written in this demo's one-letter form (data-spec F20: not full HGVS), explained in the ⓘ,
  in the caption and in plain language; the classes, the codon and the protein change are term
  explanations (`term.missense`, `truncating`, `amplification`, `codon`, `protein_change`, keys of
  data-spec §8), and the class names carry the site's short explanation (as the data page's value
  labels).
- **Data maturity** (`analysis/ReplaySection.tsx`, `replay.ts`, `replayBuild.ts`; the frames of
  `data/replay.ts`, `src/pipeline/replay.ts`): one tile drawn from the data in the browser
  (`views/DataTile.tsx`), in a section of its own at the end of the page, so no tile above moves.
  A frame is the published synthetic data cut back to one of the seven cut-offs of
  `spec/adam.json` `replay.cutoffs` (quarterly, 5 June 2023 to the published 5 December 2024; a
  copy in `replay.ts` `REPLAY_DATES`, checked against the specification by a unit test, so the page
  does not load it) and run through the same SDTM and ADaM steps: ADSL of the patients randomized
  by then and ADTTE. Each frame is indexed as the published data are (`prepare`, once per frame)
  and runs the page's own `km` (by planned arm) and stratified `tte` requests with the current
  group, so the last frame gives exactly the numbers of the Kaplan-Meier and comparison tiles
  (unit test for PFS and OS and groups of every population; e2e against the tiles). The group's
  conditions are evaluated on each frame's own data (a patient randomized later is not in an
  earlier frame; a flag is the one known then; a SCREENED group counts its randomized patients).
  A group that reads data a frame does not hold (a field of another dataset, a field derived from
  one, an `exists` on one: responses, adverse events, the panel, …) is not run: the engine would
  read those data as empty, so the tile names the fields instead (`outsideFields`). The tile: the
  endpoint (PFS / OS, `rep`), a stepper (a native range, 0 … 6, whose value text is the date and
  "k of 7"; a button each way; each step replaces the address entry, `rcut`; a button's step is
  read out by the page's live region, the slider's by its own value text, and the date shown is
  plain text, not an `<output>`, which is a live region read at every step of Play),
  Play / Pause where the reader allows motion (a frame every 1.6 s, from the first when at the
  last, stopping at the last and on any step by hand; its start, pause and end are read out, not
  each cut-off; under `prefers-reduced-motion` there is no
  Play, and nothing moves: the charts never animate); the curves on the x axis of the published
  data in every frame (the curves grow to the right), per arm the patients, events and median and
  the stratified hazard ratio with its interval and p; then the ratio and its interval at every
  cut-off computed so far, the frame shown larger, on a log axis fixed at 1/8 … 8 for every frame
  and group (named "log scale"; an interval beyond it is cut with an arrow, an estimate beyond it
  has no square), or a sentence when no cut-off computed has a ratio (a group of one arm). The ⓘ
  gives the group's size in the frame shown. A group the engine cannot evaluate says so. The table view lists
  the seven cut-offs (a frame not yet here says so). Under the caption a notice says that only
  the last step is the published data, that the others are not checked by the conformance rules
  and that adverse events are not replayed; a disclosure lists the five ways a step differs from
  data collected up to that date (adverse events, lost to follow-up, new treatments, screening,
  checks). **The frames** come from a Web Worker of their own
  (`data/replay.worker.ts`, created by `data/replay.ts` when the tile comes within a screen of the
  viewport and the published data are there; never the data worker of `store.ts`): the frame
  shown first, then the others one at a time when the page is idle (nearest first), each kept for
  the page load; the worker is closed once the seven are here or when the page goes away (the
  frames received stay for a later visit). A failure or a request unanswered for 60 s keeps the
  frames received (the frame shown stays drawn) and offers "Try again", which starts a new worker;
  only a frame that never arrived is the tile's error. Measures: `cl-replay-first` (the worker's start to its
  first frame, which includes generating the data), `cl-replay-frame` (each request),
  `cl-replay-all`, `cl-replay-run` (indexing a frame and its two requests on the main thread).
- New tiles have no "Add to dashboard": the dashboard keeps aggregate requests only (v1).
- `scripts/reference/page_reference.py` recomputes the numbers of this page's default group (all
  ITT patients) with lifelines, statsmodels and scipy: the CONSORT boxes and reasons, every cell
  and test of Table 1, the curves of PFS, OS and DoR by arm, sex and ECOG (n, events, medians,
  at risk, S(t)), the comparison of the three endpoints (stratified and unstratified) and every
  forest row of the three. Other groups and other fields of the curves are not recomputed there.
  `scripts/tests/engine-page-reference.test.ts` compares the engine (an exact count of items) and
  `e2e/analysis-tte.spec.ts` the page's text. The safety section has its own reference,
  `scripts/reference/safety_reference.py` (six groups, every event and treatment-related), compared
  by `scripts/tests/safety-reference.test.ts` (engine and model) and `e2e/analysis-safety.spec.ts`
  (what the page shows, and the drawn bars).

## Explore page (`explore/`)

The page builds a group with conditions, shows its size while it is edited, applies it to the
whole site and keeps named groups. Its code is in modules only this page imports (the draft, the
builder, the saved list, the dialog); the shell only gained the link of the strip's group badge,
and neither the navigation nor that link prefetches the page (its code is not part of the other
pages' downloads). With no condition the conditions card shows an example under "No condition"
with the example's button ("Start from an example", the same as the count card's; D71 C-3). From
1024 px the count card's big number is on a line of its own in every language (D71 C-2).

**Three things.**

| Name          | Where                                  | What                                                                                                                                                                              |
| ------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Current group | `cl-group` (`data/group.ts`)           | What every page counts. The page writes it only on Apply, Use (a saved group) and "Restore the default group".                                                                    |
| Draft         | memory (`explore/store.ts`)            | The group being edited; may be incomplete. None until the first edit: the page then shows the current group and follows it. Kept across pages and languages, not across a reload. |
| Saved groups  | `cl-saved-groups` (`explore/saved.ts`) | `{ "version": 1, "groups": [{ "id", "name", "group" }] }`, at most 50.                                                                                                            |

"Which saved group is this" and "unapplied changes" are worked out from canonical forms
(`canonicalize`), never stored: the draft's form equal to a saved group's shows its name; unequal
to the current group's shows "Unapplied changes". A saved group equal to the current group is
marked "In use". The same conditions are never saved twice (save and update refuse with the
name of the saved group that has them).

**Transitions** (after each action: current group / draft / saved groups; each row has an
end-to-end test in `e2e/explore.spec.ts`).

| Action                                                         | Current group                                                                                                                                                                                                                                                                                 | Draft                                                                                  | Saved groups                    |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------- |
| Change a condition                                             | unchanged                                                                                                                                                                                                                                                                                     | the edited group ("Unapplied changes")                                                 | unchanged                       |
| Apply (valid draft only; a group of 0 patients can be applied) | = draft                                                                                                                                                                                                                                                                                       | kept, now equal to it                                                                  | unchanged                       |
| Discard changes                                                | unchanged                                                                                                                                                                                                                                                                                     | none (= current group)                                                                 | unchanged                       |
| Restore the default group                                      | default (ITT, no condition)                                                                                                                                                                                                                                                                   | none (= current group)                                                                 | unchanged                       |
| Start from an example                                          | unchanged                                                                                                                                                                                                                                                                                     | the example (RAS wild-type, left-sided primary), not applied                           | unchanged                       |
| Save as a new group (valid draft, a name)                      | unchanged                                                                                                                                                                                                                                                                                     | unchanged (now shows the name)                                                         | + 1 at the end                  |
| Update a saved group with the draft                            | unchanged                                                                                                                                                                                                                                                                                     | unchanged                                                                              | that group's conditions = draft |
| Use a saved group                                              | = saved group                                                                                                                                                                                                                                                                                 | none (= current group)                                                                 | unchanged                       |
| Rename (in place; Enter keeps, Escape cancels)                 | unchanged                                                                                                                                                                                                                                                                                     | unchanged                                                                              | name changed                    |
| Delete (after a modal confirmation)                            | unchanged                                                                                                                                                                                                                                                                                     | unchanged                                                                              | − 1                             |
| The data page (or the console) writes the current group        | the new group                                                                                                                                                                                                                                                                                 | none if the draft equalled the old current group, else kept (then "Unapplied changes") | unchanged                       |
| Reload                                                         | as stored                                                                                                                                                                                                                                                                                     | none (= current group)                                                                 | read again                      |
| Switch language                                                | unchanged                                                                                                                                                                                                                                                                                     | kept                                                                                   | unchanged                       |
| Another tab writes the saved groups                            | unchanged                                                                                                                                                                                                                                                                                     | unchanged                                                                              | read again (`storage` event)    |
| Another tab writes the current group                           | the explore page reads it again: at once while it is open (`storage` event of `cl-group`), and when it is opened (from the navigation) with a stored group that differs from this tab's; the strip's badge follows. Every other page: unchanged until a reload. Code of the explore page only | none if it equalled the old current group, else kept ("Unapplied changes")             | unchanged                       |

**Builder.** Any valid group opens, whatever its root (`and`, `or`, `not`, `exists`, a single
condition): the draft (`draft.ts`) mirrors the JSON node for node, values as written, with a key
per node that is never written; a valid group loaded and not edited has the same canonical form
(tested on 2,000 seeded random groups). A block (`and` / `or`) has a switch "all / any", its
conditions, and "Add condition", "Add condition group", "Exclude (not)" and "Has records
(exists)"; an `exists` asks for the dataset (ADTTE, ADRS, ADTR, ADAE) and a minimum number of
records. The builder offers nothing the engine rejects: the operators of the field's kind
(`docs/request-protocol.md` §1.3), no missing-value test on a flag that writes "no" as null,
record fields only inside an `exists` of their dataset, no `exists` inside another, a field
picker (searchable by label and name; "Common" first: the V17 minimum of `docs/data-spec.md`)
showing only the fields allowed where the condition is. Values: a checklist of the field's
values (categories, ordinals); a typed list for the open identifiers (`USUBJID`, `SUBJID`,
`SITEID`, suggestions from the data, at most 1,000); two ends of a range (ordinals: lists;
numbers with their unit and dates `YYYY-MM-DD`: text boxes); one number (less / greater than);
yes / no. At 12 levels or 500 conditions the add buttons are disabled and say why. Under a
`not`: "Includes the patients with no value for it" (a comparison on a missing value is false,
`not` is the complement). The ends of a range say that they are included ("From (inclusive)",
"To (inclusive)"; `between` is closed), as does the group sentence ("65 to 80 (inclusive)").
"Exclude (not)", "Has records (exists)" and a row's "Exclude" have a hint in plain words on hover
and focus. In "Common" the primary tumour's side comes right before its site, after ECOG, so both
are in the list's first screen.

**Removing** a condition (×) leaves a line in its place, as tall as the row was (a removed group
of conditions: at most 160 px), "Condition removed. Undo", until the next edit: the rows below do
not move up under the pointer, so a second click there does not remove the next one. After a
click the focus is on that Undo (the page does not scroll); after Enter or Space it goes on to
"Add condition", as before. The removal is said once in a status region; the Undo button's name
is "Undo removing the condition". Apply, Discard, a change of the current group and leaving the
page end the line (its Undo would no longer undo the last edit).

What the buttons make: blocks, conditions, `not` around a condition or a block, `exists` (inside a
block) over a block, and `not` around an `exists` ("Exclude" on a record condition). Shapes that
other groups may have but the buttons do not make (a root that is a `not`, an `exists` or a single
condition; an `exists` whose `where` is a single condition) open, show and can be edited as they
are; there is no button that makes them.

**Names.** A field and its categorical values are shown by their names in the reader's language,
from the dictionary (`fields.*`, `values.*`; `components/useFieldNames.ts`, Step 21 U1): the
field button, the list (each field's name, and as a second line its ADaM label, without a
trailing " (N)", and variable; the search matches all three), the checklists and the ordinal
lists, the inputs' accessible names (`Sex (SEX)`). Where the dictionary has no name the ADaM label
(a derived field: the registry's label; checked for all 107 fields) or the value as stored is
shown. What is stored, saved and sent to the engine stays the codes (`data-value` of a box). The
interface text (buttons, hints, errors, help) is in the three languages. The Charts page's
builder names its fields the same way (field lists, summary field); the group's words
(`group/describe.ts`: the Data page's tags, the filters' notes, the Analysis page's CONSORT
boxes) use the same names for fields and values, the variable kept in brackets (`性别 (SEX)：女`;
a field's running-text name where the dictionary has one, `原发肿瘤左右侧 (PRIMSIDE)`), a flag as
"Yes (Y)" / "No (N)", and a span of adjacent ordinal values by the names at both ends (`ECOG
0–ECOG 1`).

**Counts.** On every change, on the main thread, with the engine's `evaluate`: "All N → This
group M" (N: the population), and beside every condition the patients of the population who
meet that condition on its own (`nodes[].subjects`; an `exists` and the conditions inside it also
give their records). The help popover says that this is not what is left after the conditions
above. An incomplete draft shows "The conditions are not complete yet" and no count. The count is
read out (`aria-live="polite"`) 600 ms after the editing stops. Until the data is there (it is
generated in the browser), the card and every condition say "Loading", never 0 or an old number,
and Apply, Save and Update are off; if the data fails (the worker cannot load, or does not start
within the 20 s of the data layer's watchdog), the page shows the data error panel of every page
(with "Reload the page"), the card says the data could not be loaded and the buttons stay off.

**Errors.** Every error of `validate` is placed by its path (`errors.ts`): the longest node path
of the draft names the condition, the rest the input. Shown at the input (DESIGN §6D: border, a
line with ⚠ under it, `aria-invalid`, `aria-describedby`), the codes the builder can cause:
`NODE_SHAPE` (no field chosen), `MISSING_KEY` (no number for less / greater than), `VALUE_TYPE`
(a number or date box with other text), `EMPTY` (no value ticked; a range with neither end),
`DATE_INVALID`, `RANGE_REVERSED`, `AT_LEAST`, `TOO_LARGE` (a list over 1,000). A condition just
added with the add buttons keeps its errors to itself (the card still says the conditions are not
complete) until the reader changes its value or the focus leaves the row (pressing the disabled
Apply does that too); conditions read from a group show theirs at once. Shown once above
the builder, the codes only a stored or hand-made group can carry: `UNREADABLE`, `VERSION`,
`POPULATION`, `UNKNOWN_KEY`, `UNKNOWN_FIELD`, `UNKNOWN_OP`, `OP_KIND`, `VALUE_NOT_ALLOWED`,
`EXISTS_DATASET`, `EXISTS_NESTED`, `FIELD_DATASET`, `RECORD_FIELD`, `TOO_DEEP`, and any of the
first list whose path names no input (`TOO_LARGE` for 500 conditions, say).

**Storage failures** (`savedList.ts`, the cohort's list too; nothing throws, the page always
renders):

- a stored value that is not JSON, of another version or shape: removed, the list is empty, "The
  saved groups could not be read and were cleared";
- an entry that is not valid on its own (a group the engine rejects, a bad or repeated id or name,
  past the 50th): dropped, the others kept, the cleaned list written back, "N saved groups could
  not be read and were removed";
- storage that cannot be read (blocked): saving is off and the page says so from the start;
  storage that can be read but not written (writes blocked, or over the quota,
  `QuotaExceededError`): saving stays on, and a change that is tried fails, the list stays as it
  was and one sentence says so;
- every change reads the stored list first, so a change made in another tab is kept.

Names: white space around them removed, 1 to 80 characters (code points), unique without regard
to case; shown as text, a long word wraps.

**Layout.** From 1360 px: the builder, and a right column of 440 px (408 px from 1024 px) with the
count card (and its other actions below it, as one panel) and the saved groups. Below 1024 px one
column: a compact bar sticks under the header ("This group M · All N", the state in a few words,
Apply; at most 88 px high at 375 px in the three languages), then the other actions (the note of
Apply, discard, restore, example), the builder and the saved groups, which scroll with the page.
The builder comes first in the document, so the keyboard reaches the conditions before Apply.
Nesting is a thin line on the left and an indent (8 px below 1024 px); inputs are at least 200 px
wide. Up to 3 levels every control and count fits in the builder's width at 375, 768 and 1024 px
(the head of a block, the tools of a condition and the add buttons wrap); a deeper group may
scroll sideways inside the builder (never the page), with a scroll bar and a shadow at the edge
that hides content, and the focus scrolls what it reaches into view.

## Data table (`grid/`)

The Data page shows the 44 tables of the three layers (21 CDASH forms, 17 SDTM domains, 6 ADaM
datasets) in one grid, with a subject panel in the right column. The panel's head names its
facts from the dictionary (arm, age, sex, country, the end-of-treatment and end-of-study status
with their reasons, the screen-failure reason), each population by name without its flag's code
("Safety population", D58 ⑧) and, for a randomized patient, the best overall response from the
loaded ADRS rows ("Best overall response: Partial response (PR) · confirmed: Stable disease
(SD)", D58 ⑤); the forms below keep the values as stored. The count line ends
with whose rows the table's total is (`model.ts` `whoseRows`, checked on all 44 tables under two
groups in `scripts/tests/count-line.test.ts`): "from all screened patients, randomized or not"
when the table has records of patients never randomized (ADSL's 591 against the current group's
467); "in all, including patients outside the current group" when it has records of patients
outside the group; "in all, none of them a patient's record" when no record is a patient's
(RELREC); else just "in all" (under the default group, every randomized patient, a table of
randomized patients only). A selected subject outside the current group is said in the same
line ("subject 123-0018 (not in the current group)").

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
  - **Sort** (one column; a header click cycles first direction, the other one, dataset order;
    the first direction is descending for a measurement number such as AGE or AVAL in ADTTE, and
    ascending for everything else: text, dates, keys, flags, codes such as PARAMN or AGEGR1N,
    sequences, study days and visit numbers; `model.ts` `firstSortDir`, D58 ⑦): numbers
    by value, then strings by Unicode code point (the engine's `compareValues`), missing values
    last in both directions, stable. No locale or time zone is involved. A CDASH date
    (`DD-MON-YYYY`, or `UN-MON-YYYY` when the day is unknown) sorts as the ISO text it stands for
    (`YYYY-MM-DD`, `YYYY-MM`), so dates sort in time order and an unknown day comes before the
    known days of its month; any other spelling is an error. A visit name (a VISIT or AVISIT
    column, in every layer) sorts by its SDTM visit number (`model.ts` `visitOrder`, from SV), so
    CYCLE 2 comes before CYCLE 10. The cell, the copy and the CSV keep the date and the name as
    written.
  - **Groups** (one column): the registry's values in its order (flags `Y`, `N`), then other
    values in value order (CDASH dates in time order and visits in visit order, as they sort; the
    group shows the value as written), missing last. Each group has its rows, its distinct subjects and, for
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
- **Names** (`names.ts`): in "Labels" mode a registered column is headed by its field's name in
  the reader's language, with its unit (`fields.*`; `年龄（岁）`), and its categorical cells,
  group lines and filter options show the values' names (`values.*`; `女`, `对照组`). A flag's
  `Y` / `N` reads as the Explore page writes it ("Yes (Y)", `是（Y）`); `ARM` / `ACTARM` take the
  names of `TRT01P` / `TRT01A` (the same stored text); a BDS table's `PARAM` takes the name of its
  row's `PARAMCD`; `AETERM` stays the text as reported. An ADaM column outside the registry
  (`STUDYID`, `AGEU`, the numeric codes, `SRCSEQ` …) is named from `grid.adamColumns`; a CDASH or
  SDTM column keeps its CDISC label. A value without a name (numbers, dates, identifiers) is shown as
  stored. "Variable names" mode shows the variables and the stored values. The copy (Ctrl / Cmd +
  C) copies the stored values in either mode, the codes of the CSV, not the names on the screen;
  the grid's keyboard help says so. The CSV, the cells' `data-v`, the filters' conditions, the
  column menu's "About" (the CDISC label) and the Inspector keep the codes too. Widths are
  estimated from the text shown, a wide (CJK) character counting as about two.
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
    header in label mode is the field's name (else the ADSL label) and a small "from ADSL" mark; in name mode, and in the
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
  dataset order, except that ADRS shows AVALC and AVAL right after PARAM, so the results are on
  the first screen (`columnState.ts` `defaultOrder`, D58 ⑤). The key cannot be hidden or moved;
  it is pinned on the left, except on screens narrower than 640px, where it scrolls with the
  table. `aria-colindex` and Home / End follow the display order. The CSV writes the shown
  columns in the dataset's order (the key first, joined columns last) until the reader moves a
  column; from then on it follows the screen (`csvColumns`). While a table is grouped, a quantity
  column is at least as wide as its longest group mean and n.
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

## Timeline (`timeline/`)

The ADaM ADSL tab of the Data page has a second view, a swimmer plot: one lane per randomized
subject. A switch "Table | Timeline" comes first in the tool bar of that tab only.

- **Model** (`model.ts`, pure; nothing from `grid/`, no dictionary). A lane reads ADaM only: one
  ADSL row and the subject's ADRS OVR records; the panel's visit ticks (`visitTicks`) read the
  subject's SDTM SV records. A subject without `RANDDT` has no lane. Day 1 is `RANDDT`; day N is
  the date − `RANDDT` + 1, as ADTTE `AVAL` (`ADY`, `--DY` and `SVSTDY` count from the first dose
  and are not used). Dates are whole days; their ISO text is written from the day number in UTC,
  so no time zone changes a date.
  - The lane ends at `DTHDT` (death) or, without one, at `LSTALVDT` (last known alive).
  - Bars: the study treatment, `TRTSDT` to `TRTEDT`, open when `EOTSTT = ONGOING` (still on
    treatment at the data cut-off), none for a subject never treated; lines 2 and 3,
    `SUBLnSDT` to `SUBLnEDT` with the class `SUBLnC`. A line without an end date is open and
    runs to the lane's end, or ends on its own first day when it starts after the lane's end.
    `LSTALVDT` does not use the therapy dates (docs/data-spec.md §5.0), so in the published data
    29 subjects, all alive, have a line that starts or ends after their last known alive day:
    the bars keep their recorded dates and run past the end mark.
  - Marks: the first progression, the earliest OVR record with `AVALC = PD` (a fact of the
    records, drawn also when PFS is censored: it is not the PFS event), and the end mark.
  - Bars never overlap (line 2 starts after the study treatment ends, line 3 after line 2); the
    tests of `scripts/tests/timeline-lanes.test.ts` fail if they ever do.
- **Scale** (`scale.ts`): a domain of days onto a width in pixels, linear, not clamped. Ticks
  every 1, 3, 6 or 12 months (the finest whose ticks are at least 56 px apart; 12 when none is),
  labelled in months (a month is 30.4375 days; month 0 is day 1). The list's domain is day 1 to
  the last day any lane of the whole of ADSL reaches (797), so lanes keep their place when the
  group changes.
- **Drawing** (`geometry.ts`, `Lane.tsx`): rows are 32 px, the data table's row height.
  - A bar runs from the x of its first day to the x of its last day, at least 2 px wide. An open
    bar ends in a 7 px arrow whose tip is that x, after at least 14 px of body (so at least 21 px
    wide: even a one-day open bar shows its fill, colour, outline or hatch).
  - The first progression is a diamond centred on its day in the upper half of the lane; the end
    mark (a cross for death, an open square for last known alive) starts at its day and is drawn
    to the right, so both stay visible on the same day. The follow-up line runs from day 1 to
    the end mark, not to a bar past it.
  - The plot runs from `PAD_LEFT` to the width less `PAD_RIGHT`: 8 and 23 px in the list, 15
    and 23 px in the panel. 23 px is the widest part that can start on the domain's last day (an
    open bar, 21 px, and its stroke); 15 px is half a response label. So every part is drawn
    inside its own SVG; `scripts/tests/timeline-lanes.test.ts` checks it for every lane, in the
    list at 480, 760 and 1140 px and in the panel at 303, 320 and 400 px.
  - The study treatment takes its arm's colour (the row head repeats the arm's marker,
    `components/ArmMarker.tsx`, so the arm is never told by colour alone); lines 2 and 3 are
    neutral outlines, line 3 with a 45° hatch; marks are ink. No response colour is used as a
    fill.
- **DOM**: every bar and mark has `data-kind` (`trt`, `line2`, `line3`, `pd`, `death`,
  `alive`; the panel adds `response` and `visit`), `data-start` and `data-end` (ISO; equal for
  a mark), `data-open` (`true` / `false`), `data-value` (the arm, the class, the visit of the
  first progression, the cause of death, the response's value, the visit's `VISITNUM`),
  `data-day-start` / `data-day-end`, `data-anchor` (`start`: its left edge is the x of its day;
  `center`: its centre is) and `data-x`. Each lane's SVG has `data-d0`, `data-d1`, `data-x0`,
  `data-x1`: x(d) = x0 + (d − d0) / (d1 − d0) × (x1 − x0). A lane is a `role=option` with
  `data-subject`.
- **Loading** (`load.tsx`, part of the data page's own code). The list's code (`TimelineView.tsx`)
  is loaded when the view is first shown, or earlier, quietly, as soon as the pointer or the focus
  reaches the switch; never with the table view. The panel's section (`PanelTimeline.tsx`) is
  loaded when a randomized subject's panel first opens. Neither goes through Suspense, whose
  reveal of the content waits about 300 ms after its fallback.
  - While the code is on its way: a block, `aria-busy`, as tall as the list (in the panel, an
    estimate from the rows the page already has, `estimate.ts`: the axis, the three lanes and
    the table's first 12 rows; it does not count wrapped lines, so the visits below can still
    move, by up to about 60 px in the subjects measured). Over it, outside the busy block, the
    sentence "Loading the timeline…" (`role=status`) is read out at once and shown after 400 ms
    (a quick load does not flash it).
  - A failed load is not kept: the next request (a retry, another click, another hover) imports
    again. A prefetch that fails says nothing. A load the page waits for (the view, an address
    with `view=timeline`, the panel's section) shows its failure in place of the block: one
    sentence (`role=alert`, "The timeline could not be loaded. Check the connection and try
    again.") and "Try again"; the switches and the rest of the panel work as usual. After a
    successful retry the focus goes to the list (or to the section's heading in the panel); a
    first load takes no focus.
  - A load that has neither arrived nor failed after 15 s (`LOAD_TIMEOUT_MS`; a chunk served
    empty never settles) counts as failed. The runtime never asks for that chunk again, so the
    sentence then says to reload the page ("The timeline did not arrive. Reload the page to try
    again.") and the button reloads it; later requests fail at once, unless the code does arrive
    late, which is then used. The end-to-end tests shorten the wait through
    `window.__cancerlensLoadTimeout`, which only they set.
- **List** (`TimelineView.tsx`):
  - The lanes of the randomized subjects of the rows' scope (current group or all records). The
    count line gives how many, and, after a " · ", how many subjects of the scope are not
    randomized (no lane).
  - Order: subject id (default), longest study treatment first or longest follow-up first, ties
    by id; kept in memory only.
  - The legend is above the list: the study treatment once per arm (the row head's marker, a bar
    in the arm's colour and the arm's name as `TRT01P` writes it, the experimental arm first),
    then the other parts. The axis row is sticky on top and the row head (arm marker and id;
    below 640 px the site and subject number, the full id in its title) on the left. The lane
    area is at least 480 px wide and the list scrolls sideways inside, never the page. Rows are
    virtualized.
  - The table's tools (labels / names, group by, columns, CSV) are not shown; the rows switch
    and the group's conditions are.
- **Subject**: in the timeline a selected subject does not filter the lanes. Their lane is marked
  (`aria-current`) and scrolled into view, and the panel opens as in the table; a click on a
  lane's id selects that subject. The rows switch stays on while a subject is selected.
- **Keys**: the list is one tab stop (`aria-activedescendant`); arrows up and down, Page Up /
  Down, Home and End move the current lane, Enter opens its subject, Escape closes the panel.
  Each lane's label lists its parts in words; after a key the same text is shown beside the
  current lane, as the hover text is beside the pointer. An open bar says "still on treatment
  (still going on) at the data cut-off" there and in the panel's table.
- **Address**: `view=timeline` on `layer=adam&table=ADSL`; any other value, or the parameter on
  any other table, is the table view, and `writeState` writes `view` only for the timeline.
  Another tab or layer, or `var=`, opens the table view. As with every other parameter, an
  address opened with an unknown value is shown as the default and is not rewritten.
- **Subject panel** (`PanelTimeline.tsx`, loaded as above): a section "Timeline" first in the
  panel's body, for randomized subjects only (others: one sentence). One axis, from the earlier
  of day 1 and the first dated visit (screening comes before randomization, so the axis can
  start before month 0) to the last day anything of the subject reaches, and at least to day 92
  (3 months, `model.ts` `panelDomain`), so a short follow-up looks short. Three lanes:
  1. treatment and events: the list's lane (same model, same drawing);
  2. response assessments: every OVR record at `ADT`, as its value in text (`CR`, `PR`, `SD`,
     `PD`, `NE`, 14 px) in a thin outlined box, never a response colour; a label that would
     touch the one before it goes to the next row (as many rows as needed; the densest subject,
     11 records, needs 2 even in the narrowest panel);
  3. visits: a tick per SV record with `SVOCCUR = Y` and a date, at `SVSTDTC` − `RANDDT` + 1;
     visits not held and contacts that are not visits have no tick. The ticks are one tab stop
     named "Visits on the timeline" (arrows, Home, End); a click or Enter opens the visit's
     block below, brings it into view and gives its heading the focus. Each tick's click area
     reaches half way to its neighbours (at most 5 px each side), so the tick nearest the
     pointer is the one hit and hovered; of ticks on the same day the first takes the area.

  The lanes fit the panel's width (no sideways scroll).

- **Event table** of the panel: every item drawn, by date (the item with its details under it,
  ISO date, day), the same content in text, each row with the item's `data-*`. Each row starts
  with the item's sample as drawn (the bar in its arm's colour, outline or hatch, the arrow when
  it is open, the marks, the visit tick), so the table is also the panel's legend. A response's
  sample is its boxed value, read out as the value; its details give only the visit. A visit's
  name is a button that opens the visit as its tick does: the way in for ticks too close
  together to point at. Every visit is named from the dictionary (`timeline/describe.ts` `visitName`: the
  scans by `values.ADRS_AVISIT`, `第 8 周肿瘤评估`, the other visits of the schedule by
  `values.SV_VISIT`, `第 3 周期第 1 天`), in the table, the ticks' labels and titles and the
  headings of the visit blocks below; a visit with no name there would be shown as stored.
  A visit name never breaks inside a word (from 300 px of panel down it may break between its
  words; the dictionaries keep a number with its word: `Survival follow-up 1`, `1 日目`); the
  date and the day columns are as narrow as the panel needs (`timeline/estimate.ts`
  `tableLayout`: a range of days on one line from 310 px, of dates on two from 330 and one from
  440). The block shown while the panel's code loads is as tall as the table will be: the same
  rows and words, laid out and measured the same way (`panelHeight`). The first 12 rows are shown; a button shows them all.
- **Not drawn**: adverse events and tumour measurements (ADAE, ADTR) in the panel; every
  response assessment in the list; the PFS event or censoring date (PFS is derived: the
  analysis page).
