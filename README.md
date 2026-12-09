# CancerLens

**Cancer data, from raw records to interactive dashboards.**
癌症数据：从原始记录到交互式看板 ・ がんデータを、生データから対話型ダッシュボードへ

**Live site: <https://cancerlens.bojiang.workers.dev>**

CancerLens is a portfolio project that walks through the full path of a clinical data product:
generating the records of a trial, mapping them through the CDISC standards, aggregating them,
turning them into charts, and composing those charts into a dashboard.

> **All patient data is synthetic.** It is produced by a seeded generator, so every number on every
> page can be regenerated exactly. No real patient, study, hospital, investigator or sponsor appears anywhere.

The study is **ORVANTA-301**, a fictional phase III randomized trial in metastatic colorectal cancer:
the fictional agent KVR-3318 added to chemotherapy and a biologic, against chemotherapy and a
biologic alone. The site is available in English, Chinese and Japanese.

## What is on the site

| Page      | What it shows                                                                                                                                                                            |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview  | Key results per treatment arm, baseline characteristics and safety at a glance                                                                                                           |
| Data      | The study data as tables, from the case report forms (CDASH) to the analysis datasets (ADaM), with a timeline view per patient                                                           |
| Explore   | Pick out a group of patients with conditions; every data page then shows only that group                                                                                                 |
| Charts    | Charts of the study population, treatment and outcomes                                                                                                                                   |
| Analysis  | Patient flow (CONSORT), baseline table, Kaplan–Meier survival, subgroup forest plots, response and adverse events                                                                        |
| Dashboard | Your own charts in one place, moved and resized freely, kept in the browser                                                                                                              |
| Pipeline  | How raw records become analysis datasets (CDASH → SDTM → ADaM), the conformance checks on each layer, and two demonstrations: injected dirty data, and the chain rerun with another seed |

An **Inspector** drawer shows, for any chart, the request sent to the data (editable and
re-runnable), the rows that came back, timing, and where each variable comes from.

## How it works

- **Generator** (`src/pipeline`): a seeded program writes CDASH-style collected records. All
  randomness comes from one PRNG; `Date.now` and `Math.random` are banned from the generation path.
- **Mapping and derivation**: SDTM domains are mapped from CDASH, and ADaM datasets (ADSL, ADTTE,
  ADRS, ADTR, ADAE) are derived from SDTM, following [`docs/data-spec.md`](docs/data-spec.md).
  Adverse events use a small demo dictionary, not MedDRA.
- **Aggregation engine** (`src/engine`): a JSON request protocol
  ([`docs/request-protocol.md`](docs/request-protocol.md)) for counts, distributions, Kaplan–Meier
  estimates, Cox and log-rank comparisons ([`docs/statistical-methods.md`](docs/statistical-methods.md)).
- **Site** (`src/app`, `src/ui`): Next.js static export with ECharts. There is no server: the whole
  chain runs in the browser, and saved groups and dashboards live in `localStorage`.

The trial design and the reasoning behind every number are in [`docs/study-design.md`](docs/study-design.md).

## How to run

Requires Node 26.x (26.13 or newer) and pnpm 12.x (12.16 or newer), pinned in `package.json`.

```sh
git config core.hooksPath .githooks   # once after cloning: enables the pre-commit scans
pnpm install
pnpm dev       # local dev server
pnpm verify    # typecheck, lint, format, tests, golden determinism (3 time zones), dependency rules, denylist scan, i18n, spec and consistency checks
pnpm build     # static site into out/
pnpm e2e       # build, then end-to-end tests of out/ in headless Google Chrome
pnpm deploy:cf # build, then upload out/ as an assets-only Cloudflare Worker (cloudflare.config.ts)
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

The `hreflang` alternates are absolute URLs on the production origin, `SITE_ORIGIN` in
`src/i18n/site.ts`; change it there (and in `e2e/routes.spec.ts`) if the site moves.

`pnpm deploy:cf` needs a Cloudflare login first (`pnpm exec cf auth login`). A fork should change
`worker.name` in `cloudflare.config.ts` and `SITE_ORIGIN`.

## License

[MIT](LICENSE). The IBM Plex fonts in `public/fonts/` are under the SIL Open Font License 1.1
(see [`public/fonts/README.md`](public/fonts/README.md)).
