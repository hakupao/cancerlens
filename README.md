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
```
