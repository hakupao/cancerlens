'use client';

/**
 * The Data page: the 44 tables of the three layers in one grid, with a subject panel in the
 * right column. Its state is in the address (./params.ts); column preferences are kept in memory
 * (./prefs.ts). Rows follow the site's current group. The page writes the current group in three
 * ways only: a filter's "Apply", the removal of a condition's tag, and "Restore the default
 * group"; nothing else it does (opening or cancelling a filter, brushing, switching layer or
 * table, sorting, grouping, a subject, exporting) changes it.
 */
import { useFormatter, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Popover } from 'radix-ui';
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { run, type Key } from '../../engine/aggregate/index.ts';
import { FIELDS } from '../../engine/fields.ts';
import { canonicalize, evaluate, type Group, type Prepared } from '../../engine/query/index.ts';
import { DEFAULT_GROUP, useGroup } from '../data/group';
import { describeCondition, describeParts, type Translate } from '../group/describe';
import { useFieldNames } from '../components/useFieldNames';
import { GridNamesProvider, readerNames, STORED, useGridNames, type GridNames } from './names';
import { topConditions, withoutCondition } from '../group/edit';
import { requestLayers, useData } from '../data/store';
import { PageHead } from '../pages/PageHead';
import { STUDY_ID } from '../shell/pages';
import { CloseIcon } from '../components/icons';
import {
  AboutVariable,
  anchorAt,
  below,
  ColumnMenu,
  FILTER_ROOM,
  type MenuAction,
} from './ColumnMenu';
import {
  columnRequest,
  hasDistribution,
  headerGroup,
  readDist,
  type ColumnDist,
} from './distribution';
import { FilterPopover, type FilterMode } from './FilterPopover';
import { GroupBar } from './GroupBar';
import type { ColumnMeta, Value } from './columns';
import { DEFAULT_TABLE, LAYER_IDS } from './layers';
import { tableKey, type GridData } from './dataset';
import { Grid, type GridHandle, type GridTexts, type HeadInfo } from './Grid';
import {
  binExtent,
  copyText,
  countFor,
  countRows,
  csvName,
  detailRows,
  extent,
  failedView,
  firstSortDir,
  groupId,
  groupRows,
  joinColumns,
  lines as toLines,
  missingRows,
  scales as toScales,
  scopeFrom,
  selectRows,
  sortRows,
  toCsv,
  whoseRows,
  type Extent,
  type TableIndex,
} from './model';
import { hasTimeline, readState, writeState, type Known, type PageState } from './params';
import type { TimelineHandle } from '../timeline/TimelineView';
import { Failed, Loading, loader, useCode, useFocusAfterRetry } from '../timeline/load';
import type { LaneSort } from '../timeline/model';
import { clampWidth, useColumnJoined, useColumnState, WIDTH_STEP } from './columnState';
import { prefsOf, useGridPrefs } from './prefs';
import { LayersWait } from './LayersWait';
import { SubjectPanel } from './SubjectPanel';
import { useGridData } from './useGridData';

/* The timeline's code is loaded on demand (../timeline/load.tsx): when the view is first shown,
 * or earlier, quietly, when the pointer or the focus reaches its switch. */
const timelineCode = loader(() => import('../timeline/TimelineView'));
/** Kept here, not in ../timeline/model, so that the page does not load the timeline's code. */
const LANE_SORTS: readonly LaneSort[] = ['id', 'treatment', 'followup'];

/** The Columns popover's width at most (CSS `.cl-colpop`). */
const COLPOP_WIDTH = 360;
/** Below this width the panel takes the content area instead of a right column. */
const NARROW = '(max-width: 1023px)';
/** Below this width no column is pinned: the key scrolls with the table. */
const NO_PIN = '(max-width: 639px)';
function useMedia(query: string) {
  return useSyncExternalStore(
    (on) => {
      const m = window.matchMedia(query);
      m.addEventListener('change', on);
      return () => m.removeEventListener('change', on);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Characters allowed for the "from ADSL" mark after a joined column's label (an estimate of
 * the mark and its padding in label characters; not measured per language). */
const FROM_MARK = 10;

/** Characters of a text, a wide (CJK) one counting about two narrow ones. */
const chars = (s: string) =>
  s.length + (s.match(/[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/g)?.length ?? 0) * 0.9;

/** A width that fits the header and the longest value as shown (by character count, sampled). */
function fitWidth(
  ix: TableIndex,
  c: ColumnMeta,
  headers: 'label' | 'name',
  rows: number,
  shown: GridNames,
): number {
  const head =
    headers === 'label' ? chars(shown.column(c)) + (c.joined ? FROM_MARK : 0) : c.name.length;
  let longest = 0;
  const n = Math.min(ix.rows.length, rows);
  for (let i = 0; i < n; i++) {
    const v = ix.rows[i]![c.name];
    longest = Math.max(longest, v === null || v === undefined ? 0 : chars(shown.value(c, v)));
  }
  const chip = c.coloured || c.render === 'flag' ? 18 : 0;
  return clampWidth(24 + chip + 7.6 * Math.max(longest, Math.min(head, 26)) + 22);
}

/** Width of a text in the grid's font (14px by default, regular), measured on a canvas. */
let measure: CanvasRenderingContext2D | null = null;
function textWidth(text: string, px = 14): number {
  if (typeof document === 'undefined') return (text.length * 8 * px) / 14;
  measure ??= document.createElement('canvas').getContext('2d');
  if (!measure) return (text.length * 8 * px) / 14;
  const family = getComputedStyle(document.body).fontFamily;
  measure.font = `400 ${px}px ${family}`;
  return measure.measureText(text).width;
}

/** The canonical string of a group ('' when the engine rejects it). */
const canonKey = (g: unknown) => {
  const r = canonicalize(g);
  return r.ok ? r.key : '';
};
const DEFAULT_KEY = canonKey(DEFAULT_GROUP);
/** The values of every ordinal field in order, for spans such as 3–5. */
const ORDINALS = new Map<string, readonly unknown[]>(
  [...FIELDS.fields, ...FIELDS.derived]
    .filter((f) => f.kind === 'ordinal' && f.values)
    .map((f) => [f.id, f.values!]),
);
const shortId = (u: string) => (u.startsWith(`${STUDY_ID}-`) ? u.slice(STUDY_ID.length + 1) : u);

/** The page while the data loads: the same blocks at the same sizes, so nothing moves when the
 * tables arrive. */
function Skeleton() {
  return (
    <div className="cl-datapage" aria-busy="true" data-testid="data-skeleton">
      <div className="cl-datapage__main">
        <div className="cl-dt__layers">
          <span className="cl-skeleton" style={{ width: 208, height: 32 }} />
          <span className="cl-skeleton" style={{ width: '42ch' }} />
        </div>
        <div className="cl-dt__tabs">
          <span className="cl-skeleton" style={{ width: '40%', height: 24, margin: '6px 0' }} />
        </div>
        <div className="cl-dt__panel">
          <div className="cl-dt__about">
            <p className="cl-dt__what">
              <span className="cl-skeleton" style={{ width: '80ch' }} />
              <br />
              <span className="cl-skeleton" style={{ width: '24ch' }} />
            </p>
            <p className="cl-dt__shape">
              <span className="cl-skeleton" style={{ width: '30ch' }} />
            </p>
          </div>
          <div className="cl-dt__grouprow">
            <span className="cl-skeleton" style={{ width: 320, maxWidth: '100%', height: 32 }} />
          </div>
          <div className="cl-dt__toolbar">
            <span className="cl-skeleton" style={{ width: 520, maxWidth: '100%', height: 32 }} />
          </div>
          <p className="cl-dt__count">
            <span className="cl-skeleton" style={{ width: '44ch' }} />
          </p>
          <div className="cl-grid cl-grid--skeleton" />
        </div>
      </div>
    </div>
  );
}

/** Whole-table extents of the number and date columns that have a distribution (the table's
 * own columns; joined columns take ADSL's, `binExtent`). */
function rangeExtents(ix: TableIndex, columns: readonly ColumnMeta[]) {
  return new Map(
    columns
      .filter((c) => hasDistribution(c) && (c.kind === 'number' || c.kind === 'date'))
      .map((c) => [c.name, extent(ix, c)]),
  );
}

/** The engine's distribution of each column that has one, over the rows shown. */
function headerDists(
  prepared: Prepared | null,
  failed: boolean,
  columns: readonly ColumnMeta[],
  group: Group,
  extents: ReadonlyMap<string, Extent | null>,
) {
  const out = new Map<string, ColumnDist | null>();
  if (!prepared || failed) return out;
  for (const c of columns) {
    const req = columnRequest(c, group, extents.get(c.name) ?? null);
    if (req) out.set(c.name, readDist(c, run(prepared, req)));
  }
  return out;
}

export function DataPage() {
  return (
    <>
      <PageHead pageKey="data" />
      <Suspense fallback={<Skeleton />}>
        <DataTables />
      </Suspense>
    </>
  );
}

function DataTables() {
  const { grid, lineage, failed, layers } = useGridData();
  const params = useSearchParams();
  if (!grid) return failed ? null : <Skeleton />;
  return (
    <Tables
      grid={grid}
      lineage={lineage}
      query={params.toString()}
      layersFailed={layers === 'error' || layers === 'gone'}
    />
  );
}

function Tables({
  grid,
  lineage,
  query,
  layersFailed,
}: {
  grid: GridData;
  lineage: import('../inspector/lineage').LineageSpecs | null;
  query: string;
  /** SDTM and CDASH could not be had (asking again may bring them). */
  layersFailed: boolean;
}) {
  const t = useTranslations('grid');
  const format = useFormatter();
  const prepared = useData((s) => s.prepared);
  const group = useGroup((s) => s.group);
  const setGroup = useGroup((s) => s.setGroup);
  const resetGroup = useGroup((s) => s.resetGroup);
  const tf = useTranslations('grid.filter');
  const tg = useTranslations('groupText');
  const tl = useTranslations('timeline');

  const known: Known = useMemo(
    () => ({
      tables: grid.tables.map((x) => ({
        layer: x.meta.layer,
        table: x.meta.table,
        columns: x.meta.columns.map((c) => c.name),
      })),
      subjects: grid.subjects,
      derived: lineage?.registry.derived ?? [],
    }),
    [grid, lineage],
  );
  const read = useMemo(() => {
    const q = new URLSearchParams(query);
    return readState((k) => q.get(k), known);
  }, [query, known]);
  const state = read.state;
  // SDTM and CDASH come on request (Step 56b): asked for when the page shows one of their tables
  // or a subject's case report; until they are there, such a table is a block of its height
  const needLayers = state.layer !== 'adam' || state.subject !== null;
  useEffect(() => {
    if (needLayers) requestLayers();
  }, [needLayers]);
  const wait = state.layer !== 'adam' && !grid.layers;
  const timeline = state.view === 'timeline';
  const code = useCode(timelineCode, timeline);
  const TimelineView = code.state === 'ready' ? code.mod.default : null;
  // the timeline's order is kept in memory only
  const [laneSort, setLaneSort] = useState<LaneSort>('id');

  // the variable from ?var= is marked until another table is opened
  // the column menu and "About this variable" belong to the view they were opened on: they are
  // shown only while the table, the subject and the last ?var= are the same
  const [menuState, setMenu] = useState<{
    col: ColumnMeta;
    rect: DOMRect;
    about: boolean;
    at: string;
  } | null>(null);
  const [mark, setMark] = useState<{ key: string; column: string; via: string | null } | null>(
    null,
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [filterState, setFilter] = useState<{
    col: ColumnMeta;
    rect: DOMRect;
    keys: Key[] | null;
    at: string;
    groupKey: string;
  } | null>(null);
  /** The group this page last wrote (its canonical string), to tell its own changes apart. */
  const wrote = useRef<string | null>(null);
  // the column menu gives focus back to the grid when it closes, except when it opened a filter
  const menuKeepsFocus = useRef(false);
  const setState = useCallback((next: PageState) => {
    window.history.replaceState(null, '', `${window.location.pathname}?${writeState(next)}`);
  }, []);
  const hasVar = useMemo(() => new URLSearchParams(query).has('var'), [query]);
  const [handled, setHandled] = useState<string | null>(null);
  if (hasVar && handled !== query) {
    // a new ?var=: mark its column (or say it is unknown), once per address
    setHandled(query);
    const tg = read.target;
    setMark(tg ? { key: tableKey(tg.layer, tg.table), column: tg.column, via: tg.via } : null);
    setNotice(
      tg
        ? tg.via
          ? t('var.via', { id: tg.via, column: `${tg.table}.${tg.column}` })
          : null
        : read.badVar
          ? t('var.notFound', { id: read.badVar })
          : t('var.empty'),
    );
  }
  // then the address keeps the table it opened, without the variable
  useEffect(() => {
    if (hasVar) setState(read.state);
  }, [hasVar, read, setState]);

  const evaluated = useMemo(
    () => (prepared ? evaluate(prepared, group) : ({ ok: false } as const)),
    [prepared, group],
  );
  const { scope, error: groupError } = useMemo(
    () => scopeFrom(state.scope, evaluated),
    [state.scope, evaluated],
  );
  // a selected subject does not depend on the group
  const failed = groupError && state.subject === null;
  const groupEmpty = !evaluated.ok || evaluated.subjects.length === 0;
  const groupCount = evaluated.ok ? evaluated.count : 0;
  const groupKey = useMemo(() => canonKey(group), [group]);
  const isDefault = groupKey === DEFAULT_KEY;

  // conditions in words: the variable labels of the ADaM columns and of the derived fields (a
  // trailing "(N)", the mark of a numeric version, is left out: the name follows in brackets),
  // and the order of the ordinal values
  const labels = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of grid.tables)
      for (const c of x.meta.columns)
        if (c.registered) m.set(c.registered, c.label.replace(/ \(N\)$/, ''));
    for (const d of FIELDS.derived) m.set(d.id, d.label);
    return m;
  }, [grid]);
  // fields and values by their names in the reader's language (U1), else the ADaM label and the
  // value as stored
  const names = useFieldNames();
  const words = useMemo(
    () =>
      [
        tg as unknown as Translate,
        (f: string) => names.field(f) ?? labels.get(f) ?? null,
        (f: string) => ORDINALS.get(f) ?? null,
        names.value,
      ] as const,
    [tg, labels, names],
  );
  const headers = useGridPrefs((s) => s.headers);
  // a tag names a variable by its label alone in "Labels" mode, with its name in "Variable
  // names" mode (D58 ⑧); the tag's title and screen-reader text keep the name
  const describe = useCallback((c: unknown) => describeCondition(c, ...words), [words]);
  const describeTag = useCallback(
    (c: unknown) => describeParts(c, ...words, headers === 'name'),
    [words, headers],
  );
  // the status line under the toolbar is on screen: it names variables as the tags do
  const describeShown = useCallback(
    (c: unknown) => describeCondition(c, ...words, headers === 'name'),
    [words, headers],
  );

  const key = tableKey(state.layer, state.table);
  const table = grid.byKey.get(key)!;
  const meta = table.meta;
  const menuAt = `${key}|${state.subject ?? ''}|${handled ?? ''}`;
  const menu = menuState?.at === menuAt ? menuState : null;
  // a filter belongs to the table, subject and group it was opened on
  const filter =
    filterState?.at === menuAt && filterState.groupKey === groupKey ? filterState : null;
  // "Labels" mode: a flag's Y / N in the Explore page's words, a parameter's text by its code
  const tx = useTranslations('explore.builder');
  const extras = useMemo(() => {
    const codes = new Map<string, Map<string, string>>();
    for (const x of grid.tables) {
      if (x.meta.layer !== 'adam') continue;
      const m = new Map<string, string>();
      for (const r of x.index.rows)
        if (typeof r['PARAM'] === 'string' && typeof r['PARAMCD'] === 'string')
          m.set(r['PARAM'], r['PARAMCD']);
      if (m.size) codes.set(x.meta.table, m);
    }
    return {
      yes: tx('yes'),
      no: tx('no'),
      paramCode: (table: string, param: string) => codes.get(table)?.get(param) ?? null,
      adamColumn: (name: string) =>
        t.has(`adamColumns.${name}`) ? t(`adamColumns.${name}`) : null,
    };
  }, [grid, tx, t]);
  // names and values in the reader's language in "Labels" mode, the codes otherwise (./names.ts)
  const gridNames = useMemo(
    () => (headers === 'label' ? readerNames(names, extras) : STORED),
    [headers, names, extras],
  );
  const prefs = prefsOf(
    useGridPrefs((s) => s.tables),
    key,
  );
  const update = useGridPrefs((s) => s.update);

  // the ADSL columns joined onto this table (record-level ADaM tables) and shown: the rows read
  // them from `ix`, the table with their values added (model.ts `joinColumns`); with none shown,
  // `ix` is the table itself
  const adsl = grid.byKey.get(tableKey('adam', 'ADSL'))!;
  const joinedNames = useColumnJoined(key, meta);
  const joined = useMemo(
    () => meta.joinable.filter((c) => joinedNames.split('|').includes(c.name)),
    [meta, joinedNames],
  );
  const ix = useMemo(() => joinColumns(table.index, adsl.index, joined), [table, adsl, joined]);
  // the count line says whose rows the table's total is (U7, model.ts `whoseRows`), and whether a
  // selected subject is outside the current group
  const notRandomized = useMemo(
    () =>
      new Set(
        [...adsl.index.bySubject].flatMap(([id, [r]]) =>
          adsl.index.rows[r!]!['RANDFL'] === 'Y' ? [] : [id],
        ),
      ),
    [adsl],
  );
  const groupSet = useMemo(() => (evaluated.ok ? new Set(evaluated.subjects) : null), [evaluated]);
  const whose = useMemo(
    () => whoseRows(table.index, notRandomized, groupSet),
    [table, notRandomized, groupSet],
  );
  const subjectOut =
    state.subject !== null && groupSet !== null && !groupSet.has(state.subject) ? 'yes' : 'no';
  /** The count line's sentence for these counts. */
  const countLine = (c: { rows: number; subjects: number; total: number }) =>
    state.subject
      ? t('countSubject', {
          rows: c.rows,
          id: shortId(state.subject),
          total: c.total,
          table: meta.table,
          whose,
          out: subjectOut,
        })
      : t(state.scope === 'all' ? 'countAll' : 'countGroup', {
          rows: c.rows,
          subjects: c.subjects,
          total: c.total,
          table: meta.table,
          whose,
        });
  const byName = useMemo(
    () => new Map([...meta.columns, ...joined].map((c) => [c.name, c])),
    [meta, joined],
  );
  // every column is at least as wide as the longest form of its missing line (12px text, the
  // header's padding 8 + 2 + 6 px), so the line is never cut at the default width
  const missingFit = useMemo(
    () =>
      Math.ceil(
        Math.max(
          ...[t('head.missingNone'), t('head.missingLess'), t('head.missingPct', { pct: 100 })].map(
            (s) => textWidth(s, 12),
          ),
        ),
      ) + 20,
    [t],
  );
  const fit = useCallback(
    (c: ColumnMeta, rows: number) =>
      Math.max(fitWidth(ix, c, headers, rows, gridNames), missingFit),
    [ix, headers, missingFit, gridNames],
  );
  const ownFit = useCallback(
    (c: ColumnMeta, rows: number) =>
      Math.max(fitWidth(table.index, c, headers, rows, gridNames), missingFit),
    [table, headers, missingFit, gridNames],
  );
  const defaults = useMemo(
    () => new Map(meta.columns.map((c) => [c.name, ownFit(c, 300)])),
    [meta, ownFit],
  );
  const joinedDefaults = useMemo(
    () => new Map(joined.map((c) => [c.name, fit(c, 300)])),
    [joined, fit],
  );

  const quantities = useMemo(
    () => [...meta.columns, ...joined].filter((c) => c.render === 'quantity'),
    [meta, joined],
  );
  // bars: a joined quantity is scaled as in ADSL, so its cells look as they do there
  const scales = useMemo(() => {
    const own = toScales(
      table.index,
      meta.columns.filter((c) => c.render === 'quantity'),
    );
    const fromAdsl = toScales(
      adsl.index,
      adsl.meta.columns.filter((c) => c.render === 'quantity'),
    );
    for (const c of joined) if (fromAdsl[c.joined!]) own[c.name] = fromAdsl[c.joined!]!;
    return own;
  }, [table, meta, adsl, joined]);
  const rows = useMemo(() => selectRows(ix, scope, state.subject), [ix, scope, state.subject]);
  const sortCol = prefs.sort ? (byName.get(prefs.sort.column) ?? null) : null;
  // visit names sort by their visit number (CYCLE 2 before CYCLE 10), in every layer
  const visits = grid.visits;
  const ordered = useMemo(
    () => (sortCol ? sortRows(ix, rows, sortCol, prefs.sort!.dir, visits) : rows),
    [ix, rows, sortCol, prefs.sort, visits],
  );
  const groupCol = prefs.groupBy ? (byName.get(prefs.groupBy) ?? null) : null;
  const groups = useMemo(
    () => (groupCol ? groupRows(ix, rows, ordered, groupCol, quantities, visits) : null),
    [ix, rows, ordered, groupCol, quantities, visits],
  );
  // while grouped, a quantity column is at least as wide as its longest mean and n
  const meanText = useCallback(
    (m: number, n: number) =>
      t('group.mean', { mean: format.number(m, { maximumFractionDigits: 2 }), n }),
    [t, format],
  );
  const groupFit = useMemo(() => {
    const out = new Map<string, number>();
    if (!groups) return out;
    for (const q of quantities) {
      let widest = 0;
      for (const g of groups) {
        const m = g.means[q.name];
        const text = !m || m.mean === null ? t('group.noMean') : meanText(m.mean, m.n);
        widest = Math.max(widest, textWidth(text));
      }
      out.set(q.name, clampWidth(Math.ceil(widest) + 2 * 8 + 4));
    }
    return out;
  }, [groups, quantities, meanText, t]);
  const cols = useColumnState(key, meta, (c) =>
    Math.max(
      defaults.get(c.name) ?? joinedDefaults.get(c.name) ?? fit(c, 300),
      groupFit.get(c.name) ?? 0,
    ),
  );
  const { columns, widths, pinnedNames } = cols;
  const expanded = useMemo(() => new Set(prefs.expanded), [prefs.expanded]);
  const lines = useMemo(() => toLines(ordered, groups, expanded), [ordered, groups, expanded]);
  const counts = countRows(ix, rows);
  // a group the engine could not evaluate: no line and no export
  const view = useMemo(() => failedView(failed, lines), [failed, lines]);

  // the column headers: the engine's distribution over the rows shown (registered columns), the
  // missing share of every column; filters only while the rows are the current group
  const filterMode: FilterMode = state.subject ? 'subject' : state.scope === 'all' ? 'all' : 'on';
  const shownGroup = useMemo(
    () =>
      headerGroup(
        state.subject
          ? { kind: 'subject', usubjid: state.subject }
          : state.scope === 'all'
            ? { kind: 'all' }
            : { kind: 'group', group },
      ),
    [state.subject, state.scope, group],
  );
  // the table's own columns and the shown joined ones apart: showing or removing a joined column
  // does not ask the engine again for the table's own columns
  const extents = useMemo(() => rangeExtents(table.index, meta.columns), [table, meta]);
  // a joined column is binned as its variable is on ADSL (the whole of ADSL)
  const joinedExtents = useMemo(
    () =>
      new Map(
        joined
          .filter((c) => hasDistribution(c) && (c.kind === 'number' || c.kind === 'date'))
          .map((c) => [c.name, binExtent(table.index, adsl.index, c)]),
      ),
    [table, adsl, joined],
  );
  // the timeline shows no column header: no distribution is asked for
  const dists = useMemo(
    () => headerDists(prepared, failed || timeline, meta.columns, shownGroup, extents),
    [prepared, failed, timeline, meta, shownGroup, extents],
  );
  const joinedDists = useMemo(
    () => headerDists(prepared, failed || timeline, joined, shownGroup, joinedExtents),
    [prepared, failed, timeline, joined, shownGroup, joinedExtents],
  );
  const heads = useMemo(() => {
    const out: Record<string, HeadInfo> = {};
    for (const c of [...meta.columns, ...joined]) {
      const dist = dists.get(c.name) ?? joinedDists.get(c.name) ?? null;
      out[c.name] = {
        dist,
        missing: failed
          ? null
          : dist
            ? { missing: dist.missing, rows: dist.units }
            : { missing: missingRows(ix, rows, c), rows: rows.length },
        filter: hasDistribution(c) ? (filterMode === 'on' ? 'on' : 'readonly') : null,
      };
    }
    return out;
  }, [meta, joined, dists, joinedDists, failed, ix, rows, filterMode]);

  const layerTables = grid.tables.filter((x) => x.meta.layer === state.layer);
  const gridRef = useRef<GridHandle>(null);
  const timelineRef = useRef<TimelineHandle>(null);
  // after a retry the button is gone: the focus goes to the list
  const focusTimeline = useCallback(() => timelineRef.current?.focus(), []);
  useFocusAfterRetry(code, focusTimeline);
  const adrs = grid.byKey.get(tableKey('adam', 'ADRS'))!;
  const adrsOf = useCallback(
    (u: string) => (adrs.index.bySubject.get(u) ?? []).map((i) => adrs.index.rows[i]!),
    [adrs],
  );
  const panelRef = useRef<HTMLElement>(null);
  const narrow = useMedia(NARROW);
  const noPin = useMedia(NO_PIN);
  const [panelOpen, setPanelOpen] = useState(true);
  const [live, setLive] = useState('');

  const go = (next: Partial<PageState>) => {
    if (next.layer !== undefined || next.table !== undefined) setMark(null);
    // another table or layer opens as a table: `view` is written for ADSL only (params.ts)
    setState({ ...state, ...next });
  };

  // focus moves to the panel once it is on the page (the address changes first)
  const focusPanel = useRef(false);
  const openSubject = (s: string) => {
    setPanelOpen(true);
    focusPanel.current = true;
    if (s === state.subject) panelRef.current?.focus();
    else go({ subject: s });
  };
  const focusView = () => (timeline ? timelineRef.current : gridRef.current)?.focus();
  const closePanel = () => {
    setPanelOpen(false);
    focusView();
  };
  const clearSubject = () => {
    go({ subject: null });
    focusView();
  };

  // a header's clicks: the first direction (largest first for a measurement, D58 ⑦), the other
  // one, then no sort
  const sortNext = (c: ColumnMeta) => {
    const cur = prefs.sort?.column === c.name ? prefs.sort.dir : null;
    const names = [...meta.columns, ...meta.joinable].map((x) => x.name);
    const first = firstSortDir(c, names, meta.keys);
    const second = first === 'asc' ? 'desc' : 'asc';
    update(key, () => ({
      sort:
        cur === null
          ? { column: c.name, dir: first }
          : cur === first
            ? { column: c.name, dir: second }
            : null,
    }));
  };
  const moveCol = (c: ColumnMeta, to: number) => cols.move(c.name, to);
  /** A joined column that is removed takes its sort and its grouping with it: it is nowhere any
   * more. A column of the table itself is only hidden (its sort and grouping stay). */
  const dropJoined = (names: readonly string[]) => {
    // said in the status line: the rows never change order silently
    const said: string[] = [];
    if (prefs.sort && names.includes(prefs.sort.column)) {
      said.push(t('joined.droppedSort', { name: prefs.sort.column }));
      update(key, () => ({ sort: null }));
    }
    if (prefs.groupBy && names.includes(prefs.groupBy)) {
      said.push(t('joined.droppedGroup', { name: prefs.groupBy }));
      update(key, () => ({ groupBy: null, expanded: [] }));
    }
    if (said.length) setLive(said.join(' '));
  };
  const hideColumn = (name: string) => {
    cols.setHidden(name, true);
    if (byName.get(name)?.joined) dropJoined([name]);
  };
  const resetColumns = () => {
    dropJoined(cols.joined);
    cols.reset();
  };
  const onAction = (a: MenuAction, c: ColumnMeta) => {
    const ci = columns.indexOf(c);
    const w = cols.widthOf(c.name);
    if (a === 'asc' || a === 'desc') update(key, () => ({ sort: { column: c.name, dir: a } }));
    else if (a === 'none') update(key, () => ({ sort: null }));
    else if (a === 'group') update(key, () => ({ groupBy: c.name, expanded: [] }));
    else if (a === 'ungroup') update(key, () => ({ groupBy: null, expanded: [] }));
    else if (a === 'hide') hideColumn(c.name);
    else if (a === 'left') moveCol(c, ci - 1);
    else if (a === 'right') moveCol(c, ci + 1);
    else if (a === 'narrower') cols.setWidth(c.name, w - WIDTH_STEP);
    else if (a === 'wider') cols.setWidth(c.name, w + WIDTH_STEP);
    else if (a === 'auto') cols.setWidth(c.name, fit(c, ix.rows.length));
    if (a === 'about' && menu) {
      setMenu({ ...menu, about: true });
      return;
    }
    if (a === 'filter') {
      const head = document.querySelector<HTMLElement>(
        `#cl-grid-${meta.table} [role=columnheader][data-col="${c.name}"]`,
      );
      menuKeepsFocus.current = true;
      setMenu(null);
      if (head) openFilter(c, head, null);
      return;
    }
    setMenu(null);
    // keep the column active where it moved
    requestAnimationFrame(() => {
      gridRef.current?.focus();
      if (a === 'left' || a === 'right')
        gridRef.current?.showColumn(Math.max(0, ci + (a === 'left' ? -1 : 1)));
      if (a === 'hide') gridRef.current?.showColumn(Math.min(ci, columns.length - 2));
    });
  };

  const openFilter = (c: ColumnMeta, el: HTMLElement, keys: Key[] | null) => {
    setMenu(null);
    setFilter({ col: c, rect: anchorAt(el, FILTER_ROOM), keys, at: menuAt, groupKey });
  };
  const focusHeader = (c: ColumnMeta) => {
    const ci = columns.indexOf(c);
    requestAnimationFrame(() => gridRef.current?.focusHeader(Math.max(0, ci)));
  };
  const closeFilter = () => {
    if (filter) focusHeader(filter.col);
    setFilter(null);
  };
  const countOf = (g: Group) => {
    const r = prepared ? evaluate(prepared, g) : null;
    return r?.ok ? r.count : 0;
  };
  /** Write the current group (one of the page's three ways). */
  const write = (next: Group | null) => {
    wrote.current = canonKey(next ?? DEFAULT_GROUP);
    if (next) return setGroup(next);
    resetGroup();
    return true;
  };
  const applyFilter = (next: Group, condition: unknown, from: number, to: number) => {
    if (!write(next)) return false;
    setLive(tf('applied', { condition: describeShown(condition), from, to }));
    closeFilter();
    return true;
  };
  /** After a tag goes, the focus goes to the next tag's button, else the previous one, else the
   * rows switch (its current button); never to the page body. */
  const focusAfterTag = (i: number) =>
    requestAnimationFrame(() => {
      const left = document.querySelectorAll<HTMLElement>('[data-testid=group-tag-remove]');
      const to =
        left[i] ??
        left[i - 1] ??
        document.querySelector<HTMLElement>(
          '[data-testid=scope-switch] button[aria-pressed=true]:not(:disabled)',
        );
      if (to) to.focus();
      else gridRef.current?.focus();
    });
  const removeCondition = (i: number) => {
    const c = topConditions(group)?.[i];
    const next = withoutCondition(group, i);
    if (c === undefined || !write(next)) return;
    setLive(tf('removed', { condition: describeShown(c), from: groupCount, to: countOf(next) }));
    focusAfterTag(i);
  };
  const restoreDefault = () => {
    const from = groupCount;
    write(null);
    setLive(tf('reset', { from, to: countOf(DEFAULT_GROUP) }));
    focusAfterTag(-1);
  };
  // the group changed some other way (the console, a later editor): an open filter closes and
  // says so, and the last "Applied" line, now stale, is cleared
  const seenKey = useRef(groupKey);
  useEffect(() => {
    if (seenKey.current === groupKey) return;
    seenKey.current = groupKey;
    const ours = wrote.current === groupKey;
    wrote.current = null;
    if (ours) return;
    setLive(filterState ? tf('groupChanged') : '');
    setFilter(null);
  }, [groupKey, filterState, tf]);

  const exportCsv = () => {
    // the dataset's own column order until a column is moved (D58 ⑤: ADRS shows its results
    // earlier on screen only)
    const csv = toCsv(ix, detailRows(ordered, groups), cols.csv);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = csvName(STUDY_ID, meta.table);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const onCopy = (r: number[], cols: ColumnMeta[]) => {
    // a block of group rows only has no records to copy (group rows are never copied)
    if (!r.length) {
      setLive(t('copyNothing'));
      return;
    }
    void navigator.clipboard?.writeText(copyText(ix, r, cols)).then(
      () => setLive(t('copied', { cells: r.length * cols.length })),
      () => setLive(t('copyFailed')),
    );
  };

  const valueText = (v: Value) =>
    v === null ? t('group.missing') : groupCol ? gridNames.value(groupCol, v) : String(v);
  const texts: GridTexts = {
    label: t('gridLabel', { table: meta.table, label: meta.label }),
    describe: t('keys'),
    missing: t('cell.missing'),
    event: t('cell.event'),
    censored: t('cell.censored'),
    openSubject: (id) => t('cell.openSubject', { id }),
    groupLabel: (g, value) => t('group.row', { value, records: g.records, subjects: g.subjects }),
    mean: meanText,
    noMean: t('group.noMean'),
    missingGroup: t('group.missing'),
    menu: (name) => t('menu.label', { name }),
    missingNone: t('head.missingNone'),
    missingEmpty: t('head.empty'),
    missingEmptySr: t('head.emptySr'),
    missingLess: t('head.missingLess'),
    missingPct: (pct) => t('head.missingPct', { pct }),
    missingSr: (missing, rows) => t('head.missingSr', { missing, rows }),
    values: (n) => t('head.values', { n }),
    chart: (name, readOnly) => t(readOnly ? 'head.chartReadOnly' : 'head.chart', { name }),
    fromAdsl: t('joined.mark'),
  };

  const showPanel = state.subject !== null && panelOpen;
  // a selected subject filters the table's rows, not the timeline's lanes
  const scopeLocked = state.subject !== null && !timeline;
  useEffect(() => {
    if (showPanel && focusPanel.current) {
      focusPanel.current = false;
      panelRef.current?.focus();
    }
  }, [showPanel, state.subject]);
  const empty = counts.rows === 0;
  const tablesId = 'cl-dt-tables';
  const onTabKey = (e: React.KeyboardEvent, i: number) => {
    const n = layerTables.length;
    const to =
      e.key === 'ArrowRight'
        ? (i + 1) % n
        : e.key === 'ArrowLeft'
          ? (i - 1 + n) % n
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? n - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    const next = layerTables[to]!.meta.table;
    go({ table: next });
    requestAnimationFrame(() => document.getElementById(`cl-dt-tab-${next}`)?.focus());
  };

  // the names of the columns and values, for every part of the page (./names.ts)
  const page = (
    <div
      className={`cl-datapage${showPanel ? ' has-panel' : ''}${showPanel && narrow ? ' is-narrow' : ''}`}
    >
      <div className="cl-datapage__main" hidden={showPanel && narrow}>
        <div className="cl-dt__layers">
          <div
            className="cl-seg"
            role="group"
            aria-label={t('layers.label')}
            data-testid="layer-switch"
          >
            {LAYER_IDS.map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={state.layer === l}
                title={t(`layers.${l}Note`)}
                onClick={() => go({ layer: l, table: DEFAULT_TABLE[l] })}
              >
                {t(`layers.${l}`)}
              </button>
            ))}
          </div>
          <p className="cl-dt__layernote">{t(`layers.${state.layer}Note`)}</p>
        </div>
        <div
          className="cl-dt__tabs"
          role="tablist"
          aria-label={t('tablesLabel', { layer: t(`layers.${state.layer}`) })}
          data-testid="table-tabs"
        >
          {layerTables.map((x, i) => {
            const n = failed || wait ? null : countFor(x.index, scope, state.subject);
            const on = x.meta.table === state.table;
            return (
              <button
                key={x.meta.table}
                id={`cl-dt-tab-${x.meta.table}`}
                type="button"
                role="tab"
                aria-selected={on}
                aria-controls={tablesId}
                tabIndex={on ? 0 : -1}
                className="cl-dt__tab"
                title={x.meta.label}
                onClick={() => go({ table: x.meta.table })}
                onKeyDown={(e) => onTabKey(e, i)}
                data-table={x.meta.table}
                data-count={n ?? ''}
              >
                <span className="cl-dt__tabname">{x.meta.table}</span>
                <span className="cl-dt__tabcount">{n === null ? '–' : format.number(n)}</span>
              </button>
            );
          })}
        </div>
        <div
          id={tablesId}
          role="tabpanel"
          aria-labelledby={`cl-dt-tab-${state.table}`}
          className="cl-dt__panel"
          // how many distributions the headers asked the engine for (the tests count them)
          data-dist-requests={dists.size + joinedDists.size}
        >
          <div className="cl-dt__about">
            <p className="cl-dt__what">
              <strong>
                <code>{meta.table}</code> {meta.label}.
              </strong>{' '}
              {t(`tables.${meta.table}`)}
            </p>
            <p className="cl-dt__shape" data-testid="table-shape">
              {t('shape', {
                keys: meta.keys.join(', ') || '—',
                rows: wait ? (grid.records.get(key) ?? 0) : counts.total,
                cols: meta.columns.length,
              })}
            </p>
          </div>
          {notice ? (
            <p className="cl-dt__notice" role="status" data-testid="var-notice">
              {notice}
            </p>
          ) : null}
          <div className="cl-dt__grouprow" data-testid="group-row">
            <div
              className="cl-seg"
              role="group"
              aria-label={t('toolbar.scope')}
              title={scopeLocked ? t('toolbar.scopeDisabled') : undefined}
              data-testid="scope-switch"
            >
              {(['group', 'all'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={scopeLocked ? false : state.scope === s}
                  aria-disabled={scopeLocked ? true : undefined}
                  disabled={scopeLocked}
                  onClick={() => go({ scope: s })}
                >
                  {t(`toolbar.scope_${s}`)}
                </button>
              ))}
            </div>
            <GroupBar
              group={group}
              isDefault={isDefault}
              describe={describe}
              describeTag={describeTag}
              codes={headers === 'name'}
              onRemove={removeCondition}
              onReset={restoreDefault}
            />
          </div>
          <div className="cl-dt__toolbar" data-testid="toolbar">
            {hasTimeline(state.layer, state.table) ? (
              <div
                className="cl-seg"
                role="group"
                aria-label={tl('view.label')}
                data-testid="view-switch"
              >
                {(['table', 'timeline'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={state.view === v}
                    onClick={() => go({ view: v })}
                    // fetch the timeline's code as soon as it is likely to be wanted
                    onPointerEnter={v === 'timeline' ? timelineCode.prefetch : undefined}
                    onFocus={v === 'timeline' ? timelineCode.prefetch : undefined}
                    data-view={v}
                  >
                    {tl(`view.${v}`)}
                  </button>
                ))}
              </div>
            ) : null}
            {timeline ? (
              <label className="cl-dt__select">
                <span>{tl('sort.label')}</span>
                <select
                  value={laneSort}
                  onChange={(e) => setLaneSort(e.target.value as LaneSort)}
                  data-testid="lane-sort"
                >
                  {LANE_SORTS.map((k) => (
                    <option key={k} value={k}>
                      {tl(`sort.${k}`)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                <div
                  className="cl-seg"
                  role="group"
                  aria-label={t('toolbar.headers')}
                  data-testid="header-switch"
                >
                  {(['label', 'name'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={headers === m}
                      onClick={() => useGridPrefs.getState().setHeaders(m)}
                    >
                      {t(`toolbar.headers_${m}`)}
                    </button>
                  ))}
                </div>
                <label className="cl-dt__select">
                  <span>{t('toolbar.groupBy')}</span>
                  <select
                    value={prefs.groupBy ?? ''}
                    onChange={(e) =>
                      update(key, () => ({ groupBy: e.target.value || null, expanded: [] }))
                    }
                    data-testid="group-by"
                  >
                    <option value="">{t('toolbar.groupNone')}</option>
                    {[...meta.columns, ...joined].map((c) => (
                      <option key={c.name} value={c.name}>
                        {headers === 'label'
                          ? c.joined
                            ? `${gridNames.column(c)} (${c.name}, ${t('joined.mark')})`
                            : `${gridNames.column(c)} (${c.name})`
                          : c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <ColumnsPopover
                  columns={meta.columns}
                  joinable={meta.joinable}
                  hidden={cols.hidden}
                  joined={cols.joined}
                  pinned={pinnedNames}
                  headers={headers}
                  onToggle={(n, show) => (show ? cols.setHidden(n, false) : hideColumn(n))}
                  onShowAll={cols.showAll}
                  onReset={resetColumns}
                />
                <button
                  type="button"
                  className="cl-tbtn"
                  onClick={exportCsv}
                  disabled={wait || !view.exportable}
                  data-testid="export-csv"
                >
                  {t('toolbar.export')}
                </button>
              </>
            )}
            {state.subject ? (
              <span className="cl-dt__marker" data-testid="subject-marker">
                <span>{t('toolbar.subject', { id: shortId(state.subject) })}</span>
                {!panelOpen ? (
                  <button
                    type="button"
                    className="cl-linkbtn"
                    onClick={() => openSubject(state.subject!)}
                    data-testid="panel-reopen"
                  >
                    {t('toolbar.reopen')}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="cl-icon-btn"
                  aria-label={t('toolbar.clearSubject')}
                  onClick={clearSubject}
                  data-testid="subject-clear"
                >
                  <CloseIcon />
                </button>
              </span>
            ) : null}
          </div>
          {timeline ? (
            <p className="cl-dt__intro" data-testid="timeline-intro">
              {tl('intro')}
            </p>
          ) : null}
          {wait ? (
            <>
              {/* the count line's room: the same sentence with the table's record count, hidden, so
                  the table comes where the block is at every width */}
              <p className="cl-dt__count" aria-hidden="true" style={{ visibility: 'hidden' }}>
                {countLine({
                  rows: grid.records.get(key) ?? 0,
                  subjects: grid.subjects.size,
                  total: grid.records.get(key) ?? 0,
                })}
              </p>
              <LayersWait failed={layersFailed} testId="layers" />
            </>
          ) : failed ? (
            <p className="cl-dt__empty" role="alert" data-testid="group-error">
              {t('groupError')}
            </p>
          ) : timeline && code.state === 'failed' ? (
            <Failed onRetry={code.retry} timedOut={code.timedOut} testId="timeline-failed" />
          ) : timeline && !TimelineView ? (
            <Loading className="cl-tl cl-tl--loading" testId="timeline-loading" />
          ) : timeline && TimelineView ? (
            <TimelineView
              ref={timelineRef}
              adsl={table.index.rows}
              adrsOf={adrsOf}
              scope={scope}
              sort={laneSort}
              selected={state.subject}
              armStyle={grid.colours.armStyle}
              onSubject={openSubject}
              onEscape={() => {
                if (showPanel) {
                  closePanel();
                  return true;
                }
                return false;
              }}
            />
          ) : (
            <>
              <p
                className="cl-dt__count"
                data-testid="count-line"
                data-rows={counts.rows}
                data-subjects={counts.subjects}
                data-total={counts.total}
                aria-live="polite"
              >
                {countLine(counts)}
              </p>
              {empty ? (
                <div className="cl-dt__empty" data-testid="empty-state">
                  {state.subject ? (
                    <p>{t('emptySubject', { id: shortId(state.subject), table: meta.table })}</p>
                  ) : state.scope === 'group' ? (
                    <>
                      <p>
                        {groupEmpty
                          ? t('emptyGroupNone')
                          : t('emptyGroup', { table: meta.table, total: counts.total })}
                      </p>
                      <button
                        type="button"
                        className="cl-button"
                        onClick={() => go({ scope: 'all' })}
                        data-testid="show-all"
                      >
                        {t('showAll')}
                      </button>
                    </>
                  ) : (
                    <p>{t('emptyTable', { table: meta.table })}</p>
                  )}
                </div>
              ) : null}
            </>
          )}
          {timeline || wait ? null : (
            <Grid
              ref={gridRef}
              id={`cl-grid-${meta.table}`}
              index={ix}
              columns={columns}
              widths={widths}
              pinned={noPin ? 0 : cols.pinned}
              lines={view.lines}
              groups={groups}
              expanded={expanded}
              scales={scales}
              sort={prefs.sort}
              headers={headers}
              colours={grid.colours}
              highlight={mark?.key === key ? mark.column : null}
              heads={heads}
              texts={texts}
              groupValue={valueText}
              onSort={sortNext}
              onToggle={(g) =>
                update(key, (p) => {
                  const id = groupId(g.key);
                  return {
                    expanded: p.expanded.includes(id)
                      ? p.expanded.filter((x) => x !== id)
                      : [...p.expanded, id],
                  };
                })
              }
              onSubject={openSubject}
              onMenu={(col, el) => {
                setFilter(null);
                menuKeepsFocus.current = false;
                setMenu({ col, rect: anchorAt(el), about: false, at: menuAt });
              }}
              onFilter={openFilter}
              onResize={(col, w) => cols.setWidth(col.name, w)}
              onMove={moveCol}
              onCopy={onCopy}
              onEscape={() => {
                if (showPanel) {
                  closePanel();
                  return true;
                }
                return false;
              }}
            />
          )}
          <p className="cl-dt__live" aria-live="polite" data-testid="grid-live">
            {live}
          </p>
        </div>
      </div>
      {showPanel ? (
        <SubjectPanel
          ref={panelRef}
          grid={grid}
          layersFailed={layersFailed}
          usubjid={state.subject!}
          narrow={narrow}
          onClose={closePanel}
          onForm={(form) => go({ layer: 'cdash', table: form })}
        />
      ) : null}
      {menu && !menu.about ? (
        <ColumnMenu
          col={menu.col}
          rect={menu.rect}
          pinned={pinnedNames.includes(menu.col.name)}
          sorted={prefs.sort?.column === menu.col.name ? prefs.sort.dir : null}
          grouped={prefs.groupBy === menu.col.name}
          first={columns.indexOf(menu.col) <= pinnedNames.length}
          last={columns.indexOf(menu.col) === columns.length - 1}
          // nothing to choose from while no row is shown
          filterable={hasDistribution(menu.col) && counts.rows > 0}
          onAction={(a) => onAction(a, menu.col)}
          onClose={() =>
            // the menu also closes when "About this variable" replaces it: keep that one
            setMenu((m) => {
              if (m?.about) return m;
              if (menuKeepsFocus.current) menuKeepsFocus.current = false;
              else requestAnimationFrame(() => gridRef.current?.focus());
              return null;
            })
          }
        />
      ) : null}
      {filter && prepared ? (
        <FilterPopover
          key={`${filter.col.name}|${filterMode}`}
          col={filter.col}
          rect={filter.rect}
          prepared={prepared}
          group={group}
          groupCount={groupCount}
          mode={filterMode}
          shown={shownGroup}
          ext={extents.get(filter.col.name) ?? joinedExtents.get(filter.col.name) ?? null}
          initial={filter.keys}
          colours={grid.colours}
          describe={describe}
          onApply={applyFilter}
          onClose={closeFilter}
        />
      ) : null}
      {menu?.about ? (
        <AboutVariable
          col={menu.col}
          rect={menu.rect}
          specs={lineage}
          onClose={() => {
            setMenu(null);
            requestAnimationFrame(() => gridRef.current?.focus());
          }}
        />
      ) : null}
    </div>
  );
  return <GridNamesProvider value={gridNames}>{page}</GridNamesProvider>;
}

function ColumnsPopover({
  columns,
  joinable,
  hidden,
  joined,
  pinned,
  headers,
  onToggle,
  onShowAll,
  onReset,
}: {
  columns: ColumnMeta[];
  /** Columns that can be joined from ADSL (none outside the record-level ADaM tables). */
  joinable: ColumnMeta[];
  hidden: string[];
  /** Joined columns shown. */
  joined: string[];
  pinned: string[];
  headers: 'label' | 'name';
  onToggle: (name: string, show: boolean) => void;
  onShowAll: () => void;
  onReset: () => void;
}) {
  const t = useTranslations('grid.toolbar');
  const tj = useTranslations('grid.joined');
  const shown = useGridNames();
  const item = (c: ColumnMeta, checked: boolean, disabled: boolean) => (
    <li key={c.name}>
      <label className="cl-check">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onToggle(c.name, e.target.checked)}
          data-col={c.name}
        />
        <code>{c.joined ?? c.name}</code>
        {headers === 'label' ? <span className="cl-colpop__label">{shown.column(c)}</span> : null}
      </label>
    </li>
  );
  // where the button is when the popover opens (the page is scrolled first so that the lists
  // have room below it)
  const [rect, setRect] = useState<DOMRect | null>(null);
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="cl-tbtn"
          onClick={(e) => setRect(anchorAt(e.currentTarget, FILTER_ROOM))}
          data-testid="columns-button"
        >
          {t('columns')}
          {hidden.length ? (
            <span className="cl-tbtn__n">{t('hiddenCount', { count: hidden.length })}</span>
          ) : null}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="cl-colpop"
          // below its button and never over it, as wide as the window allows (up to 360 px),
          // shifted sideways to stay inside the window; when the space below is short the lists
          // scroll
          {...(rect ? below(rect, Math.min(COLPOP_WIDTH, window.innerWidth - 16)) : {})}
          data-testid="columns-popover"
        >
          <div className="cl-colpop__tools">
            <button type="button" className="cl-linkbtn" onClick={onShowAll}>
              {t('showAllColumns')}
            </button>
            <button
              type="button"
              className="cl-linkbtn"
              onClick={onReset}
              data-testid="reset-columns"
            >
              {t('resetColumns')}
            </button>
          </div>
          <ul className="cl-colpop__list">
            {columns.map((c) => item(c, !hidden.includes(c.name), pinned.includes(c.name)))}
          </ul>
          {joinable.length ? (
            <section
              className="cl-colpop__joined"
              aria-labelledby="cl-colpop-joined"
              data-testid="columns-joined"
            >
              <h3 id="cl-colpop-joined" className="cl-colpop__head">
                {tj('section')}
              </h3>
              <p className="cl-colpop__note">{tj('sectionNote')}</p>
              <ul className="cl-colpop__list">
                {joinable.map((c) => item(c, joined.includes(c.name), false))}
              </ul>
            </section>
          ) : null}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
