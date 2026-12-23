'use client';

/**
 * The Dashboard page: the reader's one dashboard (`builder/dashboard.ts`), or the default preset
 * when the reader has never changed it. From 1024 px the tiles sit on a grid (`DashboardGrid`):
 * a tile moves by its handle and is resized by its lower right corner, or by the buttons behind
 * the handle (keyboard); the place is kept when the reader lets go. Below 1024 px the tiles are
 * one column in the grid's reading order, without handles, and nothing is written. "Start from
 * a preset" replaces the dashboard, "Reset" puts the default preset back, "Remove" takes one
 * tile off; each says so with "Undo" for 10 s. "Pin to top" (behind the handle) keeps a tile at
 * the top of the grid. Every tile is counted for the current group of its own data: the trial's
 * tiles for the trial's group, the cohort's tiles (Step 44b) for the cohort's; titles, captions and
 * methods are written from each stored request or view in the language shown. With a cohort tile
 * on the dashboard, every tile is marked with its data and a line under the head says which group
 * each data counts; the cohort's code and worker are loaded then only (`rwd/CohortTile.tsx`).
 * Entries the stored value has that this version cannot show are kept and said, with a way to
 * remove them. Nothing is shown before the dashboard has been read.
 */
import { useFormatter, useTranslations } from 'next-intl';
import { Popover } from 'radix-ui';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { Link } from '../../i18n/navigation';
import { binsFit, configOf, fromBody, runProblem, writeParams } from '../builder/config.ts';
import { run } from '../../engine/aggregate/index.ts';
import { useData } from '../data/store';
import { useGroup } from '../data/group';
import { compose } from '../views/registry';
import {
  GRID_COLS,
  isCohort,
  pinnedIds,
  presetDash,
  type ChartTile,
  type CohortRef,
  type Entry,
  type Place,
  type Tile,
  type ViewRef,
} from '../builder/dashboard.ts';
import type { RwdHashes } from '../data/rwd-protocol';
import { useRwd } from '../data/rwd-state';
import { evaluate } from '../../engine/query/index.ts';
import { Failed, loader, useCode, type Code } from '../timeline/load';
import { DEFAULT_PRESET, PRESET_IDS, type PresetId } from '../builder/presets.ts';
import {
  dropHeldFromDashboard,
  pinOnDashboard,
  placeOnDashboard,
  pruneDashboard,
  removeFromDashboard,
  replaceDashboard,
  restoreToDashboard,
  undoDashboard,
  useDashboard,
  useDashboardSync,
} from '../builder/store';
import { chartCaption, chartMethod, chartTitle } from '../builder/texts.ts';
import { useChartKit } from '../charts/useChartKit';
import { useTablet } from '../charts/useNarrow';
import { FixedTile, useViewTitle } from '../dashboard/FixedTile';
import { cohortHref, COHORT_TILE, viewHref } from '../dashboard/views';
import { COMPETING_RESERVE, GENOMICS_RESERVE, RESERVE } from '../analysis/reserve';
import type { Reserve } from '../views/ViewTile';
import { KM_HEIGHT } from '../charts/layout';
import {
  freeColumns,
  GAP_PX,
  isMove,
  readingOrder,
  ROW_PX,
  step,
  STEPS,
  where,
  type Step,
} from '../dashboard/arrange';
import type { Body } from '../views/registry';
import { ViewTile } from '../views/ViewTile';
import { DataTile } from '../views/DataTile';
import { termEntries } from '../components/Term';
import { COHORT_RESERVE } from '../rwd/reserves';
import { CloseIcon, DestIcon } from '../components/icons';
import { IconButton } from '../components/IconButton';
import { Tooltip } from '../components/Tooltip';
import { GroupNotice } from '../group/GroupNotice';
import { PageHead } from './PageHead';

/** Four arrows: a tile's handle on the grid (move, resize). Kept here, not with the shared icons,
 * so the other pages' code stays as it was. */
const MoveIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M8 2v12M2 8h12M6 4l2-2 2 2M6 12l2 2 2-2M4 6 2 8l2 2M12 6l2 2-2 2" />
  </svg>
);
/** A pin: the handle of a tile pinned to the top. */
const PinIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M6 2h4M7 2v5L4.5 9.5h7L9 7V2M8 9.5V14" />
  </svg>
);

/** A fixed view drawn by the page's own component at its own height: in the one column of a
 * narrow page it keeps that page's reserved height. The Charts page's examples are charts. */
const LIST_RESERVE: Partial<Record<ViewRef['view'], Reserve>> = {
  km: RESERVE.km,
  tte: RESERVE.tte,
  forest: RESERVE.forest,
  response: RESERVE.response,
  borbar: RESERVE.borbar,
  flow: RESERVE.flow,
  aebutterfly: RESERVE.aebutterfly,
  cif: COMPETING_RESERVE.cif,
  cutpoint: COMPETING_RESERVE.cutpoint,
  oncoprint: GENOMICS_RESERVE.oncoprint,
  lollipop: GENOMICS_RESERVE.lollipop,
};
/** Whether a tile is drawn as a chart of the builder (its height from its cell). */
const isChart = (tile: Tile) =>
  tile.view === 'chart' || tile.view === 'age' || tile.view === 'enrolment';

/** The cohort's tiles (and their worker), loaded only when the dashboard has one. */
const cohortCode = loader(() => import('../rwd/CohortTile'));
type CohortCode = Code<typeof import('../rwd/CohortTile')>;

const UNDO_MS = 10_000;
/** A chart's height in the one column of a narrow page (at least), and the room kept there for a
 * legend of three lines. */
const LIST_HEIGHT = 300;
const LEGEND_PX = 78;

type Undo =
  | {
      kind: 'removed';
      tile: Tile;
      at: number;
      place: Place;
      before: string | null;
      after: string | null;
    }
  | { kind: 'replaced' | 'reset' | 'held'; before: string | null; after: string | null };

/** The Charts page's address of a stored chart (its request is always one the builder makes). */
function chartsHref(tile: ChartTile) {
  const c = configOf(tile.body, tile.draw);
  const q = c ? writeParams(c) : '';
  return q ? { pathname: '/charts', query: Object.fromEntries(new URLSearchParams(q)) } : '/charts';
}

export function DashboardPage({ expected }: { expected: RwdHashes }) {
  const t = useTranslations('dashboard');
  const tb = useTranslations('builder');
  const names = useChartKit().labels.field;
  useDashboardSync(true);
  const dash = useDashboard((s) => s.dash);
  const loaded = useDashboard((s) => s.loaded);
  const unavailable = useDashboard((s) => s.unavailable);
  const newer = useDashboard((s) => s.newer);
  const notice = useDashboard((s) => s.notice);
  const gen = useDashboard((s) => s.gen);
  const narrow = useTablet();
  // the grid's code (dragging, resizing): only for the wide page, where the grid is drawn; asked
  // for at once, so it is there before the tiles' charts are drawn (Step 56b)
  const gridCode = useCode(grid, loaded && !narrow && dash.tiles.length > 0);
  const [undo, setUndo] = useState<Undo | null>(null);
  // a counter with the text, so the same sentence twice is read out twice
  const [status, setStatus] = useState<{ text: string; n: number } | null>(null);
  const say = (text: string) => setStatus((s) => ({ text, n: (s?.n ?? 0) + 1 }));
  const [presetsOpen, setPresetsOpen] = useState(false);
  // the preset list's one Tab stop (roving tabindex): the arrow keys, Home and End move it, as
  // in the Pipeline page's layer tabs; the first preset each time the list opens
  const [presetAt, setPresetAt] = useState(0);
  const onPresetKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const n = PRESET_IDS.length;
    const to =
      e.key === 'ArrowDown' || e.key === 'ArrowRight'
        ? (i + 1) % n
        : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
          ? (i - 1 + n) % n
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? n - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    setPresetAt(to);
    e.currentTarget
      .closest('ul')
      ?.querySelectorAll<HTMLButtonElement>('.cl-dash__choice')
      [to]?.focus();
  };
  const undoRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const presetsRef = useRef<HTMLButtonElement>(null);
  const resetRef = useRef<HTMLButtonElement>(null);
  const dragged = useRef(false);
  const prepared = useData((s) => s.prepared);
  // the cohort's code and data: only for a dashboard with a cohort tile (F1)
  const mixed = loaded && dash.tiles.some(isCohort);
  const cohort = useCode(cohortCode, mixed);
  // once the data is there: a stored width that would make more than 1,000 bins over the whole
  // data (the builder never adds one) is a tile that cannot be read
  useEffect(() => {
    if (prepared && loaded)
      pruneDashboard((tile) => tile.view === 'chart' && !binsFit(prepared, tile.body));
  }, [prepared, loaded]);
  const focusTo = useRef<string | null>(null);
  const tileRefs = useRef(new Map<string, HTMLAnchorElement>());

  useEffect(() => {
    if (!undo) return;
    const id = window.setTimeout(() => {
      // Undo goes away: if it had the focus, the status line takes it
      if (document.activeElement === undoRef.current) statusRef.current?.focus();
      setUndo(null);
    }, UNDO_MS);
    return () => window.clearTimeout(id);
  }, [undo]);
  useEffect(() => {
    const id = focusTo.current;
    if (id === null) return;
    const el =
      id === 'undo'
        ? undoRef.current
        : id === 'status'
          ? statusRef.current
          : id === 'presets'
            ? presetsRef.current
            : id === 'reset'
              ? resetRef.current
              : tileRefs.current.get(id);
    // a tile put back appears a render of the grid later: its link takes the focus as it mounts
    if (!el) return;
    focusTo.current = null;
    el.focus();
  });

  const failed = (error: string) => say(t(`failed.${error}`));
  const remove = (tile: Tile) => {
    const at = dash.tiles.findIndex((x) => x.id === tile.id);
    const e = dash.layout.find((x) => x.id === tile.id)!;
    const r = removeFromDashboard(tile.id);
    if (!r.ok) return failed(r.error);
    const place = { x: e.x, y: e.y, w: e.w, h: e.h };
    setUndo({ kind: 'removed', tile, at, place, before: r.before, after: r.after });
    say(t('removed'));
    focusTo.current = 'undo';
  };
  const dropHeld = () => {
    const r = dropHeldFromDashboard();
    if (!r.ok) return failed(r.error);
    setUndo({ kind: 'held', before: r.before, after: r.after });
    say(t('heldRemoved'));
    focusTo.current = 'undo';
  };
  const pin = (tile: Tile, on: boolean) => {
    const r = pinOnDashboard(tile.id, on);
    if (!r.ok) return failed(r.error);
    // a later change of the reader's own ends the offer to undo the one before
    if (r.after !== r.before) setUndo(null);
    say(on ? t('pin.done') : t('pin.undone'));
    if (on) keepInView(0);
  };
  const replace = (id: PresetId, kind: 'replaced' | 'reset') => {
    const r = replaceDashboard(presetDash(id));
    if (!r.ok) {
      // a preset chosen in the list: the list closes, the focus goes back to its button (a reset
      // keeps the focus on its own button)
      if (kind === 'replaced') focusTo.current = 'presets';
      return failed(r.error);
    }
    setUndo({ kind, before: r.before, after: r.after });
    say(kind === 'reset' ? t('wasReset') : t('replaced', { name: t(`presets.${id}.name`) }));
    focusTo.current = 'undo';
  };
  const doUndo = () => {
    if (!undo) return;
    let r = undoDashboard(undo.after, undo.before);
    // a tile removed here comes back even when the dashboard changed since, at its place
    if (!r.ok && r.error === 'changed' && undo.kind === 'removed')
      r = restoreToDashboard(undo.tile, undo.at, undo.place);
    setUndo(null);
    if (!r.ok) {
      // Undo goes away either way (a refused undo cannot be tried again with a value the
      // dashboard no longer has): the status line, which says why, takes the focus
      focusTo.current = 'status';
      return failed(r.error);
    }
    say(undo.kind === 'removed' ? t('restored') : t('undone'));
    focusTo.current =
      undo.kind === 'removed'
        ? undo.tile.id
        : undo.kind === 'reset'
          ? 'reset'
          : undo.kind === 'held'
            ? 'status'
            : 'presets';
  };
  /** The tile's place once kept, or null (refused, or the tile is gone). */
  const placed = (layout: Entry[], id: string, s: Step | 'drag' | 'resize'): Entry | null => {
    const r = placeOnDashboard(layout);
    if (!r.ok) {
      failed(r.error);
      return null;
    }
    // a later change of the reader's own ends the offer to undo the one before (it would undo
    // this one too)
    if (r.after !== r.before) setUndo(null);
    const e = r.dash.layout.find((x) => x.id === id);
    if (!e) return null;
    const w = where(r.dash.layout, id);
    // a move that leaves empty columns beside the tile says that "Wider" fills them (D53 ①; a
    // move never changes a size)
    const free = freeColumns(r.dash.layout, id);
    say(
      s === 'drag' || (s !== 'resize' && isMove(s))
        ? free > 0
          ? t('arrange.movedGap', { row: w.row, col: w.col, n: free })
          : t('arrange.moved', { row: w.row, col: w.col })
        : t('arrange.sized', { w: w.w, cols: GRID_COLS, h: w.h }),
    );
    return e;
  };
  const arrange = (tile: Tile, s: Step) => {
    const next = step(dash.layout, tile, s, pinnedIds(dash.tiles));
    if (next === 'pinned') return say(t('pin.inTheWay'));
    if (!next) return say(t(`arrange.no.${s}`));
    const e = placed(next, tile.id, s);
    if (e) keepInView(e.y);
  };

  const readNote =
    notice?.kind === 'read'
      ? notice.problem.kind === 'discarded'
        ? t('discarded')
        : t('dropped', { n: notice.problem.count })
      : null;
  const held = loaded ? dash.held.length : 0;
  const labels = {
    open: t('openInCharts'),
    remove: t('remove'),
    title: (b: Body) => chartTitle(b, tb, names),
    caption: (b: Body) => chartCaption(b, tb, names),
    method: (b: Body) => chartMethod(b, tb),
  };
  const tile = (x: Tile, grid: boolean) => (
    <DashTile
      key={x.id}
      tile={x}
      rows={dash.layout.find((e) => e.id === x.id)?.h ?? 11}
      grid={grid}
      linkRef={(el) => {
        if (el) tileRefs.current.set(x.id, el);
        else tileRefs.current.delete(x.id);
        if (el && focusTo.current === x.id) {
          focusTo.current = null;
          el.focus();
        }
      }}
      onRemove={() => remove(x)}
      onStep={(s) => arrange(x, s)}
      onPin={(on) => pin(x, on)}
      mixed={mixed}
      cohort={cohort}
      expected={expected}
      onGrip={(e) => {
        // a drag ends with a click on the handle: it does not open the buttons
        if (dragged.current) {
          dragged.current = false;
          e.preventDefault();
        }
      }}
      onGripDown={() => {
        dragged.current = false;
      }}
      labels={labels}
    />
  );

  return (
    <>
      <PageHead pageKey="dashboard" listIntro />
      <GroupNotice />
      <div className="cl-stack cl-dash-page" aria-busy={!loaded || undefined}>
        {readNote || unavailable ? (
          <p className="cl-dash__notice" role="status" data-testid="dash-notice">
            {unavailable ? t('unavailable') : readNote}
          </p>
        ) : null}
        {loaded && newer ? (
          <p className="cl-dash__notice" data-testid="dash-newer">
            {t('newer')}
          </p>
        ) : null}
        {held ? (
          <p className="cl-dash__notice" data-testid="dash-held">
            {t('held', { n: held })}{' '}
            <button
              type="button"
              className="cl-textbtn"
              onClick={dropHeld}
              data-testid="dash-held-remove"
            >
              {t('heldRemove', { n: held })}
            </button>
          </p>
        ) : null}
        {mixed ? <DataGroups cohort={cohort} expected={expected} /> : null}
        {loaded ? (
          <div className="cl-dash__bar" data-testid="dash-bar">
            <Popover.Root
              open={presetsOpen}
              onOpenChange={(open) => {
                if (open) setPresetAt(0);
                setPresetsOpen(open);
              }}
            >
              <Popover.Trigger asChild>
                <button
                  type="button"
                  ref={presetsRef}
                  className="cl-add__btn"
                  data-testid="dash-presets"
                >
                  {t('presets.title')}
                </button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  className="cl-method cl-dash__menu"
                  side="bottom"
                  align="start"
                  sideOffset={6}
                  collisionPadding={8}
                  aria-label={t('presets.title')}
                  data-testid="dash-presets-menu"
                  onCloseAutoFocus={(e) => {
                    if (focusTo.current) e.preventDefault();
                  }}
                >
                  <p>{t('presets.hint')}</p>
                  <ul>
                    {PRESET_IDS.map((id, i) => (
                      <li key={id}>
                        <button
                          type="button"
                          className="cl-dash__choice"
                          tabIndex={i === presetAt ? 0 : -1}
                          onKeyDown={(e) => onPresetKey(e, i)}
                          onFocus={() => setPresetAt(i)}
                          data-testid={`dash-preset-${id}`}
                          onClick={() => {
                            // `replace` says where the focus goes: Undo, or back to the button
                            replace(id, 'replaced');
                            setPresetsOpen(false);
                          }}
                        >
                          <strong>
                            {t(`presets.${id}.name`)}
                            {id === DEFAULT_PRESET ? ` · ${t('presets.default')}` : ''}
                          </strong>
                          <span>{t(`presets.${id}.about`)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
            <button
              type="button"
              ref={resetRef}
              className="cl-textbtn"
              onClick={() => replace(DEFAULT_PRESET, 'reset')}
              title={t('resetHint')}
              data-testid="dash-reset"
            >
              {t('reset')}
            </button>
          </div>
        ) : null}
        <div
          className="cl-dash__status"
          role="status"
          data-testid="dash-status"
          ref={statusRef}
          tabIndex={-1}
        >
          {status ? <span key={status.n}>{status.text}</span> : null}
          {undo ? (
            <button
              type="button"
              ref={undoRef}
              className="cl-textbtn"
              onClick={doUndo}
              data-testid="dash-undo"
            >
              {t('undo')}
            </button>
          ) : null}
        </div>
        {!loaded ? null : dash.tiles.length === 0 ? (
          <div className="cl-panel cl-dash__empty" data-testid="dash-empty">
            <p>{t('empty')}</p>
            <Link href="/charts" className="cl-dash__link">
              {t('toCharts')}
            </Link>
          </div>
        ) : narrow ? (
          <div
            className="cl-dash"
            data-testid="dash-grid"
            data-mode="list"
            data-count={dash.tiles.length}
          >
            {readingOrder(dash.tiles, dash.layout).map((x) => tile(x, false))}
          </div>
        ) : (
          <div
            data-testid="dash-grid"
            data-mode="grid"
            data-count={dash.tiles.length}
            data-grid={gridCode.state}
            // the grid's height while its code mounts (it draws nothing until it has measured)
            style={{ minHeight: gridHeight(dash.layout) }}
          >
            {gridCode.state !== 'ready' ? (
              <StaticGrid tiles={dash.tiles} layout={dash.layout} render={(x) => tile(x, true)} />
            ) : (
              <gridCode.mod.DashboardGrid
                gen={gen}
                tiles={dash.tiles}
                layout={dash.layout}
                render={(x) => tile(x, true)}
                onPlace={(layout, how, id) => {
                  placed(layout, id, how);
                  // the click that ends a drag on the handle comes first; one released elsewhere
                  // has none, and the next click on a handle must open its steps
                  if (how === 'drag')
                    window.setTimeout(() => {
                      dragged.current = false;
                    }, 0);
                }}
                onDragStart={() => {
                  dragged.current = true;
                }}
              />
            )}
          </div>
        )}
      </div>
    </>
  );
}

/** The grid's code (react-grid-layout), loaded for the wide page only (Step 56b). */
const grid = loader(() => import('../dashboard/DashboardGrid'));

/** The grid's height: its rows and the gaps between them. */
const gridHeight = (layout: readonly Entry[]) => {
  const rows = Math.max(0, ...layout.map((e) => e.y + e.h));
  return rows ? rows * ROW_PX + (rows - 1) * GAP_PX : 0;
};

/**
 * The tiles where the grid places them, before the grid's code is there or when it could not be
 * loaded: the same six columns, rows and gaps (CSS grid), so nothing moves when it arrives. The
 * handles' steps work (they write the layout); dragging and resizing wait for the code.
 */
function StaticGrid({
  tiles,
  layout,
  render,
}: {
  tiles: readonly Tile[];
  layout: readonly Entry[];
  render: (tile: Tile) => ReactNode;
}) {
  return (
    <div className="cl-dash-grid cl-dash-grid--static" data-testid="dash-static">
      {tiles.map((t) => {
        const e = layout.find((x) => x.id === t.id);
        return e ? (
          <div
            key={t.id}
            className="cl-dash__cell"
            data-testid={`dash-cell-${t.id}`}
            style={{ gridColumn: `${e.x + 1} / span ${e.w}`, gridRow: `${e.y + 1} / span ${e.h}` }}
          >
            {render(t)}
          </div>
        ) : null;
      })}
    </div>
  );
}

/** The room left for the chart in a tile that fills its grid cell: the tile's body, which the
 * grid's CSS sizes from the cell (it does not depend on the chart, so this never loops). */
interface Room {
  w: number;
  h: number;
  top: number;
  extra: number;
}
function useRoom(deps: unknown) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<Room | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const body = el.querySelector<HTMLElement>('.cl-tile__body');
    const main = el.querySelector<HTMLElement>('[data-testid=tile-main]');
    const section = el.querySelector<HTMLElement>('section');
    if (!body || !main || !section) return;
    // `top`: the title, caption and controls above the legend and chart, measured once per width
    // (a caption that changes when the data arrives then takes room from the chart, and the
    // page does not move)
    // `extra`: what the body holds besides the chart (a KM risk table), which does not depend on
    // the chart's height either. The body's content is looked up at each measure: it changes
    // with the data (a note for an empty group, then the chart again), and the observers follow
    // it (Step 44b, review M2)
    const content = () => body.firstElementChild as HTMLElement | null;
    const measure = () =>
      setRoom((r) => {
        const w = Math.floor(body.clientWidth);
        const h = Math.floor(body.clientHeight);
        const scroll = content();
        const plot = body.querySelector<HTMLElement>('.cl-tile__plot');
        const extra = plot && scroll ? Math.max(0, scroll.scrollHeight - plot.offsetHeight) : 0;
        const top =
          r && r.w === w
            ? r.top
            : Math.ceil(main.getBoundingClientRect().top - section.getBoundingClientRect().top);
        return r && r.w === w && r.h === h && r.extra === extra ? r : { w, h, top, extra };
      });
    const ro = new ResizeObserver(measure);
    const mo = new MutationObserver(() => {
      bind();
      measure();
    });
    const bind = () => {
      ro.disconnect();
      mo.disconnect();
      ro.observe(body);
      ro.observe(section);
      mo.observe(body, { childList: true });
      const scroll = content();
      if (scroll) {
        mo.observe(scroll, { childList: true });
        ro.observe(scroll);
        if (scroll.firstElementChild) ro.observe(scroll.firstElementChild);
      }
    };
    measure();
    bind();
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [deps]);
  return [box, room] as const;
}

/** A tile's height in the one column of a narrow page: as on the grid (its rows), and at least
 * what its title, caption and controls take, with room for a legend of three lines and a chart of
 * 300 px. Known before the data arrives, so the page does not move when the charts come. */
function listHeight(rows: number, room: { top: number } | null) {
  const grid = rows * ROW_PX + (rows - 1) * GAP_PX;
  return room ? Math.max(grid, room.top + LEGEND_PX + 12 + LIST_HEIGHT + 24) : grid;
}

/** A chart's height in a grid cell: the room left, but pies no taller than 0.8 × the width (their
 * radius follows the smaller side, so a tall narrow tile would cut them at the sides). */
function chartHeight(tile: Tile, room: Room | null) {
  if (!room) return isChart(tile) ? LIST_HEIGHT : KM_HEIGHT;
  // the response bar fills its cell from its own page height (P2-3); the other views from 200 px
  if (!isChart(tile)) return Math.max(tile.view === 'borbar' ? 128 : 200, room.h - room.extra);
  const pie = tile.view === 'chart' && tile.draw.form === 'pie';
  const h = pie ? Math.min(room.h, Math.floor(room.w * 0.8)) : room.h;
  return Math.max(h, 1);
}

/** Room kept below a tile's top for its title bar and the handle's buttons when the buttons'
 * height cannot be read, and the margin kept from the header and the window's edges (px). */
const MENU_ROOM_PX = 320;
/** After the handle's buttons close, the focus back on the handle does not bring its hint. */
const TIP_QUIET_MS = 500;
const EDGE_PX = 16;

/**
 * After a step from the handle's buttons, the tile's top (its title bar, the handle, and the
 * buttons open under it) is brought back into view below the sticky header when the step took
 * it out of view; the buttons follow the handle, so they stay with the tile. The tile glides to
 * its place for 200 ms, so its place is computed from the layout (`y`), not read from the page.
 */
function keepInView(y: number) {
  const grid = document.querySelector('[data-testid=dash-grid]');
  if (!grid) return;
  const top = grid.getBoundingClientRect().top + y * (ROW_PX + GAP_PX);
  const header = document.querySelector('.cl-shell')?.getBoundingClientRect().bottom ?? 0;
  const menu = document.querySelector<HTMLElement>('[data-testid=dash-arrange]');
  const room = menu ? menu.offsetHeight + 72 : MENU_ROOM_PX;
  if (top >= header + EDGE_PX && top + room <= window.innerHeight - EDGE_PX) return;
  window.scrollBy({ top: top - header - EDGE_PX, behavior: 'instant' });
}

function DashTile({
  tile,
  rows,
  grid,
  linkRef,
  onRemove,
  onStep,
  onPin,
  onGrip,
  onGripDown,
  labels,
  mixed,
  cohort,
  expected,
}: {
  tile: Tile;
  /** Its height in rows on the grid. */
  rows: number;
  grid: boolean;
  linkRef: (el: HTMLAnchorElement | null) => void;
  onRemove: () => void;
  onStep: (s: Step) => void;
  onPin: (on: boolean) => void;
  onGrip: (e: ReactMouseEvent) => void;
  onGripDown: () => void;
  /** The dashboard has cohort tiles: every tile says its data. */
  mixed: boolean;
  cohort: CohortCode;
  expected: RwdHashes;
  labels: {
    open: string;
    remove: string;
    title: (b: Body) => string;
    caption: (b: Body) => string;
    method: (b: Body) => string;
  };
}) {
  const t = useTranslations('dashboard');
  const tb = useTranslations('builder');
  const tp = useTranslations('pages');
  const tr = useTranslations('rwd');
  const terms = useMemo(() => termEntries({ term: tr.raw('term') }), [tr]);
  const prepared = useData((s) => s.prepared);
  const group = useGroup((s) => s.group);
  // the tile runs its request first, as the builder does: a limit of the data in the current
  // group is said in words, with the way to change the chart, never as the engine's text
  const body = tile.view === 'chart' ? tile.body : null;
  const problem = useMemo(() => {
    if (!prepared || !body) return null;
    const r = run(prepared, compose(body, group));
    if (r.ok) return null;
    const c = fromBody(body);
    return c ? runProblem(r.errors, c) : { control: 'd1' as const, key: 'other' as const };
  }, [prepared, group, body]);
  // measured again when what the cell holds changes: a note instead of the chart, or a cohort
  // tile's code or data arriving (its chart and risk table replace the placeholder)
  // only a cohort tile follows the cohort's data
  const rwdStatus = useRwd((s) => (isCohort(tile) ? s.status : null));
  const [box, room] = useRoom(
    `${problem === null}|${isCohort(tile) ? `${cohort.state}|${rwdStatus}` : ''}`,
  );
  const viewTitle = useViewTitle();
  const [menuOpen, setMenuOpen] = useState(false);
  const [tip, setTip] = useState(false);
  // never closed so far: 0 would be the page's start, and a fast page is ready within the 500 ms
  const closedAt = useRef(-Infinity);
  const firstStep = useRef<HTMLButtonElement>(null);
  const onMenu = (open: boolean) => {
    setMenuOpen(open);
    setTip(false);
    if (!open) closedAt.current = performance.now();
  };
  const onTip = (show: boolean) => {
    if (show && (menuOpen || performance.now() - closedAt.current < TIP_QUIET_MS)) return;
    setTip(show);
  };
  const title =
    tile.view === 'chart'
      ? labels.title(tile.body)
      : isCohort(tile)
        ? cohortTitle(tile, tr)
        : viewTitle(tile);
  const pinned = !!tile.pinned;
  const toCharts = tile.view === 'chart' || tile.view === 'age' || tile.view === 'enrolment';
  const set = isCohort(tile) ? 'rwd' : 'trial';
  const actions = (
    <span className="cl-dash__actions">
      {mixed ? <DataMark set={set} /> : null}
      {grid ? (
        <Popover.Root open={menuOpen} onOpenChange={onMenu}>
          {/* the hint above the handle: the buttons open below it; not while they are open, nor
              when the focus comes back to the handle as they close */}
          <Tooltip
            open={tip}
            onOpenChange={onTip}
            side="top"
            label={
              pinned ? (
                <>
                  <strong>{t('pin.tip')}</strong> {t('pin.hint')}
                </>
              ) : (
                <>
                  <strong>{t('arrange.tip')}</strong> {t('arrange.hint')}
                </>
              )
            }
          >
            <Popover.Trigger asChild>
              <button
                type="button"
                className={
                  pinned
                    ? 'cl-icon-btn cl-dash__grip cl-dash__grip--pinned'
                    : 'cl-icon-btn cl-dash__grip'
                }
                aria-label={t(pinned ? 'pin.label' : 'arrange.label', { title })}
                onClick={onGrip}
                onMouseDown={onGripDown}
                data-testid="dash-grip"
                data-pinned={pinned || undefined}
              >
                {pinned ? <PinIcon /> : <MoveIcon />}
              </button>
            </Popover.Trigger>
          </Tooltip>
          <Popover.Portal>
            <Popover.Content
              className="cl-method cl-dash__menu"
              side="bottom"
              align="start"
              sideOffset={6}
              collisionPadding={8}
              aria-label={t(pinned ? 'pin.label' : 'arrange.label', { title })}
              data-testid="dash-arrange"
              onOpenAutoFocus={(e) => {
                // the first step takes the focus, not the close button before it
                e.preventDefault();
                firstStep.current?.focus();
              }}
            >
              <div className="cl-dash__menuhead">
                <p>{t(pinned ? 'pin.help' : 'arrange.help')}</p>
                {/* the buttons stay open across steps; this, Escape or a click outside closes
                    them, and the focus goes back to the handle */}
                <Popover.Close asChild>
                  <IconButton label={t('arrange.close')} data-testid="dash-arrange-close">
                    <CloseIcon />
                  </IconButton>
                </Popover.Close>
              </div>
              {pinned ? null : (
                <div className="cl-dash__steps">
                  {STEPS.map((s, i) => (
                    <button
                      key={s}
                      ref={i === 0 ? firstStep : undefined}
                      type="button"
                      className="cl-add__btn"
                      onClick={() => onStep(s)}
                      data-testid={`dash-step-${s}`}
                    >
                      {t(`arrange.${s}`)}
                    </button>
                  ))}
                </div>
              )}
              {/* after the steps, the same element pinned or not, so it keeps the focus when the
                  steps go or come back */}
              <button
                ref={pinned ? firstStep : undefined}
                type="button"
                className="cl-add__btn cl-dash__pin"
                onClick={() => onPin(!pinned)}
                data-testid="dash-pin"
              >
                {t(pinned ? 'pin.off' : 'pin.on')}
              </button>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      ) : null}
      <Link
        href={
          tile.view === 'chart'
            ? chartsHref(tile)
            : isCohort(tile)
              ? cohortHref(tile)
              : viewHref(tile)
        }
        ref={linkRef}
        // the cohort's pages keep no choice in their address
        title={isCohort(tile) ? t('openCohortHint') : undefined}
        data-testid="dash-open"
      >
        {toCharts
          ? labels.open
          : isCohort(tile)
            ? t('openInCohort', { page: tp(COHORT_TILE[tile.view].page) })
            : t('openInAnalysis')}
        <DestIcon />
      </Link>
      <button type="button" className="cl-add__btn" onClick={onRemove} data-testid="dash-remove">
        {labels.remove}
      </button>
    </span>
  );
  const fill = (children: ReactNode) =>
    // a fixed view in the one column keeps its own height (the analysis page's reserved one)
    !grid && !isChart(tile) ? (
      <div className="cl-dash__fill" ref={box} data-testid={`dash-cell-${tile.id}`}>
        {children}
      </div>
    ) : grid ? (
      <div className="cl-dash__fill" ref={box}>
        {children}
      </div>
    ) : (
      <div
        className="cl-dash__cell"
        style={{ height: listHeight(rows, room) }}
        data-testid={`dash-cell-${tile.id}`}
      >
        <div className="cl-dash__fill" ref={box}>
          {children}
        </div>
      </div>
    );
  if (isCohort(tile))
    return fill(
      cohort.state === 'ready' ? (
        <cohort.mod.CohortTile
          tile={tile}
          expected={expected}
          actions={actions}
          height={chartHeight(tile, room)}
          grid={grid}
        />
      ) : (
        // the tile's own frame (title, caption, reserved height) while the cohort's code is on its
        // way, so nothing moves when it arrives
        <DataTile
          id={`dash-${tile.id}`}
          page="dashboard"
          level={2}
          switchInHead={false}
          cohort
          title={title}
          caption={cohortCaption(tile, tr)}
          method=""
          fields={[]}
          rows={0}
          population={null}
          terms={terms}
          actions={actions}
          reserve={grid ? undefined : COHORT_RESERVE[tile.view]}
          under={
            cohort.state === 'failed' ? (
              <Failed
                onRetry={cohort.retry}
                timedOut={cohort.timedOut}
                testId="dash-cohort-failed"
              />
            ) : undefined
          }
          view={cohort.state === 'failed' ? { state: 'error' } : { state: 'loading' }}
          body={null}
        />
      ),
    );
  if (tile.view !== 'chart')
    return fill(
      <FixedTile
        tile={tile}
        height={grid || isChart(tile) ? chartHeight(tile, room) : KM_HEIGHT}
        reserve={grid ? undefined : LIST_RESERVE[tile.view]}
        actions={actions}
      />,
    );
  if (problem && body)
    return fill(
      <section
        className="cl-panel cl-tile"
        aria-labelledby={`dash-${tile.id}-title`}
        data-testid={`note-dash-${tile.id}`}
      >
        <header className="cl-panel__head">
          <div className="cl-tile__title">
            <h2 className="cl-panel__title" id={`dash-${tile.id}-title`}>
              {title}
            </h2>
          </div>
          <div className="cl-tile__tools">{actions}</div>
        </header>
        <p className="cl-panel__cap">{labels.caption(body)}</p>
        <p className="cl-tile__note" data-testid="dash-cannot">
          {t('cannotDraw', { reason: tb(`errors.${problem.key}`) })}
        </p>
      </section>,
    );
  return fill(
    <ViewTile
      id={`dash-${tile.id}`}
      page="dashboard"
      kind="aggregate"
      dest="dashboard"
      title={labels.title}
      caption={labels.caption}
      method={labels.method}
      original={tile.body}
      draw={tile.draw}
      height={chartHeight(tile, room)}
      actions={actions}
    />,
  );
}

/** A cohort tile's title, as its page writes it (the flow's with its cancer). */
function cohortTitle(tile: CohortRef, tr: (k: string, v?: Record<string, string>) => string) {
  switch (tile.view) {
    case 'rwSurvival':
      return tr('km.title');
    case 'rwCancers':
      return tr('composition.title');
    case 'rwYears':
      return tr('enrolment.title');
    case 'rwCompleteness':
      return tr('completeness.title');
    case 'rwAge':
      return tr('explore.age.title');
    case 'rwStage':
      return tr('explore.stage.title');
    case 'rwEcog':
      return tr('explore.ecog.title');
    case 'rwMarkers':
      return tr('explore.markers.title');
    case 'rwTesting':
      return tr('explore.rate.title');
    case 'rwFlow':
      return tr('explore.flow.titleOf', { cancer: tr(`cancer.${tile.params.cancer}`) });
    case 'rwKm':
      return tr(`endpoints.${tile.params.ep}.title`);
    case 'rwCif':
      return tr('endpoints.cif.title');
  }
}

/** A cohort tile's caption, as its page writes it before the data is there. */
function cohortCaption(tile: CohortRef, tr: (k: string) => string) {
  switch (tile.view) {
    case 'rwSurvival':
      return tr('km.caption');
    case 'rwCancers':
      return tr('composition.caption');
    case 'rwYears':
      return tr('enrolment.caption');
    case 'rwCompleteness':
      return tr('completeness.caption');
    case 'rwAge':
      return tr('explore.age.caption');
    case 'rwStage':
      return tr('explore.stage.caption');
    case 'rwEcog':
      return tr('explore.ecog.caption');
    case 'rwMarkers':
      return tr('explore.markers.caption');
    case 'rwTesting':
      return tr('explore.rate.caption');
    case 'rwFlow':
      return tr('explore.flow.caption');
    case 'rwKm':
      return tr(`endpoints.${tile.params.ep}.caption`);
    case 'rwCif':
      return tr('endpoints.cif.caption');
  }
}

/** A tile's data, beside its actions (only on a dashboard with tiles of both). */
function DataMark({ set }: { set: 'trial' | 'rwd' }) {
  const t = useTranslations('dashboard');
  return (
    <span
      className="cl-dash__set"
      data-set={set}
      title={t(`set.${set}Name`)}
      data-testid="dash-set"
    >
      <span aria-hidden="true">{t(`set.${set}`)}</span>
      <span className="cl-sr-only">{t(`set.${set}Name`)}</span>
    </span>
  );
}

/**
 * Which group each data counts, under the page's head (only on a dashboard with a cohort tile):
 * the trial's current group (its conditions are in the notice above when it is not the default)
 * and the cohort's own (`cl-rwd-group`), each with the way to change it. A line's height each from
 * the first paint, so nothing moves when the counts arrive.
 */
function DataGroups({ cohort, expected }: { cohort: CohortCode; expected: RwdHashes }) {
  const t = useTranslations('dashboard');
  const prepared = useData((s) => s.prepared);
  const group = useGroup((s) => s.group);
  const format = useFormatter();
  const counts = useMemo(() => {
    if (!prepared) return null;
    const r = evaluate(prepared, group);
    return r.ok ? { n: r.count, all: r.base } : null;
  }, [prepared, group]);
  const trial = !counts
    ? t('sets.loading')
    : counts.n === counts.all
      ? t('sets.trialAll', { n: format.number(counts.all) })
      : t('sets.trialSome', { n: format.number(counts.n), all: format.number(counts.all) });
  return (
    <section className="cl-dash__sets" aria-label={t('sets.label')} data-testid="dash-sets">
      <p className="cl-dash__setline" data-testid="dash-sets-trial">
        <DataMark set="trial" />
        <span className="cl-dash__settext">{trial}</span>
        <Link href="/explore" className="cl-rwd-group__link" data-testid="dash-sets-trial-change">
          {t('sets.change')}
        </Link>
      </p>
      <div className="cl-dash__setline" data-testid="dash-sets-rwd">
        <DataMark set="rwd" />
        {cohort.state === 'ready' ? (
          <cohort.mod.CohortGroupLine expected={expected} />
        ) : (
          <p className="cl-rwd-group">{t('sets.loading')}</p>
        )}
      </div>
    </section>
  );
}
