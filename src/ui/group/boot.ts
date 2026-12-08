/**
 * The current group before the first paint (D59 ①). The layout appends `GROUP_BOOT_SCRIPT` to the
 * head's theme script: when the stored group is one the reader chose, it marks <html> with
 * `data-group="custom"`, and the Charts, Analysis and Dashboard pages keep the current-group
 * notice's room until the notice is drawn (the store reads the group after mount). The store's
 * first read and every later change of the group write the mark again (`startGroup` in
 * data/group.ts).
 *
 * Imported by the server layout only, so the script's text stays out of the pages' JavaScript.
 */

/** localStorage key of the current group (`GROUP_STORAGE_KEY` in data/group.ts, checked by a
 * test: that module is client-only and is not imported here). */
export const GROUP_KEY = 'cl-group';

/**
 * Whether the stored group (the raw localStorage value) is one the reader chose. A cheap test,
 * not the store's validation: population ITT with an empty `and` and nothing beside it, in any key
 * order, is the default group's only valid spelling (every other valid group has another
 * `canonicalize` key; a test checks the two agree); anything unreadable counts as the default. Serialized into the inline script like
 * `decideTheme`: self-contained, plain syntax.
 */
export function storedGroupIsCustom(raw: unknown): boolean {
  try {
    const p = JSON.parse(raw as string);
    const g = p.version === 1 && p.state.group;
    if (!g || typeof g !== 'object') return false;
    const w = g.where;
    const empty = !!w && Array.isArray(w.and) && w.and.length === 0 && Object.keys(w).length === 1;
    return !(g.population === 'ITT' && empty);
  } catch {
    return false;
  }
}

/** The inline script's part for the group; any failure leaves no mark. */
export const GROUP_BOOT_SCRIPT = `(function(){try{if((${storedGroupIsCustom.toString()})(localStorage.getItem(${JSON.stringify(
  GROUP_KEY,
)})))document.documentElement.setAttribute('data-group','custom')}catch(e){}})();`;
