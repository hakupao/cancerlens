# src/app

Next.js App Router. Every page lives under `[locale]/` and is statically generated for
`en`, `ja`, `zh`. Top layer: it may import ui, engine, pipeline and i18n; nothing imports it.

`icon.svg` and `favicon.ico` are generated (`pnpm icon`, `scripts/lib/favicon.ts`): Next.js links
both from every page and copies `favicon.ico` to the root of the export, where browsers ask for it.
