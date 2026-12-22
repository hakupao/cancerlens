# src/i18n

Locale config (`routing.ts`, `request.ts`) and the dictionaries `en.json`, `ja.json`, `zh.json`.
Leaf layer: it imports no other `src/` layer. All three dictionaries must have exactly the same
keys and no empty values; `scripts/verify-i18n-keys.ts` enforces that.

Which parts of the dictionary reach the browser (`scopes.ts`, D49): the layout sends what the
shell and the inspector drawer read (`SHELL_MESSAGES`); each page sends, in a provider of its own
(`src/app/[locale]/scoped.tsx`), what its components read (`PAGE_MESSAGES`), down to parts of a
namespace such as `grid.groupBar`. `scopes.test.ts` follows each page's imports and requires each
list to be exactly the namespaces its components name or read. The walk (`scopeWalk.ts`, for tests
only) reads the syntax tree and stops with an error at what it cannot read, so the code keeps to
this (the lists named below are in `scopes.test.ts`):

- Every page under `src/app/[locale]/` is in `PAGE_ENTRY`. A nested layout, `loading.tsx` or
  another file that Next.js adds by its name needs a walk of its own first.
- Namespaces and import paths are string literals (`useTranslations('shell')`, `import('./x')`),
  and the hooks come straight from `next-intl`, called where they stand, never re-exported. A
  component does not import a dictionary file.
- A component that calls `useTranslations()` for the whole dictionary is listed in `ROOT_READERS`
  with exactly the namespaces it reads that way. Its keys start with a readable namespace
  (`'ns.key'`, `` `ns.${k}` ``, `'ns.' + k`, or a choice of these), and its translator is not
  passed on. A translator with a namespace may go anywhere.
- A component that calls `useMessages()` names what it reads in `requireNamespaces(…, ['…'])`, or is
  in `ROOT_READERS`. It takes parts by name (`messages['ns']`) or gives the object to a function
  listed in `MESSAGE_HELPERS`, whose own reads are checked against that list. The object may also
  go through a function in `PASS_THROUGH`, or to the `messages` of a `NextIntlClientProvider`.
- Outside `src/app/`, such a provider is always given the whole message object, and `<Scoped>` is
  not used.

The walk does not see: whether a key exists within its namespace; a value whose type is not true (a
cast, or `any`: `messages[ns]` is read from the type of the parameter `ns`); what `merge` in
`ui/analysis/plain.ts` does with the messages (declared by hand in `PASS_THROUGH`); what a provider
in `src/app/` leaves out; files outside `src/app/[locale]/` that Next.js renders by their name
(`src/app/not-found.tsx`); a worker started from a URL; `module.require` and `createRequire`; and the
inside of packages. A namespace that is named but never used counts as read.

A page may not import a component of `ui/shell` (the layout renders those); shared constants live in
`.ts` modules such as `shell/pages.ts`.
A key rendered without its part is also a console error, which fails the end-to-end tests
(`e2e/messages.spec.ts` walks every page, language and panel, and checks the HTML for a plain
sentence of each part, found by `markers.ts`: 26 characters, 11 in Japanese or Chinese; the parts
that have none are listed in `markers.test.ts`).

Language detection on the root page (`detect.ts`): a saved choice (`localStorage` `cl-lang`; an
invalid value is removed), then the browser's languages in order, first `en*` / `ja*` / `zh*` wins,
else English. The site has Simplified Chinese only, so `zh-TW` / `zh-Hant` also open the `/zh/`
pages for now.
