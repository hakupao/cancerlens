/**
 * Plain language on the analysis page: the same numbers, other words. The dictionaries' `plain`
 * namespace holds, under `overlay`, replacements for keys of other namespaces (`chart`,
 * `analysis`, `views`, `values`, `fields`): with the switch on, the page's messages are the
 * dictionary with these laid over it, so every title, table head, axis, legend and reading of
 * the page takes its plain wording wherever it comes from (a builder, a component, the page).
 * `plain.read.<tile>` is one line per tile on how to read it; it never says what the result
 * means. Nothing outside the analysis page changes (the Inspector keeps the technical words).
 *
 * The choice is in the address (`plain=1`; `plain=0` is off) and remembered in this browser
 * (`localStorage` `cl-plain`): an address without `plain` takes the remembered choice; an
 * address that says it wins.
 */

type Tree = { [k: string]: string | Tree };

export const PLAIN_STORE = 'cl-plain';

/** The tiles of the analysis page by their short name (`plain.read.<name>`). */
export const PLAIN_TILES = [
  'consort',
  'table1',
  'km',
  'tte',
  'forest',
  'response',
  'orr',
  'borbar',
  'waterfall',
  'spider',
  'swimmer',
  'flow',
  'aetable',
  'aebutterfly',
  'cif',
  'cutpoint',
  'oncoprint',
  'lollipop',
  'replay',
] as const;

function merge(base: Tree, over: Tree): Tree {
  const out: Tree = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const b = out[k];
    out[k] = typeof v === 'object' && b && typeof b === 'object' ? merge(b, v) : v;
  }
  return out;
}

/** The messages with the plain wording laid over them. */
export function plainMessages(messages: Record<string, unknown>): Record<string, unknown> {
  const plain = messages['plain'] as Tree | undefined;
  const over = plain?.['overlay'];
  if (!over || typeof over !== 'object') return messages;
  return merge(messages as Tree, over) as Record<string, unknown>;
}

/** The remembered choice, or null (none, or storage not available). */
export function storedPlain(): boolean | null {
  try {
    const v = window.localStorage.getItem(PLAIN_STORE);
    return v === '1' ? true : v === '0' ? false : null;
  } catch {
    return null;
  }
}
export function storePlain(on: boolean): void {
  try {
    window.localStorage.setItem(PLAIN_STORE, on ? '1' : '0');
  } catch {
    // a private window or blocked storage: the address still carries the choice
  }
}
