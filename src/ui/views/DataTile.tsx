'use client';

/**
 * A tile for a view drawn from the data in the browser, with no engine request (the response
 * section's waterfall, spider and swimmer plots, as the data page's Timeline). It looks and
 * behaves as a ViewTile: the title, caption and ⓘ (with the population and the number of
 * patients of the current group), the Inspector icon, the chart / table switch, the reserved
 * height while loading and for the drawn view, a sentence for an empty group or a failed load.
 * It registers itself with `data` (the variables read and the rows drawn), so the Inspector says
 * what it is drawn from and offers nothing to edit or run.
 */
import { useTranslations } from 'next-intl';
import { useEffect, useState, type ReactNode } from 'react';
import { DataTable } from '../charts/DataTable';
import type { LegendItem, TableModel } from '../charts/build/types';
import { Legend } from '../charts/Legend';
import { Termed, useTermEntries, type TermEntry } from '../components/Term';
import { IconButton } from '../components/IconButton';
import { Tooltip } from '../components/Tooltip';
import { InspectorIcon } from '../components/icons';
import { Pending } from '../components/Skeleton';
import type { Population } from '../../engine/query/index.ts';
import type { PageKey } from '../shell/pages.ts';
import { inspectView } from './inspect';
import { useViews } from './registry';
import { MethodPopover } from './MethodPopover';
import { reserveStyle, type Reserve } from './reserve';

export type DataTileState =
  | { state: 'loading' }
  | { state: 'error' }
  /** Nothing to draw: the sentence says why (no patient, no measurement, ...). */
  | { state: 'empty'; text: string; table: TableModel | null }
  | { state: 'ready'; table: TableModel; summary: string; legend: LegendItem[] };

export interface DataTileProps {
  id: string;
  title: string;
  caption: string;
  method: string;
  /** The variables read (ⓘ and the Inspector). */
  fields: string[];
  /** Rows drawn (the Inspector). */
  rows: number;
  /** The group the view is drawn for, shown by the Inspector, when it is not the trial's current
   * group (the cohort's views). */
  group?: unknown;
  /** A view of the cohort's data (the Inspector traces its variables in the cohort's
   * specification, on any page). */
  cohort?: boolean;
  /** The terms explained in the title and caption, when not the dictionary's (the cohort's). */
  terms?: TermEntry[];
  /** The current group: its population and size (ⓘ); or that line written by the page (the
   * cohort's, which has no trial population). */
  population: { pop: Population; n: number } | string | null;
  /** The reserved height (none: the tile's own, as in a dashboard grid cell). */
  reserve?: Reserve;
  controls?: ReactNode;
  /** Actions at the end of the title bar ("Add to dashboard", "Remove", ...). */
  actions?: ReactNode;
  /** With actions, the chart / table switch in the title bar after them (the Analysis page, as
   * the Charts page); false: at the caption's right (the dashboard, as its other tiles). */
  switchInHead?: boolean;
  /** The page the tile is on (the Inspector's registry): the Analysis page unless said. */
  page?: PageKey;
  /** The title's heading level (3, inside a section of the Analysis page; 2 on the dashboard). */
  level?: 2 | 3;
  /** One line on how to read the view (plain language), under the caption. */
  howTo?: string;
  under?: ReactNode;
  /** The drawing (chart and its layer), shown with `ready` and the chart view. */
  body: ReactNode;
  /** The legend, and `bodyTop`, inside the body above the drawing instead of above the body (the
   * dashboard's cohort tiles: the body's top never moves when the data arrives, and the cell
   * measures them with what follows the chart). */
  legendInBody?: boolean;
  bodyTop?: ReactNode;
  /** Under the drawing, in the page's flow (the reading). */
  after?: ReactNode;
  view: DataTileState;
}

export function DataTile(p: DataTileProps) {
  const t = useTranslations('chart');
  const register = useViews((s) => s.register);
  const unregister = useViews((s) => s.unregister);
  const [asTable, setAsTable] = useState(false);
  const { id, title, fields, rows, page = 'analysis', level = 3, switchInHead: head = true } = p;
  const Heading = level === 2 ? 'h2' : 'h3';

  const group = p.group;
  const cohort = p.cohort;
  useEffect(() => {
    register({
      id,
      page,
      kind: 'data',
      title,
      original: {},
      data: {
        fields,
        rows,
        ...(group === undefined ? {} : { group }),
        ...(cohort ? { cohort: true as const } : {}),
      },
    });
  }, [id, page, title, fields, rows, group, cohort, register]);
  useEffect(() => () => unregister(id), [id, unregister]);

  const v = p.view;
  const drawn = v.state === 'ready' && !asTable;
  const reserve = (v.state === 'loading' || drawn) && p.reserve ? p.reserve : null;
  let body: ReactNode;
  if (v.state === 'loading') body = <div className="cl-tile__skeleton" aria-hidden="true" />;
  else if (v.state === 'error')
    body = (
      <p className="cl-tile__note">
        <Pending failed />
      </p>
    );
  else if (v.state === 'empty')
    body = (
      <>
        <p className="cl-tile__note" data-testid="tile-empty">
          {v.text}
        </p>
        {v.table && v.table.rows.length ? (
          <DataTable table={v.table} caption={title} testId="tile-table" />
        ) : null}
      </>
    );
  else if (asTable) body = <DataTable table={v.table} caption={title} testId="tile-table" />;
  else body = p.body;

  const viewSwitch = (
    <div className="cl-seg" role="group" aria-label={t('viewAs')}>
      <button type="button" aria-pressed={!asTable} onClick={() => setAsTable(false)}>
        {t('asChart')}
      </button>
      <button
        type="button"
        aria-pressed={asTable}
        onClick={() => setAsTable(true)}
        data-testid="as-table"
      >
        {t('asTable')}
      </button>
    </div>
  );
  const headingId = `${id}-title`;
  const terms = useTermEntries(p.terms);
  const seen = new Set<string>();
  return (
    <section
      className="cl-panel cl-tile cl-tile--whole"
      aria-labelledby={headingId}
      data-view={id}
      data-testid={`view-${id}`}
      aria-busy={v.state === 'loading' || undefined}
    >
      <header className="cl-panel__head">
        <div className="cl-tile__title">
          <Heading className="cl-panel__title" id={headingId}>
            <Termed text={title} entries={terms} seen={seen} />
          </Heading>
          <MethodPopover
            id={id}
            title={title}
            method={p.method}
            population={
              typeof p.population === 'string'
                ? p.population
                : p.population
                  ? t('population', {
                      pop: t(`populations.${p.population.pop}`),
                      n: p.population.n,
                    })
                  : null
            }
            fields={fields}
          />
        </div>
        <div className="cl-tile__tools">
          {p.actions}
          {/* with actions, the view switch follows them in the title bar (as the Charts page) */}
          {p.actions && head ? viewSwitch : null}
          {/* the name shown on hover and focus, not only as a native hint (D71 A-2) */}
          <Tooltip label={t('inspect')}>
            <IconButton
              label={t('inspect')}
              className="cl-icon-btn cl-tile__inspect"
              data-testid="tile-inspect"
              onClick={(e) => inspectView(id, e.currentTarget)}
            >
              <InspectorIcon />
            </IconButton>
          </Tooltip>
        </div>
      </header>
      {p.actions && !head ? (
        <div className="cl-tile__caprow">
          <p className="cl-panel__cap">
            <Termed text={p.caption} entries={terms} seen={seen} />
          </p>
          {viewSwitch}
        </div>
      ) : (
        <p className="cl-panel__cap">
          <Termed text={p.caption} entries={terms} seen={seen} />
        </p>
      )}
      {p.howTo ? (
        <p className="cl-tile__howto" data-testid="tile-howto">
          {p.howTo}
        </p>
      ) : null}
      {p.under}
      {p.actions && !p.controls ? null : (
        <div className="cl-tile__bar">
          {p.controls}
          {p.actions ? null : viewSwitch}
        </div>
      )}
      <div
        className={reserve ? 'cl-tile__main cl-tile__main--reserve' : 'cl-tile__main'}
        data-testid="tile-main"
        data-reserve={reserve ? 'true' : undefined}
        style={reserve ? reserveStyle(reserve) : undefined}
      >
        {drawn && !p.legendInBody ? <Legend items={v.legend} /> : null}
        <div className="cl-tile__body">
          {drawn && p.legendInBody ? (
            // its own formatting context: the last note's margin is inside it, so the cell
            // measures it with what follows the chart
            <div className="cl-tile__inbody">
              {p.bodyTop}
              <Legend items={v.legend} />
              {body}
            </div>
          ) : (
            body
          )}
        </div>
        {drawn ? p.after : null}
      </div>
      {v.state === 'ready' ? (
        <p className="cl-sr-only" data-testid="tile-summary">
          {v.summary}
        </p>
      ) : null}
    </section>
  );
}
