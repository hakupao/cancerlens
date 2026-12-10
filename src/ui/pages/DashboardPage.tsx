'use client';

/**
 * The Dashboard page: the reader's one dashboard (`builder/dashboard.ts`), or the default preset
 * when the reader has never changed it. From 1024 px the tiles sit on a grid (`DashboardGrid`):
 * a tile moves by its handle and is resized by its lower right corner, or by the buttons behind
 * the handle (keyboard); the place is kept when the reader lets go. Below 1024 px the tiles are
 * one column in the grid's reading order, without handles, and nothing is written. "Start from
 * a preset" replaces the dashboard, "Reset" puts the default preset back, "Remove" takes one
 * tile off; each says so with "Undo" for 10 s. Every tile is a `ViewTile` counted for the
 * current group; titles, captions and methods are written from each stored request in the
 * language shown. Nothing is shown before the dashboard has been read.
 */
import { useTranslations } from 'next-intl';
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
  presetDash,
  type AggTile,
  type Entry,
  type Place,
  type Tile,
} from '../builder/dashboard.ts';
import { DEFAULT_PRESET, PRESET_IDS, type PresetId } from '../builder/presets.ts';
import {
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
import { DashboardGrid, GAP_PX, ROW_PX } from '../dashboard/DashboardGrid';
import { FixedTile, useViewTitle } from '../dashboard/FixedTile';
import { analysisHref } from '../dashboard/views';
import { RESERVE } from '../analysis/reserve';
import { KM_HEIGHT } from '../charts/layout';
import {
  freeColumns,
  isMove,
  readingOrder,
  step,
  STEPS,
  where,
  type Step,
} from '../dashboard/arrange';
import type { Body } from '../views/registry';
import { ViewTile } from '../views/ViewTile';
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
  | { kind: 'replaced' | 'reset'; before: string | null; after: string | null };

/** The Charts page's address of a stored chart (its request is always one the builder makes). */
function chartsHref(tile: AggTile) {
  const c = configOf(tile.body, tile.draw);
  const q = c ? writeParams(c) : '';
  return q ? { pathname: '/charts', query: Object.fromEntries(new URLSearchParams(q)) } : '/charts';
}

export function DashboardPage() {
  const t = useTranslations('dashboard');
  const tb = useTranslations('builder');
  const names = useChartKit().labels.field;
  useDashboardSync(true);
  const dash = useDashboard((s) => s.dash);
  const loaded = useDashboard((s) => s.loaded);
  const unavailable = useDashboard((s) => s.unavailable);
  const notice = useDashboard((s) => s.notice);
  const gen = useDashboard((s) => s.gen);
  const narrow = useTablet();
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
  // once the data is there: a stored width that would make more than 1,000 bins over the whole
  // data (the builder never adds one) is a tile that cannot be read
  useEffect(() => {
    if (prepared && loaded)
      pruneDashboard((tile) => tile.kind === 'aggregate' && !binsFit(prepared, tile.body));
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
      undo.kind === 'removed' ? undo.tile.id : undo.kind === 'reset' ? 'reset' : 'presets';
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
    const next = step(dash.layout, tile, s);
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
          <div data-testid="dash-grid" data-mode="grid" data-count={dash.tiles.length}>
            <DashboardGrid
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
          </div>
        )}
      </div>
    </>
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
    // the chart's height either
    const scroll = body.firstElementChild as HTMLElement | null;
    const measure = () =>
      setRoom((r) => {
        const w = Math.floor(body.clientWidth);
        const h = Math.floor(body.clientHeight);
        const plot = body.querySelector<HTMLElement>('.cl-tile__plot');
        const extra = plot && scroll ? Math.max(0, scroll.scrollHeight - plot.offsetHeight) : 0;
        const top =
          r && r.w === w
            ? r.top
            : Math.ceil(main.getBoundingClientRect().top - section.getBoundingClientRect().top);
        return r && r.w === w && r.h === h && r.extra === extra ? r : { w, h, top, extra };
      });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(body);
    ro.observe(section);
    if (scroll?.firstElementChild) ro.observe(scroll.firstElementChild);
    return () => ro.disconnect();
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
  if (!room) return tile.kind === 'view' ? KM_HEIGHT : LIST_HEIGHT;
  if (tile.kind === 'view') return Math.max(200, room.h - room.extra);
  const h = tile.draw.form === 'pie' ? Math.min(room.h, Math.floor(room.w * 0.8)) : room.h;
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
  onGrip,
  onGripDown,
  labels,
}: {
  tile: Tile;
  /** Its height in rows on the grid. */
  rows: number;
  grid: boolean;
  linkRef: (el: HTMLAnchorElement | null) => void;
  onRemove: () => void;
  onStep: (s: Step) => void;
  onGrip: (e: ReactMouseEvent) => void;
  onGripDown: () => void;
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
  const prepared = useData((s) => s.prepared);
  const group = useGroup((s) => s.group);
  // the tile runs its request first, as the builder does: a limit of the data in the current
  // group is said in words, with the way to change the chart, never as the engine's text
  const body = tile.kind === 'aggregate' ? tile.body : null;
  const problem = useMemo(() => {
    if (!prepared || !body) return null;
    const r = run(prepared, compose(body, group));
    if (r.ok) return null;
    const c = fromBody(body);
    return c ? runProblem(r.errors, c) : { control: 'd1' as const, key: 'other' as const };
  }, [prepared, group, body]);
  const [box, room] = useRoom(problem === null);
  const viewTitle = useViewTitle();
  const [menuOpen, setMenuOpen] = useState(false);
  const [tip, setTip] = useState(false);
  const closedAt = useRef(0);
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
  const title = tile.kind === 'aggregate' ? labels.title(tile.body) : viewTitle(tile);
  const actions = (
    <span className="cl-dash__actions">
      {grid ? (
        <Popover.Root open={menuOpen} onOpenChange={onMenu}>
          {/* the hint above the handle: the buttons open below it; not while they are open, nor
              when the focus comes back to the handle as they close */}
          <Tooltip
            open={tip}
            onOpenChange={onTip}
            side="top"
            label={
              <>
                <strong>{t('arrange.tip')}</strong> {t('arrange.hint')}
              </>
            }
          >
            <Popover.Trigger asChild>
              <button
                type="button"
                className="cl-icon-btn cl-dash__grip"
                aria-label={t('arrange.label', { title })}
                onClick={onGrip}
                onMouseDown={onGripDown}
                data-testid="dash-grip"
              >
                <MoveIcon />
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
              aria-label={t('arrange.label', { title })}
              data-testid="dash-arrange"
              onOpenAutoFocus={(e) => {
                // the first step takes the focus, not the close button before it
                e.preventDefault();
                firstStep.current?.focus();
              }}
            >
              <div className="cl-dash__menuhead">
                <p>{t('arrange.help')}</p>
                {/* the buttons stay open across steps; this, Escape or a click outside closes
                    them, and the focus goes back to the handle */}
                <Popover.Close asChild>
                  <IconButton label={t('arrange.close')} data-testid="dash-arrange-close">
                    <CloseIcon />
                  </IconButton>
                </Popover.Close>
              </div>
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
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      ) : null}
      <Link
        href={tile.kind === 'aggregate' ? chartsHref(tile) : analysisHref(tile)}
        ref={linkRef}
        data-testid="dash-open"
      >
        {tile.kind === 'aggregate' ? labels.open : t('openInAnalysis')}
        <DestIcon />
      </Link>
      <button type="button" className="cl-add__btn" onClick={onRemove} data-testid="dash-remove">
        {labels.remove}
      </button>
    </span>
  );
  const fill = (children: ReactNode) =>
    // a fixed view in the one column keeps its own height (the analysis page's reserved one)
    !grid && tile.kind === 'view' ? (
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
  if (tile.kind === 'view')
    return fill(
      <FixedTile
        tile={tile}
        height={grid ? chartHeight(tile, room) : KM_HEIGHT}
        reserve={grid ? undefined : RESERVE[tile.view]}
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
