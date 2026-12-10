# src/i18n

Locale config (`routing.ts`, `request.ts`) and the dictionaries `en.json`, `ja.json`, `zh.json`.
Leaf layer: it imports no other `src/` layer. All three dictionaries must have exactly the same
keys and no empty values; `scripts/verify-i18n-keys.ts` enforces that.

Which parts of the dictionary reach the browser (`scopes.ts`, D49): the layout sends what the
shell and the inspector drawer read (`SHELL_MESSAGES`); each page sends, in a provider of its own
(`src/app/[locale]/scoped.tsx`), what its components read (`PAGE_MESSAGES`), down to parts of a
namespace such as `grid.groupBar`. `scopes.test.ts` walks each page's imports and requires each
list to be exactly the namespaces its components name in `useTranslations` / `requireNamespaces`.
A key rendered without its part is also a console error, which fails the end-to-end tests
(`e2e/messages.spec.ts` walks every page, language and panel).

Language detection on the root page (`detect.ts`): a saved choice (`localStorage` `cl-lang`; an
invalid value is removed), then the browser's languages in order, first `en*` / `ja*` / `zh*` wins,
else English. The site has Simplified Chinese only, so `zh-TW` / `zh-Hant` also open the `/zh/`
pages for now.
