/**
 * Which dictionary namespaces go to which page's client (D49). A namespace that only one page
 * uses goes only to that page; every other namespace (the shell, the inspector drawer, the chart
 * texts and the rest that several pages share) goes to every page. The layout passes the shared
 * part, and a page that owns namespaces wraps itself in a provider with the shared part plus its
 * own. The server side (metadata, the layout's own texts) still reads the whole dictionary.
 *
 * Kept honest by the end-to-end tests: next-intl reports a key that is not in its provider's
 * messages as a console error, and every e2e test fails on a console error
 * (`e2e/messages.spec.ts` walks every page, language and panel for that).
 */
export const PAGE_ONLY = {
  home: ['home', 'hashes'],
  analysis: ['plain'],
  pipeline: ['pipeline'],
} as const satisfies Record<string, readonly string[]>;

export type ScopedPage = keyof typeof PAGE_ONLY;
type Messages = Record<string, unknown>;

const OWNED = new Set<string>(Object.values(PAGE_ONLY).flat());

/** Every namespace that no single page owns. */
export function sharedMessages(all: Messages): Messages {
  return Object.fromEntries(Object.entries(all).filter(([k]) => !OWNED.has(k)));
}

/** The shared namespaces plus the page's own. */
export function pageMessages(all: Messages, page: ScopedPage): Messages {
  const own = new Set<string>(PAGE_ONLY[page]);
  return Object.fromEntries(Object.entries(all).filter(([k]) => !OWNED.has(k) || own.has(k)));
}

/**
 * A module that reads namespaces from the whole message object (`useMessages()`) instead of
 * through `useTranslations` would see a missing namespace as silence: next-intl reports nothing.
 * It calls this instead, so a missing namespace is a console error like a missing key.
 */
export function requireNamespaces(messages: Messages, names: readonly string[]): void {
  for (const n of names)
    if (!(n in messages)) console.error(`MISSING_NAMESPACE: ${n} (see src/i18n/scopes.ts)`);
}
