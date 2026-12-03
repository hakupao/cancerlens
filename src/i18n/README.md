# src/i18n

Locale config (`routing.ts`, `request.ts`) and the dictionaries `en.json`, `ja.json`, `zh.json`.
Leaf layer: it imports no other `src/` layer. All three dictionaries must have exactly the same
keys and no empty values; `scripts/verify-i18n-keys.ts` enforces that.

Which namespaces reach the browser (`scopes.ts`, D49): a namespace that only one page uses
(`home` and `hashes`: the overview; `plain`: the analysis page; `pipeline`: the pipeline page) is
sent only with that page (`src/app/[locale]/scoped.tsx`); every other namespace is shared and sent
by the layout. A key rendered without its namespace is a console error, which fails the
end-to-end tests (`e2e/messages.spec.ts` walks every page, language and panel).

Language detection on the root page (`detect.ts`): a saved choice (`localStorage` `cl-lang`; an
invalid value is removed), then the browser's languages in order, first `en*` / `ja*` / `zh*` wins,
else English. The site has Simplified Chinese only, so `zh-TW` / `zh-Hant` also open the `/zh/`
pages for now.
