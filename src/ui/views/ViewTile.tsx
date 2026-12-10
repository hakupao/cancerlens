'use client';

/**
 * A chart tile: title, a plain-language caption, the ⓘ method popover,
 * the Inspector icon (shown on hover and focus), the destination link, the legend, a chart /
 * table switch and the chart itself. The tile registers its view, runs the request with the
 * current group and draws the engine's result; every number comes from that result.
 */
import { Popover } from 'radix-ui';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { show, columnLabels, DEFAULT_DRAW, type Draw, type ViewKind } from '../charts/build/index';
import type { Ctx } from '../charts/build/types';
import { DataTable } from '../charts/DataTable';
import { EChart } from '../charts/EChart';
import { Legend } from '../charts/Legend';
import { textWidth } from '../charts/measure';
import { RiskTable } from '../charts/RiskTable';
import { useChartKit } from '../charts/useChartKit';
import { useNarrow, useStack, useTablet } from '../charts/useNarrow';
import { IconButton } from '../components/IconButton';
import { Tooltip } from '../components/Tooltip';
import { Termed, useTermEntries } from '../components/Term';
import { DestLink } from '../components/DestLink';
import { InfoIcon, InspectorIcon } from '../components/icons';
import { ScrollBox } from '../components/ScrollBox';
import { Pending } from '../components/Skeleton';
import { useData } from '../data/store';
import { PAGES, type PageKey } from '../shell/pages';
import { usedFields } from './fields';
import { reserveStyle, type Reserve } from './reserve';
import { inspectView } from './inspect';
import { useViews, type Body, type ViewDef } from './registry';
import type { RunResult } from '../../engine/aggregate/index.ts';
import { useView } from './useView';
import { jointCounts } from './joint';
import type { ECharts } from '../charts/runtime';
import type { KmResult, TteResult } from '../../engine/analysis/index.ts';
import { TteReadout } from '../charts/TteReadout';
import { armStyleOf } from '../charts/tokens';

export { reserveStyle, type Reserve } from './reserve';

/** A text, or a text written from the view's current request. */
export type Text = string | ((body: Body) => string);
const resolve = (x: Text, body: Body) => (typeof x === 'string' ? x : x(body));

export interface TileProps {
  id: string;
  page: PageKey;
  kind: ViewKind;
  /** Texts may depend on the request (a bin width, the number of subgroups, ...). */
  title: Text;
  caption: Text;
  /** One to three sentences on the method (no numbers: the population and n are added). */
  method: Text;
  dest: PageKey;
  /** The destination link's address with the view's state (an address of `dest`: its query and
   * anchor); without it, the page itself. */
  destHref?: string;
  original: Body;
  /** Chart height in px (content such as a forest plot may ask for more). */
  height?: number;
  draw?: Partial<Draw>;
  /** Height (px) reserved for the legend, chart and notes, per layout width (wide ≥ 1280 px,
   * mid 600–1279 px, narrow < 600 px; a tile whose height changes much below 1024 px may give
   * `tablet` for 600–1023 px, mid then being 1024–1279 px): the tallest the drawn default view
   * reaches there in any language. Loading placeholder and drawn tile both take at least this
   * height, so the page does not jump when the chart arrives. */
  reserve?: Reserve;
  /** Controls in the bar under the caption (form switch, endpoint toggle, ...). */
  controls?: ReactNode;
  /** Actions at the end of the title bar ("Add to dashboard", "Remove", ...). */
  actions?: ReactNode;
  /** The chart / table switch in the title bar, after the actions (the Charts page, D74),
   * instead of at the caption's right. Only with `actions`; a tile without actions keeps the
   * switch in the bar under the caption. */
  switchInHead?: boolean;
  /** The group of this view when it is not the current group (registry `scope`). */
  scope?: ViewDef['scope'];
  /** Further requests of the view (read-only in the Inspector). */
  related?: Body[];
  /** The HTML drawing of a `dom` view (CONSORT, baseline table); null: show the table. */
  render?: (result: Exclude<RunResult, { ok: false }>, ctx: Ctx, body: Body) => ReactNode;
  /** Drawn over the chart (positions from the chart: the KM crosshair, the forest rows). */
  overlay?: (a: {
    result: Exclude<RunResult, { ok: false }>;
    ctx: Ctx;
    chart: ECharts | null;
    gen: number;
  }) => ReactNode;
  /** KM: the time (days) whose risk-table column is marked. */
  riskMark?: number | null;
  /** Under the caption, before the controls (a subgroup tag, a status line). */
  under?: ReactNode;
  /** The tile title's heading level (2; 3 inside a page section). */
  level?: 2 | 3;
  /** The sentence for a limit of the data (too many curves, ...), instead of the general one. */
  limitText?: string;
  /** Under the chart and its risk table, in the page's flow (the KM reading on a narrow screen);
   * shown with a drawn chart only. */
  after?: ReactNode;
  /** One line on how to read the view (the analysis page in plain language), under the caption. */
  howTo?: string;
  /** The names of the two views when the drawing is not a chart (Table 1: a table and its data
   * table); "Chart" and "Table" otherwise. */
  viewAs?: { chart: string; table: string };
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width)));
    ro.observe(node);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Below these widths a chart keeps its layout and scrolls sideways inside its tile. */
const MIN_WIDTH: Partial<Record<ViewKind, number>> = {
  km: 560,
  forest: 720,
  flow: 680,
};

/** A KM chart by another field than the arm keeps a plot of at least 340 px between its label
 * column on the left and the column of names on the right (as wide): with long names it is wider
 * than 560 px and scrolls sideways sooner. The arms' chart keeps its 560 px. On a phone every KM
 * chart, the arms' too, has neither column (build/km.ts `KM_AXIS_LEFT`) and fits the tile from
 * 300 px (375 px wide screens: 311 px); narrower, it scrolls rather than squeeze the risk table's
 * three-digit numbers into each other (D61 ① ⑤). */
const KM_STACKED_MIN = 300;
/** Below 768 px a flow has its stacked layout (build/flow.ts), which fits the width. */
const minWidth = (
  kind: ViewKind,
  widest: number,
  result: RunResult | null,
  narrow: boolean,
  stack: boolean,
) => {
  if (kind === 'flow' && stack) return undefined;
  if (kind === 'km' && narrow) return KM_STACKED_MIN;
  if (kind !== 'km' || !result?.ok || result.type !== 'km') return MIN_WIDTH[kind];
  const r = result as KmResult;
  const byArm = r.by === null || r.curves.every((c) => armStyleOf(r.by, c.key) !== null);
  const label = labelColumn('km', widest, 'v');
  return byArm ? MIN_WIDTH.km : Math.max(MIN_WIDTH.km!, label + 340 + label);
};

const labelColumn = (kind: ViewKind, widest: number, orientation: 'v' | 'h') => {
  if (kind === 'km') return Math.max(104, Math.ceil(widest + 22 + 8 + 20));
  if (kind === 'forest') return Math.max(140, Math.ceil(widest + 28));
  if (kind === 'response' || kind === 'borbar' || kind === 'aebutterfly')
    return Math.ceil(widest + 16);
  if (kind === 'aggregate' && orientation === 'h') return Math.ceil(widest + 16);
  return 0;
};

export function ViewTile(props: TileProps) {
  const { id, page, kind, dest, original, controls, actions, switchInHead } = props;
  const current = useViews((s) => s.edits[id] ?? s.defs[id]?.original) ?? original;
  const title = resolve(props.title, current);
  const t = useTranslations('chart');
  const kit = useChartKit();
  const status = useData((s) => s.status);
  const prepared = useData((s) => s.prepared);
  const view = useView(id, page, kind, title, original, props.scope ?? null, props.related);
  // An edited request is described by the Inspector, not by texts written for the original.
  const caption = view.edited ? t('editedCaption') : resolve(props.caption, view.body);
  const method = view.edited ? t('editedMethod') : resolve(props.method, view.body);
  const setRender = useViews((s) => s.setRender);
  const draw: Draw = { ...DEFAULT_DRAW, ...props.draw };
  const [asTable, setAsTable] = useState(false);
  const [bodyRef, width] = useWidth<HTMLDivElement>();
  const narrow = useNarrow();
  const tablet = useTablet();
  const stack = useStack();
  const [chart, setChart] = useState<ECharts | null>(null);
  const [drawGen, setDrawGen] = useState(0);

  const result = view.run?.result ?? null;
  const widest = useMemo(() => {
    if (!result || !kit.palette) return 0;
    const font = kit.palette.font;
    return Math.max(0, ...columnLabels(result, kit).map((s) => textWidth(s, 14, 400, font)));
  }, [result, kit]);

  const built = useMemo(() => {
    if (!result || !kit.palette || !kit.mode) return null;
    const ctx: Ctx = {
      palette: kit.palette,
      labels: kit.labels,
      mode: kit.mode,
      width,
      labelWidth: labelColumn(kind, widest, draw.orientation),
      narrow,
      stack,
      tablet,
      // a rate by two subject-level dimensions: the patients of each combination
      joint: prepared && view.run ? jointCounts(prepared, view.run.request) : null,
    };
    // The Inspector's "convert" stage: the time of this pure conversion, measured where it runs.
    // eslint-disable-next-line react-hooks/purity
    const t0 = performance.now();
    const shown = show(kind, result, view.body, draw, ctx);
    // eslint-disable-next-line react-hooks/purity
    return { shown, ctx, convert: performance.now() - t0 };
    // draw is a fresh object each render; its fields are the dependencies
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    result,
    kit,
    width,
    narrow,
    stack,
    tablet,
    widest,
    kind,
    view.body,
    draw.form,
    draw.orientation,
    draw.band,
    draw.hideEmpty,
    draw.tests,
    draw.ae,
    draw.terms,
    draw.fill,
    prepared,
  ]);

  const showChart = built?.shown.state === 'chart' && !asTable;
  const summaryText =
    built &&
    (built.shown.state === 'chart' ||
      built.shown.state === 'readout' ||
      built.shown.state === 'dom')
      ? built.shown.summary
      : null;
  useEffect(() => {
    if (built && !showChart) setRender(id, built.convert, null);
  }, [built, showChart, id, setRender]);

  const onDrawn = (c: ECharts, ms: number) => {
    if (built) setRender(id, built.convert, ms);
    setChart(c);
    setDrawGen((g) => g + 1);
  };

  const headingId = `${id}-title`;
  const Heading = props.level === 3 ? 'h3' : 'h2';
  // the terms explained in this tile: the first occurrence of each, title then caption
  // (only on the analysis page)
  const terms = useTermEntries();
  const seen = new Set<string>();
  const termed = (text: string) =>
    page === 'analysis' ? <Termed text={text} entries={terms} seen={seen} /> : text;
  const popKey = props.scope ? `populationScope.${props.scope.kind}` : 'population';
  const n = result?.ok ? result.group.count : null;
  const pop = result?.ok ? result.group.population : null;
  // the fields of the further requests too (the CONSORT diagram's), each once
  const fields = [
    ...usedFields(view.run?.request ?? null),
    ...(props.related ?? []).flatMap((b) => usedFields(b)),
  ].filter((f, i, all) => all.findIndex((g) => g.field === f.field) === i);
  const height = props.height ?? 320;
  const shown = built?.shown;
  const wantHeight = shown?.state === 'chart' && shown.height ? shown.height : height;

  // The reserved height applies while loading and to the drawn default (chart or readout) only:
  // a status, an empty state, a table or an error takes the height of its own text.
  const loading = (!view.run || !shown) && status !== 'error';
  // a readout counts as drawn only with its estimate (without one it is a status sentence)
  const estimated =
    !!result?.ok && result.type === 'tte' && (result as TteResult).hr?.estimate != null;
  const drawn =
    !!shown &&
    (shown.state === 'chart' ||
      shown.state === 'dom' ||
      (shown.state === 'readout' && estimated)) &&
    !asTable;
  const reserve = props.reserve && (loading || drawn) ? props.reserve : null;

  let body: ReactNode;
  if (!view.run || !shown) {
    body =
      status === 'error' ? (
        <p className="cl-tile__note">
          <Pending failed />
        </p>
      ) : (
        <div
          className="cl-tile__skeleton"
          style={reserve ? undefined : { height }}
          aria-hidden="true"
        />
      );
  } else if (shown.state === 'readout') {
    body = asTable ? (
      <DataTable table={shown.table} caption={title} testId="tile-table" />
    ) : (
      <TteReadout result={result as TteResult} ctx={built!.ctx} />
    );
  } else if (shown.state === 'dom') {
    const own =
      !asTable && result?.ok ? (props.render?.(result, built!.ctx, view.body) ?? null) : null;
    body = own ?? <DataTable table={shown.table} caption={title} testId="tile-table" />;
  } else if (
    shown.state === 'error' &&
    shown.errors.every((e) => e.code === 'TOO_MANY_BUCKETS' || e.code === 'BINS')
  ) {
    // a valid request the data of the current group cannot count: said in words
    body = (
      <p className="cl-tile__note" role="alert" data-testid="tile-limit">
        {props.limitText ?? t('errorLimits')}
      </p>
    );
  } else if (shown.state === 'error') {
    body = (
      <div className="cl-tile__note" role="alert" data-testid="tile-error">
        <p>{t('errorTitle')}</p>
        <ul className="cl-errors">
          {shown.errors.slice(0, 10).map((e, i) => (
            <li key={i}>
              <code>{e.code}</code> <code>{e.path || '·'}</code> <span>{e.message}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  } else if (shown.state === 'chart') {
    body = asTable ? (
      <DataTable table={shown.table} caption={title} testId="tile-table" />
    ) : (
      <>
        <div className="cl-tile__plot">
          <EChart
            option={shown.option}
            mode={kit.mode!}
            palette={kit.palette!}
            height={wantHeight}
            label={shown.summary}
            onDrawn={onDrawn}
          />
          {props.overlay && result?.ok
            ? props.overlay({ result, ctx: built!.ctx, chart, gen: drawGen })
            : null}
        </div>
        {kind === 'km' && result?.ok && result.type === 'km' ? (
          <RiskTable
            result={result as KmResult}
            ctx={built!.ctx}
            chart={chart}
            gen={drawGen}
            mark={props.riskMark ?? null}
          />
        ) : null}
        {kind === 'response' ? (
          <DataTable table={shown.table} caption={title} testId="tile-counts" />
        ) : null}
        {shown.footer ? (
          <div
            className="cl-tile__footer"
            style={{ paddingLeft: built!.ctx.labelWidth }}
            data-testid="tile-footer"
          >
            <span>← {shown.footer[0]}</span>
            <span>{shown.footer[1]} →</span>
          </div>
        ) : null}
      </>
    );
  } else {
    const msg =
      shown.state === 'empty'
        ? t(
            shown.reason === 'group' &&
              (props.scope?.kind === 'subgroup' || props.scope?.kind === 'safety')
              ? `empty.${props.scope.kind}`
              : `empty.${shown.reason}`,
          )
        : shown.state === 'status'
          ? shown.text
          : t('wrongView');
    body = (
      <>
        <p className="cl-tile__note" data-testid={`tile-${shown.state}`}>
          {msg}
        </p>
        {shown.table && (shown.state !== 'empty' || shown.reason !== 'group') ? (
          <DataTable table={shown.table} caption={title} testId="tile-table" />
        ) : null}
      </>
    );
  }

  const notes = shown?.state === 'chart' && !asTable ? shown.notes : undefined;
  const viewSwitch = (
    <div className="cl-seg" role="group" aria-label={t('viewAs')}>
      <button type="button" aria-pressed={!asTable} onClick={() => setAsTable(false)}>
        {props.viewAs?.chart ?? t('asChart')}
      </button>
      <button
        type="button"
        aria-pressed={asTable}
        onClick={() => setAsTable(true)}
        data-testid="as-table"
      >
        {props.viewAs?.table ?? t('asTable')}
      </button>
    </div>
  );

  return (
    <section
      className="cl-panel cl-tile"
      aria-labelledby={headingId}
      data-view={id}
      data-kind={kind}
      data-testid={`view-${id}`}
      aria-busy={!view.run || undefined}
    >
      <header className="cl-panel__head">
        <div className="cl-tile__title">
          <Heading className="cl-panel__title" id={headingId}>
            {termed(title)}
          </Heading>
          <MethodPopover
            id={id}
            title={title}
            method={method}
            population={pop ? t(popKey, { pop: t(`populations.${pop}`), n: n ?? 0 }) : null}
            fields={fields.map((f) => f.field)}
          />
          {view.edited ? (
            <span className="cl-modified" data-testid="modified">
              {t('modified')}
            </span>
          ) : null}
        </div>
        <div className="cl-tile__tools">
          {actions}
          {actions && switchInHead ? viewSwitch : null}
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
          {dest !== page ? (
            <DestLink
              dest={dest}
              href={props.destHref ?? PAGES.find((p) => p.key === dest)!.path}
            />
          ) : null}
        </div>
      </header>
      {actions && !switchInHead ? (
        // a tile with actions (Dashboard): the view switch at the caption's right, so the head
        // is three layers (title and actions, caption, legend; D71 B-5); on the Charts page it
        // sits in the title bar, after the actions (D74)
        <div className="cl-tile__caprow">
          <p className="cl-panel__cap">{termed(caption)}</p>
          {viewSwitch}
        </div>
      ) : (
        <p className="cl-panel__cap">{termed(caption)}</p>
      )}
      {props.howTo ? (
        <p className="cl-tile__howto" data-testid="tile-howto">
          {props.howTo}
        </p>
      ) : null}
      {props.under}
      {actions && !controls ? null : (
        <div className="cl-tile__bar">
          {controls}
          {actions ? null : viewSwitch}
        </div>
      )}
      <div
        className={reserve ? 'cl-tile__main cl-tile__main--reserve' : 'cl-tile__main'}
        data-testid="tile-main"
        data-reserve={reserve ? 'true' : undefined}
        style={reserve ? reserveStyle(reserve) : { minHeight: !view.run ? height : undefined }}
      >
        {shown?.state === 'chart' && !asTable ? <Legend items={shown.legend} /> : null}
        <div className="cl-tile__body">
          <ScrollBox className="cl-tile__scroll" labelledBy={headingId}>
            <div ref={bodyRef} style={{ minWidth: minWidth(kind, widest, result, narrow, stack) }}>
              {body}
            </div>
          </ScrollBox>
        </div>
        {shown?.state === 'chart' && !asTable ? props.after : null}
        {notes?.length ? (
          <ul className="cl-tile__notes" data-testid="tile-notes">
            {notes.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        ) : null}
      </div>
      {summaryText ? (
        <p className="cl-sr-only" data-testid="tile-summary">
          {summaryText}
        </p>
      ) : null}
    </section>
  );
}

/** Focusable elements, in document order. */
const focusables = () =>
  [
    ...document.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((e) => e.offsetParent !== null || e === document.activeElement);

export function MethodPopover({
  id,
  title,
  method,
  population,
  fields,
}: {
  id: string;
  title: string;
  method: string;
  population: string | null;
  fields: string[];
}) {
  const t = useTranslations('chart');
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const toInspector = useRef(false);
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || e.shiftKey) return;
    const inside = [...e.currentTarget.querySelectorAll<HTMLElement>('a[href], button')];
    if (inside.length && document.activeElement !== inside[inside.length - 1]) return;
    // past the last item: close and continue after the ⓘ button
    e.preventDefault();
    setOpen(false);
    const all = focusables();
    const i = trigger.current ? all.indexOf(trigger.current) : -1;
    requestAnimationFrame(() => (all[i + 1] ?? trigger.current)?.focus());
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <IconButton
          ref={trigger}
          label={t('methodFor', { title })}
          title={t('method')}
          data-testid="tile-method"
        >
          <InfoIcon />
        </IconButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="cl-method"
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          onKeyDown={onKeyDown}
          onCloseAutoFocus={(e) => {
            // going to the Inspector: focus goes to its tabs, not back to the ⓘ button
            if (toInspector.current) e.preventDefault();
            toInspector.current = false;
          }}
          data-testid="method-popover"
        >
          <h3 className="cl-method__title">{t('method')}</h3>
          {population ? <p>{population}</p> : null}
          <p>{method}</p>
          {fields.length ? (
            <p>
              {t('sources')}{' '}
              {fields.map((f, i) => (
                <span key={f}>
                  {i ? t('listSep') : ''}
                  <code>{f}</code>
                </span>
              ))}
            </p>
          ) : null}
          <button
            type="button"
            className="cl-linkbtn"
            onClick={() => {
              toInspector.current = true;
              setOpen(false);
              inspectView(id, trigger.current, 'request');
            }}
          >
            {t('openInInspector')}
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
