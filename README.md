# CancerLens

**Cancer data, from raw records to interactive dashboards.**
癌症数据：从原始记录到交互式看板 ・ がんデータを、生データから対話型ダッシュボードへ

CancerLens is a portfolio project that walks through the full path of a clinical data product:
generating a cohort, aggregating it, turning it into charts, and composing those charts into a dashboard.

> **All patient data is synthetic.** It is produced by a seeded generator, so every number on every
> page can be regenerated exactly. No real patient, study, hospital or investigator appears anywhere.

## Status

Under construction.

### How to run

Requires Node 26.x (26.13 or newer) and pnpm 12.x (12.16 or newer), pinned in `package.json`.

```sh
git config core.hooksPath .githooks   # once after cloning: enables the pre-commit scans
pnpm install
pnpm dev       # local dev server
pnpm verify    # typecheck, lint, format, tests, dependency rules, denylist scan, determinism and i18n checks
pnpm build     # static site into out/
pnpm e2e       # build, then end-to-end tests of out/ in headless Google Chrome
```

`pnpm e2e` needs Google Chrome installed locally (Playwright's `chrome` channel); it is not part
of `pnpm verify`. It serves `out/` with `e2e/static-server.ts`, a static server without rewrites.
`node e2e/screenshots.ts <dir>` writes screenshots of the built site.

`e2e/visual.spec.ts` compares every basic chart form, light and dark, with the images in
`e2e/baselines/`. The baselines are made and compared on one machine's Chrome only: fonts and
anti-aliasing differ between systems, so on another machine regenerate them first. After an
intended visual change, update them with `pnpm e2e --update-snapshots` (images that differ) or
`pnpm e2e --update-snapshots=all` (every image), and look at every image
before committing it.

On every visit the site regenerates the dataset in a Web Worker and compares the SHA-256
fingerprint of each layer with `spec/golden/`; the result is shown on the overview page.
Latin text uses self-hosted IBM Plex Sans and Mono (SIL OFL 1.1, see `public/fonts/README.md`);
Japanese and Chinese use system fonts.

The `hreflang` alternates are root-relative paths for now; they become absolute URLs once the
site has its production domain.
