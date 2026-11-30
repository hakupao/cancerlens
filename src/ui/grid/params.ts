/**
 * The data page's state in the address: `layer` (cdash / sdtm / adam), `table`, `subject` (a
 * USUBJID), `scope` (group / all), `view` (table / timeline: the timeline exists only on ADaM
 * ADSL; anywhere else, and for any other value, the view is the table), and `var`, a variable to
 * open (`ADSL.TRT01P`, `DM.ARM`, `F08.ARMCD`, `DERIVED.BOR`), which always opens the table view.
 * Any value that is not known falls back to the default; nothing here throws.
 */
import { DEFAULT_TABLE, LAYER_IDS, type LayerId } from './layers.ts';

export type ScopeId = 'group' | 'all';
export type ViewId = 'table' | 'timeline';
export interface PageState {
  layer: LayerId;
  table: string;
  subject: string | null;
  scope: ScopeId;
  view: ViewId;
}
export const DEFAULT_STATE: PageState = {
  layer: 'adam',
  table: DEFAULT_TABLE.adam,
  subject: null,
  scope: 'group',
  view: 'table',
};

/** Whether a table has the timeline view: ADaM ADSL only. */
export const hasTimeline = (layer: LayerId, table: string): boolean =>
  layer === 'adam' && table === 'ADSL';

/** What the state is checked against: the tables of each layer with their columns, the
 * subjects, and the derived fields of the registry. */
export interface Known {
  tables: { layer: LayerId; table: string; columns: string[] }[];
  subjects: ReadonlySet<string>;
  derived: { id: string; from: { dataset: string; variable: string } }[];
}

/** Where `var` points: a column of a table, or nothing known. */
export interface VarTarget {
  id: string;
  layer: LayerId;
  table: string;
  column: string;
  /** For a derived field, the field the column stands for. */
  via: string | null;
}

/** Read the parameters (anything at all) into a valid state. */
export function readState(
  get: (name: string) => string | null,
  known: Known,
): { state: PageState; target: VarTarget | null; badVar: string | null } {
  const raw = (k: string) => {
    const v = get(k);
    return typeof v === 'string' && v.length <= 200 ? v : null;
  };
  const layerRaw = raw('layer');
  const layer = (LAYER_IDS as readonly string[]).includes(layerRaw ?? '')
    ? (layerRaw as LayerId)
    : DEFAULT_STATE.layer;
  const tableRaw = raw('table');
  const table = known.tables.some((t) => t.layer === layer && t.table === tableRaw)
    ? tableRaw!
    : DEFAULT_TABLE[layer];
  const subjectRaw = raw('subject');
  const subject = subjectRaw !== null && known.subjects.has(subjectRaw) ? subjectRaw : null;
  const scope: ScopeId = raw('scope') === 'all' ? 'all' : 'group';
  const view: ViewId =
    raw('view') === 'timeline' && hasTimeline(layer, table) ? 'timeline' : 'table';
  const state: PageState = { layer, table, subject, scope, view };
  const full = get('var');
  if (typeof full !== 'string') return { state, target: null, badVar: null };
  const v = raw('var');
  const target = v === null ? null : resolveVar(v, known);
  // a variable is a column: it opens the table view
  if (!target) return { state: { ...state, view: 'table' }, target: null, badVar: shorten(full) };
  return {
    state: { ...state, layer: target.layer, table: target.table, view: 'table' },
    target,
    badVar: null,
  };
}

/** An unknown id as the page quotes it: at most 40 characters, then an ellipsis. */
export const shorten = (id: string): string =>
  [...id].length > 40 ? `${[...id].slice(0, 40).join('')}…` : id;

/** The table and column a variable id points to. */
export function resolveVar(id: string, known: Known): VarTarget | null {
  const m = /^([A-Z][A-Z0-9]{0,7})\.([A-Z][A-Z0-9]{0,7})$/.exec(id);
  if (!m) return null;
  const [, t, v] = m as unknown as [string, string, string];
  if (t === 'DERIVED') {
    const d = known.derived.find((x) => x.id === id);
    if (!d) return null;
    const hit = resolveVar(`${d.from.dataset}.${d.from.variable}`, known);
    return hit ? { ...hit, id, via: id } : null;
  }
  const table = known.tables.find((x) => x.table === t && x.columns.includes(v));
  return table ? { id, layer: table.layer, table: t, column: v, via: null } : null;
}

/** The query string of a state (defaults included, so a shared link says what it shows; `view`
 * only for the timeline, and only where it exists). */
export function writeState(s: PageState): string {
  const q = new URLSearchParams();
  q.set('layer', s.layer);
  q.set('table', s.table);
  q.set('scope', s.scope);
  if (s.subject) q.set('subject', s.subject);
  if (s.view === 'timeline' && hasTimeline(s.layer, s.table)) q.set('view', 'timeline');
  return q.toString();
}
