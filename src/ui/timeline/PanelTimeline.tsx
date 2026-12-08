'use client';

/**
 * The subject panel's timeline (loaded on demand): three lanes on one time axis, from the
 * earlier of day 1 and the first dated visit (screening comes before randomization) to the last
 * day anything of the subject reaches.
 * 1. Treatment and events: the lane of the list (same model, same drawing).
 * 2. Response assessments: every OVR record as its value in text (CR, PR, SD, PD, NE) in a thin
 *    outlined box, never a response colour; labels that would touch go to another row.
 * 3. Visits: a tick per SV visit that took place and has a date (SVSTDTC − RANDDT + 1); a click,
 *    or Enter on the focused tick (one tab stop, arrows between ticks), opens that visit below.
 * Under it, a table of every item drawn, by date: the same content in text (the details under the
 * item's name, so the table fits the narrowest panel); each row starts with the item's sample as
 * drawn, so the table is also the legend.
 */
import { useFormatter, useTranslations } from 'next-intl';
import {
  Fragment,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import type { ArmStyle } from '../charts/tokens';
import { useFieldNames } from '../components/useFieldNames';
import { tableLayout } from './estimate';
import { tableRows, visitName, type Named, type Translate } from './describe';
import {
  LABEL_GAP,
  LABEL_H,
  LABEL_ROW,
  LABEL_W,
  PAD_RIGHT,
  PANEL_PAD_LEFT,
  tickHits,
} from './geometry';
import { LaneSvg, Sample, scaleData, TimeAxis } from './Lane';
import { panelDomain, responseMarks, staggerRows, swimLane, visitTicks, type Row } from './model';
import { timeScale } from './scale';

const TICK_H = 14;
const VISITS_H = 24;
/** Rows of the event table shown before "Show all". */
export const EVENTS_SHOWN = 12;

/** A visit name whose words never break inside (`follow-up` not at its hyphen): each word with a
 * hyphen kept whole; the name may still break between its words in a tight panel. */
const keepWords = (name: string) =>
  name.split(/( +)/).map((p, k) =>
    p.includes('-') ? (
      <span key={k} className="cl-nowrap">
        {p}
      </span>
    ) : (
      p
    ),
  );

export interface PanelTimelineProps {
  adsl: Row;
  ovr: readonly Row[];
  sv: readonly Row[];
  armStyle: Record<string, ArmStyle>;
  /** Open the visit block of this visit (VISIT) and bring it into view. */
  onVisit: (visit: string) => void;
}

export default function PanelTimeline({ adsl, ovr, sv, armStyle, onVisit }: PanelTimelineProps) {
  const t = useTranslations('timeline');
  const tr = t as unknown as Translate;
  // stored values (the arm, a line's class, a visit, a cause of death) in the reader's language
  const names = useFieldNames();
  const named: Named = (field, v) => names.value(field, v) ?? v;
  const format = useFormatter();
  const lane = useMemo(() => swimLane(adsl, ovr), [adsl, ovr]);
  const responses = useMemo(() => (lane ? responseMarks(ovr, lane.randdt) : []), [lane, ovr]);
  const visits = useMemo(() => (lane ? visitTicks(sv, lane.randdt) : []), [lane, sv]);

  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const id = useId();
  const [focus, setFocus] = useState(0);
  const [all, setAll] = useState(false);
  const tickRefs = useRef<(SVGGElement | null)[]>([]);
  if (!lane) return null;

  const [d0, d1] = panelDomain(lane, visits, responses);
  const scale = timeScale(d0, d1, Math.max(0, width - PANEL_PAD_LEFT - PAD_RIGHT), PANEL_PAD_LEFT);
  const hits = tickHits(visits.map((v) => scale.x(v.day)));
  const rows = staggerRows(
    responses.map((r) => ({ x: scale.x(r.day), width: LABEL_W })),
    LABEL_GAP,
  );
  const nRows = Math.max(1, ...rows.map((r) => r + 1));

  const f = Math.min(focus, visits.length - 1);
  const moveTo = (i: number) => {
    const n = Math.max(0, Math.min(visits.length - 1, i));
    setFocus(n);
    tickRefs.current[n]?.focus();
  };
  const onTickKey = (e: KeyboardEvent<SVGGElement>, i: number) => {
    const to: Record<string, number> = {
      ArrowRight: i + 1,
      ArrowLeft: i - 1,
      Home: 0,
      End: visits.length - 1,
    };
    if (e.key in to) {
      e.preventDefault();
      moveTo(to[e.key]!);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onVisit(visits[i]!.visit);
    }
  };

  const events = tableRows(lane, responses, visits, tr, named);
  const shown = all ? events : events.slice(0, EVENTS_SHOWN);
  // "start to end" with markers in place of the dates
  const spanTpl = t('dateSpan', { start: '\u0001', end: '\u0002' });
  // "at <visit>" with a marker in place of the visit, so the visit's name is kept on one line
  const atTpl = t('atVisit', { visit: '\u0001' });
  // how the table is laid out at this width (estimate.ts measures the same): too narrow for the
  // longest visit name on one line, the names break between their words (never inside one:
  // `word-break: keep-all`); a range of days on one line or two; of dates on one, two or three
  const layout = tableLayout(width);
  const tight = width > 0 && layout.tight;
  const [, between = ''] = spanTpl.split(/\u0001|\u0002/);
  const r = (v: number) => Math.round(v * 100) / 100;

  return (
    <div className="cl-ptl" ref={box} data-testid="panel-timeline" data-subject={lane.usubjid}>
      {width > 0 ? (
        <>
          <TimeAxis
            scale={scale}
            width={width}
            title={t('axis')}
            format={(m) => format.number(m)}
          />
          <p className="cl-ptl__cap">{t('panel.events')}</p>
          <LaneSvg
            lane={lane}
            scale={scale}
            width={width}
            armStyle={armStyle}
            hatch={`${id}-hatch`}
          />
          <p className="cl-ptl__cap">{t('panel.responses')}</p>
          {responses.length ? (
            <svg
              className="cl-tl__svg"
              width={width}
              height={nRows * LABEL_ROW}
              aria-hidden="true"
              data-testid="panel-responses"
              data-rows={nRows}
              {...scaleData(scale)}
            >
              {responses.map((m, i) => {
                const x = scale.x(m.day);
                const y = rows[i]! * LABEL_ROW + 2;
                return (
                  <g
                    key={i}
                    className="cl-ptl__resp"
                    data-kind="response"
                    data-start={m.iso}
                    data-end={m.iso}
                    data-open="false"
                    data-value={m.value}
                    data-anchor="center"
                    data-x={r(x)}
                    data-day-start={m.day}
                    data-day-end={m.day}
                    data-row={rows[i]}
                  >
                    <rect x={x - LABEL_W / 2} y={y} width={LABEL_W} height={LABEL_H} />
                    <text x={x} y={y + LABEL_H - 5} textAnchor="middle">
                      {m.value}
                    </text>
                  </g>
                );
              })}
            </svg>
          ) : (
            <p className="cl-ptl__none">{t('panel.noResponse')}</p>
          )}
          <p className="cl-ptl__cap">{t('panel.visits')}</p>
          <svg
            className="cl-tl__svg cl-ptl__visits"
            width={width}
            height={VISITS_H}
            role="group"
            aria-label={t('panel.visitsLabel')}
            aria-describedby={`${id}-vkeys`}
            data-testid="panel-visits"
            {...scaleData(scale)}
          >
            <line
              x1={scale.x0}
              x2={scale.x0 + scale.width}
              y1={VISITS_H / 2}
              y2={VISITS_H / 2}
              className="cl-ptl__visitline"
            />
            {visits.map((v, i) => {
              const x = scale.x(v.day);
              return (
                <g
                  key={v.visitnum}
                  ref={(el) => {
                    tickRefs.current[i] = el;
                  }}
                  className="cl-ptl__tick"
                  role="button"
                  tabIndex={i === f ? 0 : -1}
                  aria-label={t('panel.visitButton', {
                    visit: visitName(named, v.visit),
                    date: v.iso,
                    day: v.day,
                  })}
                  onClick={() => {
                    setFocus(i);
                    onVisit(v.visit);
                  }}
                  onKeyDown={(e) => onTickKey(e, i)}
                  onFocus={() => setFocus(i)}
                  data-tick-visit={v.visit}
                >
                  <rect
                    className="cl-ptl__hit"
                    x={hits[i]![0]}
                    y={0}
                    width={hits[i]![1] - hits[i]![0]}
                    height={VISITS_H}
                  />
                  <rect className="cl-ptl__ring" x={x - 5} y={1} width={10} height={VISITS_H - 2} />
                  <rect
                    className="cl-ptl__mark"
                    x={x - 1}
                    y={(VISITS_H - TICK_H) / 2}
                    width={2}
                    height={TICK_H}
                    data-kind="visit"
                    data-start={v.iso}
                    data-end={v.iso}
                    data-open="false"
                    data-value={v.visitnum}
                    data-anchor="center"
                    data-x={r(x)}
                    data-day-start={v.day}
                    data-day-end={v.day}
                  >
                    <title>{`${visitName(named, v.visit)} · ${v.iso}`}</title>
                  </rect>
                </g>
              );
            })}
          </svg>
          <span id={`${id}-vkeys`} className="cl-sr-only">
            {t('panel.visitsKeys')}
          </span>
        </>
      ) : null}
      <div className="cl-crf__scroll">
        <table
          className={`cl-table cl-ptl__table${tight ? ' cl-ptl__table--tight' : ''}`}
          data-testid="panel-events"
          data-rows={events.length}
        >
          <caption className="cl-sr-only">{t('panel.table.caption')}</caption>
          <thead>
            <tr>
              <th scope="col">
                {t('panel.table.kind')}
                <span className="cl-ptl__detail">{t('panel.table.details')}</span>
              </th>
              <th scope="col">{t('panel.table.date')}</th>
              <th scope="col" className="is-num">
                {t('panel.table.day')}
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ x, w }, i) => (
              <tr
                key={i}
                data-kind={w.kind}
                data-start={w.start}
                data-end={w.end}
                data-open={w.open ? 'true' : 'false'}
                data-value={w.value}
              >
                <td className="cl-ptl__item">
                  <Sample
                    kind={x.kind}
                    arm={x.kind === 'trt' && lane.arm ? armStyle[lane.arm] : undefined}
                    open={w.open}
                    value={x.kind === 'response' ? w.value : undefined}
                    hatch={`${id}-thatch-${i}`}
                  />
                  <span className="cl-ptl__name">{w.name}</span>
                  {x.kind === 'visit' ? (
                    // the pointer's way to a visit whose tick is too close to its neighbours
                    <button
                      type="button"
                      className="cl-linkbtn cl-ptl__detail"
                      onClick={() => onVisit(x.visit)}
                      data-testid="panel-event-visit"
                      data-for-visit={x.visit}
                    >
                      <span className="cl-ptl__vname">{keepWords(w.details[0] ?? '')}</span>
                    </button>
                  ) : (x.kind === 'response' && x.visit) || (x.kind === 'pd' && x.value) ? (
                    <span className="cl-ptl__detail">
                      {atTpl.split(/(\u0001)/).map((part, k) =>
                        part === '\u0001' ? (
                          <span key={k} className="cl-ptl__vname">
                            {keepWords(
                              visitName(named, (x.kind === 'response' ? x.visit : x.value)!),
                            )}
                          </span>
                        ) : (
                          part
                        ),
                      )}
                    </span>
                  ) : w.details.length ? (
                    <span className="cl-ptl__detail">{w.details.join(' · ')}</span>
                  ) : null}
                </td>
                <td className="cl-mono">
                  {w.start === w.end || layout.dateLines === 1 ? (
                    <span className="cl-nowrap">{w.date}</span>
                  ) : layout.dateLines === 2 ? (
                    // the first date with the word between, then the last
                    <>
                      <span className="cl-nowrap">{`${w.start}${between}`}</span>
                      <wbr />
                      <span className="cl-nowrap">{w.end}</span>
                    </>
                  ) : (
                    // a date is never broken at its hyphens: only around the words between,
                    // on either side of them (<wbr>: also beside 〜, which forbids a break before
                    // it), so the column is as narrow as one date in every language
                    spanTpl.split(/(\u0001|\u0002)/).map((part, k) =>
                      part === '\u0001' || part === '\u0002' ? (
                        <span key={k} className="cl-nowrap">
                          {part === '\u0001' ? w.start : w.end}
                        </span>
                      ) : part ? (
                        <Fragment key={k}>
                          <wbr />
                          {part}
                          <wbr />
                        </Fragment>
                      ) : null,
                    )
                  )}
                </td>
                <td className="is-num">
                  {layout.dayLine ? <span className="cl-nowrap">{w.dayNumber}</span> : w.dayNumber}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {events.length > EVENTS_SHOWN ? (
        <button
          type="button"
          className="cl-linkbtn"
          aria-expanded={all}
          onClick={() => setAll((x) => !x)}
          data-testid="panel-events-toggle"
        >
          {all
            ? t('panel.showFewer', { count: EVENTS_SHOWN })
            : t('panel.showAll', { count: events.length })}
        </button>
      ) : null}
    </div>
  );
}
