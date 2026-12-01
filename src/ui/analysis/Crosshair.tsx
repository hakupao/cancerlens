'use client';

/**
 * The Kaplan-Meier crosshair: a layer over the plot area (positions from the chart, as the risk
 * table does), transparent until used. A pointer moving over the plot (a tap on a touch screen)
 * places a vertical line at that time, rounded to a whole day; the layer is focusable and the
 * arrow keys move between the curves' row times (Home / End: the first and last, Esc hides it).
 * The reading (`crosshair.ts`) names the time in months and days and, per curve, S(t) with its
 * interval, the patients at risk and the events so far; it is read out 600 ms after the last
 * move. The risk table marks its column (`onMark`).
 *
 * The reading never covers the line. From 600 px wide it sits beside it, on the side with more
 * room within the part of the chart in view (at least 160 px there), as wide as that side allows
 * (its rows wrap); it follows a sideways scroll and is hidden while the line is scrolled out of
 * view. Below 600 px (`NARROW`) neither side has room: the reading goes into the page's flow,
 * under the risk table (the tile's `after`, slot `XHAIR_SLOT`), where every row of it can be
 * read however many curves there are. A key that moves the line out of view scrolls the chart
 * to it.
 */
import { useTranslations } from 'next-intl';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { KmResult } from '../../engine/analysis/index.ts';
import { kmModel } from '../charts/build/km';
import type { Ctx } from '../charts/build/types';
import { toDays, toMonths } from '../charts/format';
import type { ECharts } from '../charts/runtime';
import { readAt, step, stopsOf } from './crosshairReading';

const ANNOUNCE_MS = 600;
/** The reading beside the line takes at most this width, and needs at least the narrower. */
const MAX_BOX = 420;
const MIN_BOX = 160;
/** Below this width the reading is in the page's flow (the same query as the CSS of the area). */
export const NARROW = '(max-width: 599px)';
/** The id of the element the narrow reading goes into (AnalysisPage). */
export const XHAIR_SLOT = 'km-xhair-slot';

const subscribeNarrow = (on: () => void) => {
  const q = window.matchMedia(NARROW);
  q.addEventListener('change', on);
  return () => q.removeEventListener('change', on);
};
const isNarrow = () => window.matchMedia(NARROW).matches;

export function Crosshair({
  result,
  ctx,
  chart,
  gen,
  onMark,
}: {
  result: KmResult;
  ctx: Ctx;
  chart: ECharts | null;
  gen: number;
  onMark: (t: number | null) => void;
}) {
  const t = useTranslations('analysis.crosshair');
  const m = useMemo(() => kmModel(result, ctx), [result, ctx]);
  const stops = useMemo(() => stopsOf(result.curves), [result]);
  const last = stops.length ? stops[stops.length - 1]! : 0;
  const [at, setAt] = useState<number | null>(null);
  const [live, setLive] = useState('');
  const moved = useRef(false);
  const byKey = useRef(false);
  const layerRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrow, () => false);
  // a new result (endpoint, grouping, group): the line goes
  const [seen, setSeen] = useState(result);
  if (seen !== result) {
    setSeen(result);
    setAt(null);
  }
  useEffect(() => onMark(at), [at, onMark]);

  const f = ctx.labels.fmt;
  const readings = at === null ? null : m.curves.map((c) => readAt(result.curves[c.index]!, at));
  const sentence =
    at === null || !readings
      ? null
      : t('spoken', {
          time: t('time', { m: f.num(toMonths(at), 1), d: f.int(at) }),
          list: m.curves
            .map((c, i) =>
              t('spokenCurve', {
                label: c.label,
                s: f.pct(readings[i]!.surv),
                risk: f.int(readings[i]!.atRisk),
                events: f.int(readings[i]!.events),
              }),
            )
            .join(ctx.labels.t('listSep')),
        });
  useEffect(() => {
    if (!moved.current || sentence === null) return;
    const id = window.setTimeout(() => {
      moved.current = false;
      setLive(sentence);
    }, ANNOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [sentence]);

  // the reading within the visible part of the scroller (see above)
  useLayoutEffect(() => {
    const layer = layerRef.current;
    const scroller = layer?.closest<HTMLElement>('.cl-tile__scroll');
    if (!layer || !scroller || at === null) return;
    const line = () => layer.querySelector<HTMLElement>('.cl-xhair__line');
    if (byKey.current) {
      byKey.current = false;
      const l = line();
      if (l) {
        const s = scroller.getBoundingClientRect();
        const x = l.getBoundingClientRect().left;
        if (x < s.left + 24 || x > s.right - 24) scroller.scrollLeft += x - (s.left + s.width / 2);
      }
    }
    const fit = () => {
      const box = boxRef.current;
      const l = line();
      if (!box || !l || narrow) return;
      const s = scroller.getBoundingClientRect();
      const lr = layer.getBoundingClientRect();
      const x = l.getBoundingClientRect().left;
      // the line scrolled out of view: so is its reading
      if (x < s.left || x > s.right) {
        box.style.visibility = 'hidden';
        box.dataset['place'] = 'hidden';
        return;
      }
      box.style.visibility = '';
      // the room beside the line within the part in view, 8 px from the line and the edge
      const roomRight = s.right - 8 - (x + 8);
      const roomLeft = x - 8 - (s.left + 8);
      const toLeft = roomLeft > roomRight;
      const room = Math.min(MAX_BOX, Math.max(MIN_BOX, toLeft ? roomLeft : roomRight));
      // as wide as that side allows (the rows wrap): never over the line
      box.style.maxWidth = `${room}px`;
      const w = box.offsetWidth;
      box.style.left = `${(toLeft ? x - 8 - w : x + 8) - lr.left}px`;
      box.dataset['place'] = toLeft ? 'left' : 'right';
    };
    fit();
    scroller.addEventListener('scroll', fit, { passive: true });
    window.addEventListener('resize', fit);
    return () => {
      scroller.removeEventListener('scroll', fit);
      window.removeEventListener('resize', fit);
    };
  }, [at, gen, result, narrow]);

  if (!chart || gen === 0) return null;
  const px = (months: number) => {
    const v = chart.convertToPixel({ xAxisIndex: 0 }, months);
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  const py = (s: number) => {
    const v = chart.convertToPixel({ yAxisIndex: 0 }, s);
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  const x0 = px(0);
  const x1 = px(m.xMax);
  const yTop = py(1);
  const yBottom = py(0);
  if (x0 === null || x1 === null || yTop === null || yBottom === null) return null;

  const place = (clientX: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const months = chart.convertFromPixel({ xAxisIndex: 0 }, x0 + clientX - rect.left);
    if (typeof months !== 'number' || !Number.isFinite(months)) return;
    moved.current = true;
    setAt(Math.min(Math.max(0, Math.round(toDays(months))), Math.ceil(last)));
  };
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    let next: number | null | undefined;
    if (e.key === 'ArrowRight') next = step(stops, at, 1);
    else if (e.key === 'ArrowLeft') next = step(stops, at, -1);
    else if (e.key === 'Home') next = stops[0] ?? null;
    else if (e.key === 'End') next = stops.length ? last : null;
    else if (e.key === 'Escape' && at !== null) next = null;
    else return;
    e.preventDefault();
    moved.current = next !== null;
    byKey.current = next !== null;
    setAt(next);
  };
  const lineX = at === null ? null : px(toMonths(at));
  const box =
    at !== null && readings ? (
      <div
        ref={boxRef}
        className={narrow ? 'cl-xhair__box cl-xhair__box--flow' : 'cl-xhair__box'}
        data-place={narrow ? 'flow' : undefined}
        data-testid="crosshair-readout"
        aria-hidden="true"
      >
        <div className="cl-xhair__time" data-testid="xhair-time">
          {t('time', { m: f.num(toMonths(at), 1), d: f.int(at) })}
        </div>
        {m.curves.map((c, i) => {
          const r = readings[i]!;
          return (
            <div key={i} className="cl-xhair__row" data-testid="xhair-row">
              <span className="cl-xhair__label">
                <svg className="cl-legend__line" viewBox="0 0 22 10" aria-hidden="true">
                  <line
                    x1="1"
                    y1="5"
                    x2="21"
                    y2="5"
                    style={{ stroke: `var(--cl-${c.token})` }}
                    strokeDasharray={c.dash ? c.dash.join(' ') : undefined}
                  />
                </svg>
                {c.label}
              </span>
              <span data-testid="xhair-s" data-value={r.surv}>
                {f.pct(r.surv)}
              </span>
              <span data-testid="xhair-ci">
                {r.lower === null || r.upper === null ? '—' : `${f.pct(r.lower)}–${f.pct(r.upper)}`}
              </span>
              <span data-testid="xhair-risk" data-value={r.atRisk}>
                {t('atRisk', { n: f.int(r.atRisk) })}
              </span>
              <span data-testid="xhair-events" data-value={r.events}>
                {t('events', { n: f.int(r.events) })}
              </span>
            </div>
          );
        })}
      </div>
    ) : null;
  // on a narrow screen: in the page's flow, under the risk table
  const slot =
    narrow && typeof document !== 'undefined' ? document.getElementById(XHAIR_SLOT) : null;
  return (
    <>
      <div
        ref={layerRef}
        className="cl-xhair"
        style={{ left: x0, top: yTop, width: x1 - x0, height: yBottom - yTop }}
        tabIndex={0}
        role="group"
        aria-label={t('label')}
        aria-describedby={`${result.param}-xhair-help`}
        data-testid="crosshair"
        data-t={at ?? undefined}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse') place(e.clientX, e.currentTarget);
        }}
        onPointerDown={(e) => place(e.clientX, e.currentTarget)}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse' && document.activeElement !== e.currentTarget) setAt(null);
        }}
        onKeyDown={onKey}
      >
        <span className="cl-sr-only" id={`${result.param}-xhair-help`}>
          {t('help')}
        </span>
        {lineX !== null ? (
          <span className="cl-xhair__line" style={{ left: lineX - x0 }} aria-hidden="true" />
        ) : null}
        {narrow ? null : box}
      </div>
      {slot && box ? createPortal(box, slot) : null}
      <p className="cl-sr-only" aria-live="polite" data-testid="xhair-live">
        {live}
      </p>
    </>
  );
}
