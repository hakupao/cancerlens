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

Colours come only from the tokens in `src/app/globals.css`; `scripts/tests/design-tokens.test.ts`
fails on a literal colour anywhere else under `src/ui` or `src/app`.

Fonts: IBM Plex Sans and IBM Plex Mono for Latin text (`public/fonts/README.md`); Japanese and
Simplified Chinese use the system font stacks set per language in `src/app/globals.css`.

`window.cancerlens.group` is a small console entry point to the current group:
`cancerlens.group.set({ v: 1, population: 'ITT', where: … })` sets it (`docs/request-protocol.md`
§1), `.get()` reads it and `.reset()` clears it. The end-to-end tests use it while the site has no
group editor; it will be removed or turned into a proper debugging entry once the Explore page
can build groups.
