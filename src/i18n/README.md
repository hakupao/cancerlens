# src/i18n

Locale config (`routing.ts`, `request.ts`) and the dictionaries `en.json`, `ja.json`, `zh.json`.
Leaf layer: it imports no other `src/` layer. All three dictionaries must have exactly the same
keys and no empty values; `scripts/verify-i18n-keys.ts` enforces that.

Language detection on the root page (`detect.ts`): a saved choice (`localStorage` `cl-lang`; an
invalid value is removed), then the browser's languages in order, first `en*` / `ja*` / `zh*` wins,
else English. The site has Simplified Chinese only, so `zh-TW` / `zh-Hant` also open the `/zh/`
pages for now.
