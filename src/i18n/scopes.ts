/**
 * Which parts of the dictionary go to which client (D49, Step 33). The layout's provider carries
 * what the shell (header, module row, footer, data status) and the inspector drawer read; every
 * page wraps itself in a provider of its own with what the page reads (`src/app/[locale]/scoped.tsx`).
 * A page's provider replaces the layout's for the page, so a page lists everything its components
 * read, the ones it shares with other pages included. The server side (metadata, the layout's own
 * texts) still reads the whole dictionary.
 *
 * An entry is a namespace or a part of one (`grid.groupBar`): what a component names in
 * `useTranslations('…')`, or in `requireNamespaces` when it reads the message object itself. Kept
 * honest twice: `scopes.test.ts` follows each page's imports on the syntax tree and requires each
 * list to be exactly the parts its components name or read (nothing missing, nothing extra; code
 * it cannot read is an error); and next-intl reports a key that is not in its provider's messages
 * as a console error, which fails every e2e test (`e2e/messages.spec.ts` walks every page,
 * language and panel for that).
 */
export const SHELL_MESSAGES = [
  'chart.populations',
  'common',
  'data',
  'inspector',
  'pages',
  'shell',
] as const;

export const PAGE_MESSAGES = {
  home: [
    'analysis.ep',
    'chart',
    'fields',
    'hashes',
    'home',
    'intro',
    'pages',
    'term',
    'timeline',
    'values',
    'views',
  ],
  data: [
    'chart.populations',
    'chart.populationsShort',
    'explore.builder',
    'explore.count',
    'fields',
    'grid',
    'groupText',
    'inspector.lineage',
    'intro',
    'pages',
    'timeline',
    'values',
  ],
  explore: [
    'builder',
    'chart.populations',
    'chart.populationsShort',
    'explore',
    'fields',
    'intro',
    'pages',
    'values',
  ],
  charts: [
    'builder',
    'chart',
    'dashboard',
    'explore.builder',
    'fields',
    'grid.groupBar',
    'groupNotice',
    'groupText',
    'intro',
    'pages',
    'term',
    'values',
    'views',
  ],
  analysis: [
    'analysis',
    'builder',
    'chart',
    'competing',
    'dashboard',
    'explore.builder',
    'fields',
    'genomics',
    'grid.groupBar',
    'groupNotice',
    'groupText',
    'intro',
    'pages',
    'plain',
    'replay',
    'term',
    'timeline',
    'values',
    'views',
  ],
  dashboard: [
    'analysis',
    'builder',
    'chart',
    'competing',
    'dashboard',
    'fields',
    'genomics',
    'grid.groupBar',
    'groupNotice',
    'groupText',
    'intro',
    'pages',
    'rwd',
    'term',
    'timeline',
    'values',
    'views',
  ],
  pipeline: ['intro', 'pages', 'pipeline'],
  rwd: ['builder', 'chart', 'dashboard', 'groupText', 'intro', 'pages', 'rwd', 'term'],
  rwdExplore: [
    'builder',
    'chart',
    'dashboard',
    'explore',
    'groupText',
    'intro',
    'pages',
    'rwd',
    'term',
  ],
  rwdEndpoints: ['builder', 'chart', 'dashboard', 'groupText', 'intro', 'pages', 'rwd', 'term'],
} as const satisfies Record<string, readonly string[]>;

export type ScopedPage = keyof typeof PAGE_MESSAGES;
type Messages = Record<string, unknown>;

/** The listed parts of the dictionary, each shared by reference (so the server payload writes a
 * part that both the layout and the page carry only once). */
export function pickMessages(all: Messages, paths: readonly string[]): Messages {
  const out: Messages = {};
  for (const path of [...paths].sort()) {
    const keys = path.split('.');
    let from: unknown = all;
    let to = out;
    for (const [i, k] of keys.entries()) {
      from = (from as Messages | undefined)?.[k];
      if (from === undefined) break;
      if (i === keys.length - 1) to[k] = from;
      else if (to[k] === from)
        break; // a shorter path already took the whole part
      else to = (to[k] ??= {}) as Messages;
    }
  }
  return out;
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
