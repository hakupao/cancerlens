'use client';

/**
 * The Dashboard page (minimal; layout, presets and reset come in Step 18): the charts the reader
 * added from the Charts page, in the order they were added, one or two to a row, each a
 * `ViewTile` counted for the current group. Titles, captions and methods are written from each
 * stored request in the language shown. A tile opens in the Charts page with its address, or is
 * removed at once, with "Undo" for 10 s (back at its place). Nothing is shown before the stored
 * list has been read, so the empty state never flashes.
 */
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '../../i18n/navigation';
import { binsFit, configOf, fromBody, runProblem, writeParams } from '../builder/config.ts';
import { run } from '../../engine/aggregate/index.ts';
import { useData } from '../data/store';
import { useGroup } from '../data/group';
import { compose } from '../views/registry';
import type { Tile } from '../builder/dashboard.ts';
import {
  addToDashboard,
  pruneDashboard,
  removeFromDashboard,
  useDashboard,
  useDashboardSync,
} from '../builder/store';
import { chartCaption, chartMethod, chartTitle } from '../builder/texts.ts';
import { useChartKit } from '../charts/useChartKit';
import type { Body } from '../views/registry';
import { ViewTile } from '../views/ViewTile';
import { PageHead } from './PageHead';

const UNDO_MS = 10_000;

/** The Charts page's address of a stored tile (its request is always one the builder makes). */
function chartsHref(tile: Tile) {
  const c = configOf(tile.body, tile.draw);
  const q = c ? writeParams(c) : '';
  return q ? { pathname: '/charts', query: Object.fromEntries(new URLSearchParams(q)) } : '/charts';
}

export function DashboardPage() {
  const t = useTranslations('dashboard');
  const tb = useTranslations('builder');
  const names = useChartKit().labels.field;
  useDashboardSync(true);
  const list = useDashboard((s) => s.list);
  const loaded = useDashboard((s) => s.loaded);
  const unavailable = useDashboard((s) => s.unavailable);
  const notice = useDashboard((s) => s.notice);
  const [removed, setRemoved] = useState<{ tile: Tile; at: number } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const prepared = useData((s) => s.prepared);
  // once the data is there: a stored width that would make more than 1,000 bins over the whole
  // data (the builder never adds one) is a tile that cannot be read
  useEffect(() => {
    if (prepared && loaded) pruneDashboard((tile) => !binsFit(prepared, tile.body));
  }, [prepared, loaded]);
  const focusTo = useRef<string | null>(null);
  const tileRefs = useRef(new Map<string, HTMLAnchorElement>());

  useEffect(() => {
    if (!removed) return;
    const id = window.setTimeout(() => {
      // Undo goes away: if it had the focus, the status line takes it
      if (document.activeElement === undoRef.current) statusRef.current?.focus();
      setRemoved(null);
    }, UNDO_MS);
    return () => window.clearTimeout(id);
  }, [removed]);
  useEffect(() => {
    const id = focusTo.current;
    if (id === null) return;
    focusTo.current = null;
    if (id === 'undo') undoRef.current?.focus();
    else tileRefs.current.get(id)?.focus();
  });

  const remove = (tile: Tile, at: number) => {
    const r = removeFromDashboard(tile.id);
    if (r.ok) {
      setRemoved({ tile, at });
      setStatus(t('removed'));
      focusTo.current = 'undo';
    } else setStatus(t(`failed.${r.error}`));
  };
  const undo = () => {
    if (!removed) return;
    const r = addToDashboard(removed.tile.body, removed.tile.draw, removed.at, removed.tile.id);
    setRemoved(null);
    if (r.ok) {
      setStatus(t('restored'));
      focusTo.current = removed.tile.id;
    } else setStatus(t(`failed.${r.error}`));
  };

  const readNote =
    notice?.kind === 'read'
      ? notice.problem.kind === 'discarded'
        ? t('discarded')
        : t('dropped', { n: notice.problem.count })
      : null;

  return (
    <>
      <PageHead pageKey="dashboard" />
      <div className="cl-stack" aria-busy={!loaded || undefined}>
        {readNote || unavailable ? (
          <p className="cl-dash__notice" role="status" data-testid="dash-notice">
            {unavailable ? t('unavailable') : readNote}
          </p>
        ) : null}
        <div
          className="cl-dash__status"
          role="status"
          data-testid="dash-status"
          ref={statusRef}
          tabIndex={-1}
        >
          {status ? <span>{status}</span> : null}
          {removed ? (
            <button
              type="button"
              ref={undoRef}
              className="cl-textbtn"
              onClick={undo}
              data-testid="dash-undo"
            >
              {t('undo')}
            </button>
          ) : null}
        </div>
        {!loaded ? null : list.length === 0 ? (
          <div className="cl-panel cl-dash__empty" data-testid="dash-empty">
            <p>{t('empty')}</p>
            <Link href="/charts" className="cl-dash__link">
              {t('toCharts')}
            </Link>
          </div>
        ) : (
          <div className="cl-dash" data-testid="dash-grid" data-count={list.length}>
            {list.map((tile, i) => (
              <DashTile
                key={tile.id}
                tile={tile}
                linkRef={(el) => {
                  if (el) tileRefs.current.set(tile.id, el);
                  else tileRefs.current.delete(tile.id);
                }}
                onRemove={() => remove(tile, i)}
                labels={{
                  open: t('openInCharts'),
                  remove: t('remove'),
                  title: (b: Body) => chartTitle(b, tb, names),
                  caption: (b: Body) => chartCaption(b, tb, names),
                  method: (b: Body) => chartMethod(b, tb),
                }}
              />
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function DashTile({
  tile,
  linkRef,
  onRemove,
  labels,
}: {
  tile: Tile;
  linkRef: (el: HTMLAnchorElement | null) => void;
  onRemove: () => void;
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
  const problem = useMemo(() => {
    if (!prepared) return null;
    const r = run(prepared, compose(tile.body, group));
    if (r.ok) return null;
    const c = fromBody(tile.body);
    return c ? runProblem(r.errors, c) : { control: 'd1' as const, key: 'other' as const };
  }, [prepared, group, tile.body]);
  const actions = (
    <span className="cl-dash__actions">
      <Link href={chartsHref(tile)} ref={linkRef} data-testid="dash-open">
        {labels.open}
      </Link>
      <button type="button" className="cl-add__btn" onClick={onRemove} data-testid="dash-remove">
        {labels.remove}
      </button>
    </span>
  );
  if (problem)
    return (
      <section
        className="cl-panel cl-tile"
        aria-labelledby={`dash-${tile.id}-title`}
        data-testid={`note-dash-${tile.id}`}
      >
        <header className="cl-panel__head">
          <div className="cl-tile__title">
            <h2 className="cl-panel__title" id={`dash-${tile.id}-title`}>
              {labels.title(tile.body)}
            </h2>
          </div>
          <div className="cl-tile__tools">{actions}</div>
        </header>
        <p className="cl-panel__cap">{labels.caption(tile.body)}</p>
        <p className="cl-tile__note" data-testid="dash-cannot">
          {t('cannotDraw', { reason: tb(`errors.${problem.key}`) })}
        </p>
      </section>
    );
  return (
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
      height={300}
      actions={actions}
    />
  );
}
