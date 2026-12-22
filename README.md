# CancerLens

**Cancer data, from raw records to interactive dashboards.**
癌症数据：从原始记录到交互式看板 ・ がんデータを、生データから対話型ダッシュボードへ

[![Live site](https://img.shields.io/badge/live-cancerlens.bojiang.org-c2571a)](https://cancerlens.bojiang.org)
[![Data: synthetic](https://img.shields.io/badge/data-100%25%20synthetic-4d4d4d)](#what-is-on-the-site)
[![Languages: en · ja · zh](https://img.shields.io/badge/languages-en%20%C2%B7%20ja%20%C2%B7%20zh-4d4d4d)](https://cancerlens.bojiang.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-4d4d4d)](LICENSE)

**Live site: <https://cancerlens.bojiang.org>**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.webp">
  <img src="docs/images/overview-light.webp" alt="The CancerLens overview page: Kaplan–Meier curves of progression-free survival for the two treatment arms, next to the key results with the hazard ratio 0.73">
</picture>

CancerLens is a portfolio project that walks through the full path of a clinical data product:
generating the records of a trial, mapping them through the CDISC standards, aggregating them,
turning them into charts, and composing those charts into a dashboard.

> **All patient data is synthetic.** It is produced by a seeded generator, so every number on every
> page can be regenerated exactly. No real patient, study, hospital, investigator or sponsor appears anywhere.

The study is **ORVANTA-301**, a fictional phase III randomized trial in metastatic colorectal cancer:
the fictional agent KVR-3318 added to chemotherapy and a biologic, against chemotherapy and a
biologic alone. Next to it, **OSKELAN-RW** is a fictional real-world cohort of 2,600 patients with
advanced lung, breast, prostate or kidney cancer, as two fictional hospital systems would record
them. The site is available in English, Chinese and Japanese.

## What is on the site

| Page              | What it shows                                                                                                                                                                                                                                                    |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview          | Key results per treatment arm, baseline characteristics and safety at a glance                                                                                                                                                                                   |
| Data              | The study data as tables, from the case report forms (CDASH) to the analysis datasets (ADaM), with a timeline view per patient                                                                                                                                   |
| Explore           | Pick out a group of patients with conditions; every data page then shows only that group                                                                                                                                                                         |
| Charts            | Charts of the study population, treatment and outcomes                                                                                                                                                                                                           |
| Analysis          | Patient flow (CONSORT), baseline table, Kaplan–Meier survival, subgroup forest plots, response and adverse events; competing risks, a cut-point analysis of a fictional marker, tumour genomics (OncoPrint, lollipop plot) and a replay of earlier data cut-offs |
| Dashboard         | Your own charts of the trial and the cohort in one place, moved and resized freely, kept in the browser                                                                                                                                                          |
| Pipeline          | How raw records become analysis datasets (CDASH → SDTM → ADaM), the conformance checks on each layer, and two demonstrations: injected dirty data, and the chain rerun with another seed                                                                         |
| Real-world cohort | The OSKELAN-RW cohort: overview and record completeness, patient search with distributions and treatment lines, and real-world endpoints (overall survival, time to next treatment, competing risks)                                                             |

<table>
  <tr>
    <td width="50%"><img src="docs/images/analysis.webp" alt="Analysis page: Kaplan–Meier curves with the number at risk, and the stratified hazard ratio"></td>
    <td width="50%"><img src="docs/images/data.webp" alt="Data page: the ADSL analysis dataset as a table, with a small distribution chart above each column"></td>
  </tr>
  <tr>
    <td>Analysis: survival curves, number at risk and the comparison of the arms</td>
    <td>Data: every layer as a table, each column with its distribution and missing values</td>
  </tr>
  <tr>
    <td><img src="docs/images/pipeline.webp" alt="Pipeline page: CDASH, SDTM and ADaM layers with their record counts, mapping rules and conformance check results"></td>
    <td><img src="docs/images/inspector.webp" alt="Charts page with the Inspector drawer open, showing the JSON request behind the chart"></td>
  </tr>
  <tr>
    <td>Pipeline: CDASH → SDTM → ADaM, with the conformance checks of each layer</td>
    <td>Inspector: the request behind a chart, editable and re-runnable</td>
  </tr>
</table>

An **Inspector** drawer shows, for any chart, the request sent to the data (editable and
re-runnable), the rows that came back, timing, and where each variable comes from.

## How it works

- **Generator** (`src/pipeline`): a seeded program writes CDASH-style collected records. All
  randomness comes from one PRNG; `Date.now` and `Math.random` are banned from the generation path.
- **Mapping and derivation**: SDTM domains are mapped from CDASH, and ADaM datasets (ADSL, ADTTE,
  ADRS, ADTR, ADAE, ADGF) are derived from SDTM, following [`docs/data-spec.md`](docs/data-spec.md).
  Adverse events use a small demo dictionary, not MedDRA.
- **Real-world cohort** (`src/pipeline/rwd`): a separate seeded generator writes the exports of two
  hospital systems, mapped to an OMOP-style model and to analysis datasets, following
  [`docs/rwd-data-spec.md`](docs/rwd-data-spec.md).
- **Aggregation engine** (`src/engine`): a JSON request protocol
  ([`docs/request-protocol.md`](docs/request-protocol.md)) for counts, distributions, Kaplan–Meier
  estimates, Cox and log-rank comparisons, cumulative incidence with Gray's test and cut-point
  analysis ([`docs/statistical-methods.md`](docs/statistical-methods.md)).
- **Site** (`src/app`, `src/ui`): Next.js static export with ECharts. There is no server: the whole
  chain runs in the browser, and saved groups and dashboards live in `localStorage`.

The trial design and the reasoning behind every number are in [`docs/study-design.md`](docs/study-design.md).

## Repository layout

```text
src/
  pipeline/     seeded generator (CDASH), SDTM mapping, ADaM derivation, conformance checks;
                rwd/ the real-world cohort
  engine/       aggregation engine: request protocol, counts, Kaplan–Meier, Cox, log-rank,
                cumulative incidence, cut-points
  ui/           components of every page (charts, data grid, Inspector, dashboard grid, …)
  app/          Next.js routes under a language prefix (/en, /ja, /zh)
  i18n/         en / ja / zh dictionaries and language detection
spec/           mapping specifications and field registry as JSON; golden fingerprints in spec/golden/
docs/           study design, data specifications (trial and cohort), request protocol,
                statistical methods
scripts/        verification and build scripts; lib/ is unit-tested, tests/ holds the tests,
                reference/ the Python reference values for the statistics
e2e/            Playwright tests of the built site, visual baselines, screenshot scripts
public/fonts/   self-hosted IBM Plex (SIL OFL 1.1)
```

Most folders have a `README.md` describing their files.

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
of `pnpm verify`. It serves `out/` with `e2e/static-server.ts`, a static server without fallbacks
that, as Cloudflare does, applies the rewrites of `public/_redirects` (the not-found page's own
addresses, such as `/404/`, answer 404).

CI runs two jobs on every push, and a push to `main` also deploys the site. One checks types, runs
the unit tests and the golden tests, and builds the site. The other (`pnpm e2e:ci`,
`e2e/ci.config.ts`) opens the built site in browsers: the tests marked `@hash` compare the
fingerprints of both datasets with `spec/golden/` in Chromium, Firefox and WebKit, and the tests
marked `@smoke`, a part of `pnpm e2e`, run in Chromium. Neither job compares images. To run the
browser tests on your machine:

```sh
pnpm exec playwright install chromium firefox webkit   # once, and after a Playwright update
pnpm build && pnpm e2e:ci
```

`node e2e/screenshots.ts <dir>` writes screenshots of the built site; `node e2e/readme-images.ts <dir>`
writes the images used in this README (converted to WebP for `docs/images/`).

`e2e/visual.spec.ts` compares every basic chart form, light and dark, with the images in
`e2e/baselines/`. The baselines are made and compared on one machine's Chrome only: fonts and
anti-aliasing differ between systems, so on another machine regenerate them first. After an
intended visual change, update them with `pnpm e2e --update-snapshots` (images that differ) or
`pnpm e2e --update-snapshots=all` (every image), and look at every image
before committing it.

On every visit the site regenerates the dataset in a Web Worker and shows it first; then the same
worker runs the conformance rules and compares the SHA-256 fingerprint of each layer with
`spec/golden/`. Until that is done the footer says the fingerprints are being checked; the result
is shown on the overview page.
Latin text uses self-hosted IBM Plex Sans and Mono (SIL OFL 1.1, see `public/fonts/README.md`);
Japanese and Chinese use system fonts.

The `hreflang` alternates are absolute URLs on the production origin, `SITE_ORIGIN` in
`src/i18n/site.ts`; change it there (and in `e2e/routes.spec.ts`) if the site moves.

`pnpm deploy:cf` needs a Cloudflare login first (`pnpm exec cf auth login`). A fork should change
`worker.name` in `cloudflare.config.ts` and `SITE_ORIGIN`.

## License

[MIT](LICENSE). The IBM Plex fonts in `public/fonts/` are under the SIL Open Font License 1.1
(see [`public/fonts/README.md`](public/fonts/README.md)).
