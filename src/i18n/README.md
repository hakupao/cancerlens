# src/i18n

Locale config (`routing.ts`, `request.ts`) and the dictionaries `en.json`, `ja.json`, `zh.json`.
Leaf layer: it imports no other `src/` layer. All three dictionaries must have exactly the same
keys and no empty values; `scripts/verify-i18n-keys.ts` enforces that.

Which parts of the dictionary reach the browser (`scopes.ts`, D49): the layout sends what the
shell and the inspector drawer read (`SHELL_MESSAGES`); each page sends, in a provider of its own
(`src/app/[locale]/scoped.tsx`), what its components read (`PAGE_MESSAGES`), down to parts of a
namespace such as `grid.groupBar`. `scopes.test.ts` walks each page's imports and requires each
list to be exactly the namespaces its components name in `useTranslations` / `requireNamespaces`.
The walk reads source text, so the code keeps to what it can read: namespaces are string literals
(`useTranslations('shell')`, never a variable); imports are single-quoted and have `from` on the
same statement; a component that calls `useMessages()` lists every namespace it reads in
`requireNamespaces(…, ['…'])`, or, when it hands the messages to a helper, is listed with its
namespaces in `ROOT_READERS` (`scopes.test.ts`). A listed component is checked too: any `'ns.…'`
literal naming another namespace fails, and so does a `t()` whose first argument starts with an
interpolation or is a bare variable. This check reads text, not the syntax tree: it does not see
reads through helpers, `messages['ns']` lookups, computed keys such as `t(k + '.x')` or
`t(obj.key)`, or a translator not named `t`, so keep the reads of listed components to literal
`t('ns.…')` keys. A page may not import a component of `ui/shell` (the layout
renders those); shared constants live in `.ts` modules such as `shell/pages.ts`.
A key rendered without its part is also a console error, which fails the end-to-end tests
(`e2e/messages.spec.ts` walks every page, language and panel, and checks the HTML for a plain
sentence of each part, found by `markers.ts`: 26 characters, 11 in Japanese or Chinese; the parts
that have none are listed in `markers.test.ts`).

Language detection on the root page (`detect.ts`): a saved choice (`localStorage` `cl-lang`; an
invalid value is removed), then the browser's languages in order, first `en*` / `ja*` / `zh*` wins,
else English. The site has Simplified Chinese only, so `zh-TW` / `zh-Hant` also open the `/zh/`
pages for now.
