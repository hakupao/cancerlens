# CancerLens — contributor notes

CancerLens is a portfolio project: a fictional phase III colorectal cancer trial (ORVANTA-301), with fully
**synthetic** data carried through CDASH → SDTM → ADaM into aggregation, charts and dashboards.
The site and this repository are public. The site is a static export, so all aggregation runs in the browser.

Design documents: [`docs/study-design.md`](docs/study-design.md) and [`docs/data-spec.md`](docs/data-spec.md).

## Rules

1. **Everything committed here must be publishable.** Assume history can never be taken back.
2. **Call it synthetic data**, never "anonymized" or "de-identified". No real patient, study, site,
   investigator or sponsor appears anywhere.
3. **Reproducible by construction.** All randomness comes from the seeded PRNG. `Date.now` and
   `Math.random` must not appear anywhere in the generation path. The data cut-off date is a constant.
4. **No licensed dictionaries.** MedDRA and WHODrug terms are not used. Adverse events use the demo
   dictionary defined in `docs/data-spec.md`.
5. **The content scanner must pass.** The `pre-commit` and `commit-msg` hooks run `scripts/scan-denylist.mjs`.
   After cloning, run `git config core.hooksPath .githooks`. Never use `--no-verify`. If the scanner flags
   something, change the content.
6. **Binary files** (screenshots and similar) cannot be scanned. Inspect them by eye before committing.

## Terms

- **cohort / コホート / 队列** refers only to patient groups defined by the study design. A user-defined
  set of filter conditions is a **group / グループ / 组**.

Maintainers may keep extra local instructions in `CLAUDE.local.md`, which is git-ignored.
