'use client';

/**
 * A chart tile: title, a plain-language caption, the ⓘ method popover,
 * the Inspector icon (shown on hover and focus), the destination link, the legend, a chart /
 * table switch and the chart itself. The tile registers its view, runs the request with the
 * current group and draws the engine's result; every number comes from that result.
 */
import { Popover } from 'radix-ui';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from '../../i18n/navigation';
import { show, columnLabels, DEFAULT_DRAW, type Draw, type ViewKind } from '../charts/build/index';
import type { Ctx } from '../charts/build/types';
import { DataTable } from '../charts/DataTable';
import { EChart } from '../charts/EChart';
import { Legend } from '../charts/Legend';
import { textWidth } from '../charts/measure';
import { RiskTable } from '../charts/RiskTable';
import { useChartKit } from '../charts/useChartKit';
import { IconButton } from '../components/IconButton';
import { DestIcon, InfoIcon, InspectorIcon } from '../components/icons';
import { Pending } from '../components/Skeleton';
import { useData } from '../data/store';
import { PAGES, type PageKey } from '../shell/pages';
import { usedFields } from './fields';
import { inspectView } from './inspect';
import { useViews, type Body } from './registry';
import { useView } from './useView';
import { jointCounts } from './joint';
import type { ECharts } from '../charts/runtime';
import type { KmResult, TteResult } from '../../engine/analysis/index.ts';
import { TteReadout } from '../charts/TteReadout';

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
  original: Body;
  /** Chart height in px (content such as a forest plot may ask for more). */
  height?: number;
  draw?: Partial<Draw>;
  /** Height (px) reserved for the legend, chart and notes, per layout width (wide ≥ 1280 px,
   * mid 600–1279 px, narrow < 600 px): the tallest the drawn default view reaches there in any
   * language. Loading placeholder and drawn tile both take at least this height, so the page
   * does not jump when the chart arrives. */
  reserve?: { wide: number; mid: number; narrow: number };
  /** Controls in the bar under the caption (form switch, endpoint toggle, ...). */
  controls?: ReactNode;
  /** Actions at the end of the title bar ("Add to dashboard", "Remove", ...). */
  actions?: ReactNode;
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
const MIN_WIDTH: Partial<Record<ViewKind, number>> = { km: 560, forest: 720, flow: 680 };

const labelColumn = (kind: ViewKind, widest: number, orientation: 'v' | 'h') => {
  if (kind === 'km') return Math.max(104, Math.ceil(widest + 22 + 8 + 20));
  if (kind === 'forest') return Math.max(140, Math.ceil(widest + 28));
  if (kind === 'response') return Math.ceil(widest + 16);
  if (kind === 'aggregate' && orientation === 'h') return Math.ceil(widest + 16);
  return 0;
};

export function ViewTile(props: TileProps) {
  const { id, page, kind, dest, original, controls, actions } = props;
  const current = useViews((s) => s.edits[id] ?? s.defs[id]?.original) ?? original;
  const title = resolve(props.title, current);
  const t = useTranslations('chart');
  const tp = useTranslations('pages');
  const kit = useChartKit();
  const status = useData((s) => s.status);
  const prepared = useData((s) => s.prepared);
  const view = useView(id, page, kind, title, original);
  // An edited request is described by the Inspector, not by texts written for the original.
  const caption = view.edited ? t('editedCaption') : resolve(props.caption, view.body);
  const method = view.edited ? t('editedMethod') : resolve(props.method, view.body);
  const setRender = useViews((s) => s.setRender);
  const draw: Draw = { ...DEFAULT_DRAW, ...props.draw };
  const [asTable, setAsTable] = useState(false);
  const [bodyRef, width] = useWidth<HTMLDivElement>();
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
    widest,
    kind,
    view.body,
    draw.form,
    draw.orientation,
    draw.band,
    draw.hideEmpty,
    prepared,
  ]);

  const showChart = built?.shown.state === 'chart' && !asTable;
  const summaryText =
    built && (built.shown.state === 'chart' || built.shown.state === 'readout')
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
  const n = result?.ok ? result.group.count : null;
  const pop = result?.ok ? result.group.population : null;
  const fields = usedFields(view.run?.request ?? null);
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
    !!shown && (shown.state === 'chart' || (shown.state === 'readout' && estimated)) && !asTable;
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
  } else if (
    shown.state === 'error' &&
    shown.errors.every((e) => e.code === 'TOO_MANY_BUCKETS' || e.code === 'BINS')
  ) {
    // a valid request the data of the current group cannot count: said in words
    body = (
      <p className="cl-tile__note" role="alert" data-testid="tile-limit">
        {t('errorLimits')}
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
        <EChart
          option={shown.option}
          mode={kit.mode!}
          palette={kit.palette!}
          height={wantHeight}
          label={shown.summary}
          onDrawn={onDrawn}
        />
        {kind === 'km' && result?.ok && result.type === 'km' ? (
          <RiskTable result={result as KmResult} ctx={built!.ctx} chart={chart} gen={drawGen} />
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
        ? t(`empty.${shown.reason}`)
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

  return (
    <section
      className="cl-panel cl-tile"
      aria-labelledby={headingId}
      data-view={id}
      data-testid={`view-${id}`}
      aria-busy={!view.run || undefined}
    >
      <header className="cl-panel__head">
        <div className="cl-tile__title">
          <h2 className="cl-panel__title" id={headingId}>
            {title}
          </h2>
          <MethodPopover
            id={id}
            title={title}
            method={method}
            population={pop ? t('population', { pop: t(`populations.${pop}`), n: n ?? 0 }) : null}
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
          <IconButton
            label={t('inspect')}
            className="cl-icon-btn cl-tile__inspect"
            data-testid="tile-inspect"
            onClick={(e) => inspectView(id, e.currentTarget)}
          >
            <InspectorIcon />
          </IconButton>
          {dest !== page ? (
            <Link
              className="cl-dest"
              href={PAGES.find((p) => p.key === dest)!.path}
              title={t('opensIn', { page: tp(dest) })}
            >
              {tp(dest)}
              <DestIcon />
            </Link>
          ) : null}
        </div>
      </header>
      <p className="cl-panel__cap">{caption}</p>
      <div className="cl-tile__bar">
        {controls}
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
      </div>
      <div
        className={reserve ? 'cl-tile__main cl-tile__main--reserve' : 'cl-tile__main'}
        data-testid="tile-main"
        data-reserve={reserve ? 'true' : undefined}
        style={
          reserve
            ? ({
                '--reserve-wide': `${reserve.wide}px`,
                '--reserve-mid': `${reserve.mid}px`,
                '--reserve-narrow': `${reserve.narrow}px`,
              } as CSSProperties)
            : { minHeight: !view.run ? height : undefined }
        }
      >
        {shown?.state === 'chart' && !asTable ? <Legend items={shown.legend} /> : null}
        <div className="cl-tile__body">
          <div className="cl-tile__scroll">
            <div ref={bodyRef} style={{ minWidth: MIN_WIDTH[kind] }}>
              {body}
            </div>
          </div>
        </div>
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

function MethodPopover({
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
