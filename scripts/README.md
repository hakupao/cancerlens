# scripts

Build-time and verification scripts, run with Node's built-in TypeScript support
(`node scripts/<name>.ts`). `lib/` holds the pure functions that the unit tests cover.

- `scan-denylist.mjs`: blocks commits that contain private-list terms
- `verify-i18n-keys.ts`: en/ja/zh dictionaries have identical keys and no empty values
- `verify-spec-data-only.ts`: `spec/` holds only `.json` data (and `.md` notes), no code
- `lib/pipeline-lint.ts`: ESLint rules for `src/pipeline/**` (first line of defence, run by `pnpm lint`)
- `lib/determinism-trap.ts`: runtime trap (`assertDeterministicModule`) that makes clock and random sources throw; the final
  guarantee that `src/pipeline` is deterministic (see `src/pipeline/README.md`)
