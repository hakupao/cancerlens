'use client';

/**
 * The data table's timeline view (a swimmer plot): one lane per randomized subject of the rows'
 * scope, on one time axis whose domain is the whole of ADSL (day 1 to the longest lane), so the
 * lanes do not move when the group changes. Loaded on demand from the data page.
 *
 * A list with one tab stop (`aria-activedescendant`, as the grid): the arrows, Page Up / Down,
 * Home and End move the current lane, Enter opens its subject, Escape closes the panel. The rows
 * are virtualized (TanStack Virtual; the current lane is always rendered). The selected subject
 * does not filter: their lane is marked (`aria-current`) and scrolled into view.
 */
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import { useFormatter, useTranslations } from 'next-intl';
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import type { ArmStyle } from '../charts/tokens';
import { ArmMarker } from '../components/ArmMarker';
import { useFieldNames } from '../components/useFieldNames';
import { itemWords, laneItems, laneLabel, type Named, type Translate } from './describe';
import { LANE_H, PAD_LEFT, PAD_RIGHT } from './geometry';
import { AXIS_H, LaneSvg, Sample, TimeAxis, type LaneExtra } from './Lane';
import { laneDomain, sortLanes, swimLanes, type LaneSort, type Row } from './model';
import { timeScale } from './scale';

/** The row head: the arm marker and the subject id (pinned on the left). Below 640 px it shows
 * the site and subject number only (the full id stays in its label and title). */
export const HEAD_W = 208;
export const HEAD_W_NARROW = 112;
const NARROW = '(max-width: 639px)';
const shortId = (u: string) => u.split('-').slice(-2).join('-');
/** The lane area is at least this wide; a narrower list scrolls sideways inside. */
export const MIN_LANE_W = 480;

export interface TimelineHandle {
  focus: () => void;
}

export interface TimelineViewProps {
  /** Every ADSL row (the domain and the lanes come from all of them). */
  adsl: readonly Row[];
  /** A subject's ADRS records. */
  adrsOf: (usubjid: string) => readonly Row[];
  /** The subjects of the rows' scope: every one, or a set. */
  scope: { all: true } | { all: false; subjects: ReadonlySet<string> };
  sort: LaneSort;
  selected: string | null;
  armStyle: Record<string, ArmStyle>;
  onSubject: (usubjid: string) => void;
  /** Escape: true when the page used it (closed the panel). */
  onEscape: () => boolean;
  /** Opt-in (the analysis page's swimmer plot; the data page leaves them out): */
  /** the lanes in this order of subjects instead of `sort`; */
  order?: readonly string[];
  /** a first response on a lane (a dot) and its legend entries; */
  extra?: (usubjid: string) => LaneExtra | null;
  extraLegend?: { label: string; token: string }[];
  /** the arrows (← / → too) and a click on a lane select the subject at once; */
  selectOnMove?: boolean;
  /** a fixed height of the list (px) instead of one that follows the window; */
  height?: number;
  /** the sentence over the list instead of the number of the group's lanes; */
  countText?: string;
  /** no hover text (the page has its own reading under the list); */
  noTip?: boolean;
  /** the keys described for this page (the lane selects, Enter too). */
  keysText?: string;
  /** an arm's name in the legend (the dictionary's, in the page's language) instead of its value. */
  armLabel?: (arm: string) => string;
}

/** Month numbers on the axis, in the page's language (a minus sign for months before 0). */
export function useMonthFormat() {
  const format = useFormatter();
  return useCallback((m: number) => format.number(m), [format]);
}

/** The legend: the study treatment once per arm (the row head's marker, a bar in the arm's
 * colour and the arm's name, as TRT01P writes it; the arms in the order of the colour map, the
 * experimental arm first), then the other parts. */
export function Legend({
  armStyle,
  extra,
  armLabel,
}: {
  armStyle: Record<string, ArmStyle>;
  extra?: { label: string; token: string }[] | undefined;
  armLabel?: ((arm: string) => string) | undefined;
}) {
  const t = useTranslations('timeline.legend');
  const hatch = `${useId()}-hatch`;
  // the arm by its name (the Analysis page passes its own; the Data page the dictionary's)
  const names = useFieldNames();
  const armName = armLabel ?? ((arm: string) => names.value('ADSL.TRT01P', arm) ?? arm);
  const items = ['line2', 'line3', 'open', 'follow', 'pd', 'death', 'alive'] as const;
  return (
    <ul className="cl-tl__legend" aria-label={t('label')} data-testid="timeline-legend">
      {Object.entries(armStyle).map(([arm, style]) => (
        <li key={arm} data-kind="trt" data-arm={arm}>
          <ArmMarker style={style} />
          <Sample kind="trt" arm={style} hatch={hatch} />
          <span>{t('trtArm', { arm: armName(arm) })}</span>
        </li>
      ))}
      {items.map((k) => (
        <li key={k} data-kind={k}>
          <Sample kind={k} hatch={hatch} />
          <span>{t(k === 'follow' ? 'followUp' : k)}</span>
        </li>
      ))}
      {(extra ?? []).map((x) => (
        <li key={x.token} data-kind="response" data-token={x.token}>
          <svg className="cl-tl__sample" width="28" height="20" aria-hidden="true">
            <circle
              cx={14}
              cy={10}
              r={4}
              className="cl-tl__resp"
              style={{ fill: `var(--cl-${x.token})` }}
            />
          </svg>
          <span>{x.label}</span>
        </li>
      ))}
    </ul>
  );
}

const TimelineView = forwardRef<TimelineHandle, TimelineViewProps>(function TimelineView(p, ref) {
  const t = useTranslations('timeline');
  const tr = t as unknown as Translate;
  // stored values (the arm, a line's class, a visit, a cause of death) in the reader's language
  const names = useFieldNames();
  const named: Named = (field, v) => names.value(field, v) ?? v;
  const month = useMonthFormat();
  const all = useMemo(() => swimLanes(p.adsl, p.adrsOf), [p.adsl, p.adrsOf]);
  const domain = useMemo(() => laneDomain(all), [all]);
  const scope = p.scope;
  const shown = useMemo(
    () => (scope.all ? all : all.filter((l) => scope.subjects.has(l.usubjid))),
    [all, scope],
  );
  const order = p.order;
  const lanes = useMemo(() => {
    if (!order) return sortLanes(shown, p.sort);
    const rank = new Map(order.map((u, i) => [u, i]));
    return shown
      .filter((l) => rank.has(l.usubjid))
      .sort((a, b) => rank.get(a.usubjid)! - rank.get(b.usubjid)!);
  }, [shown, p.sort, order]);
  const inScope = scope.all ? p.adsl.length : scope.subjects.size;
  const notRandomized = inScope - shown.length;

  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const m = window.matchMedia(NARROW);
    const on = () => setNarrow(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  const headW = narrow ? HEAD_W_NARROW : HEAD_W;
  const laneW = Math.max(MIN_LANE_W, width - headW);
  const scale = useMemo(
    () => timeScale(domain[0], domain[1], laneW - PAD_LEFT - PAD_RIGHT, PAD_LEFT),
    [domain, laneW],
  );

  const [active, setActive] = useState(-1);
  const a = Math.min(active, lanes.length - 1);
  const activeRef = useRef(a);
  activeRef.current = a;
  // the virtualizer's functions change on every scroll: this component is not memoized by the
  // compiler (as the grid)
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtual = useVirtualizer({
    count: lanes.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => LANE_H,
    overscan: 10,
    paddingStart: AXIS_H,
    scrollPaddingStart: AXIS_H,
    rangeExtractor: useCallback((r: Parameters<typeof defaultRangeExtractor>[0]) => {
      const list = defaultRangeExtractor(r);
      if (activeRef.current >= 0 && !list.includes(activeRef.current)) {
        list.push(activeRef.current);
        list.sort((x, y) => x - y);
      }
      return list;
    }, []),
  });

  // the selected subject's lane becomes the current one and is scrolled into view
  const selectedIndex = p.selected ? lanes.findIndex((l) => l.usubjid === p.selected) : -1;
  useEffect(() => {
    if (selectedIndex < 0) return;
    setActive(selectedIndex);
    virtual.scrollToIndex(selectedIndex, { align: 'auto' });
    // only when the selected lane (or its place) changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIndex, p.sort]);

  useImperativeHandle(
    ref,
    () => ({ focus: () => scroller.current?.focus({ preventScroll: true }) }),
    [],
  );

  // what the hover text shows: the lane under the pointer, else the current lane after a key
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const [keyed, setKeyed] = useState(false);
  const [focused, setFocused] = useState(false);

  const id = useId();
  const rowId = (i: number) => `${id}-lane-${i}`;
  const move = (to: number) => {
    const i = Math.max(0, Math.min(lanes.length - 1, to));
    setActive(i);
    virtual.scrollToIndex(i, { align: 'auto' });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== scroller.current) return;
    setKeyed(true);
    setHover(null);
    const page = Math.max(1, Math.floor((scroller.current!.clientHeight - AXIS_H) / LANE_H) - 1);
    const to: Record<string, () => number> = {
      ArrowDown: () => a + 1,
      ArrowUp: () => Math.max(0, a - 1),
      ...(p.selectOnMove ? { ArrowRight: () => a + 1, ArrowLeft: () => Math.max(0, a - 1) } : {}),
      PageDown: () => a + page,
      PageUp: () => Math.max(0, a - page),
      Home: () => 0,
      End: () => lanes.length - 1,
    };
    if (to[e.key] && lanes.length) {
      e.preventDefault();
      const i = Math.max(0, Math.min(lanes.length - 1, to[e.key]!()));
      move(i);
      if (p.selectOnMove) p.onSubject(lanes[i]!.usubjid);
      return;
    }
    if (e.key === 'Enter' && a >= 0) {
      e.preventDefault();
      p.onSubject(lanes[a]!.usubjid);
      return;
    }
    if (e.key === 'Escape' && p.onEscape()) e.preventDefault();
  };

  const tipLane = p.noTip
    ? undefined
    : hover
      ? lanes[hover.i]
      : focused && keyed && a >= 0
        ? lanes[a]
        : undefined;
  const tipAt = useRef<HTMLDivElement>(null);
  const [tipPos, setTipPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const tip = tipAt.current;
    if (!tip || !tipLane) {
      setTipPos(null);
      return;
    }
    let x: number;
    let y: number;
    if (hover) {
      x = hover.x + 14;
      y = hover.y + 18;
    } else {
      const row = document.getElementById(rowId(a));
      const box = (row ?? scroller.current!).getBoundingClientRect();
      x = box.left + headW;
      y = box.bottom + 4;
    }
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const left = Math.max(8, Math.min(x, window.innerWidth - w - 8));
    const top = y + h > window.innerHeight - 8 ? Math.max(8, y - h - 26) : y;
    setTipPos({ left, top });
    // the position follows the pointer and the current lane
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipLane, hover?.x, hover?.y, a, virtual.scrollOffset]);

  const total = headW + laneW;
  const items = virtual.getVirtualItems();
  const hatchBase = `${id}-hatch`;

  return (
    <div className="cl-tl" data-testid="timeline-view">
      <p
        className="cl-dt__count"
        data-testid="timeline-count"
        data-lanes={lanes.length}
        data-unrandomized={notRandomized}
        aria-live="polite"
      >
        {p.countText ?? t(scope.all ? 'countAll' : 'countGroup', { lanes: lanes.length })}
        {notRandomized > 0 ? ` · ${t('notRandomized', { count: notRandomized })}` : ''}
      </p>
      {lanes.length === 0 ? (
        <div className="cl-dt__empty" data-testid="timeline-empty">
          <p>{t('empty')}</p>
        </div>
      ) : null}
      <Legend armStyle={p.armStyle} extra={p.extraLegend} armLabel={p.armLabel} />
      <div
        ref={scroller}
        style={p.height ? { height: p.height } : undefined}
        className="cl-tl__list"
        role="listbox"
        tabIndex={0}
        aria-label={t('listLabel')}
        aria-describedby={`${id}-keys ${id}-axis`}
        aria-activedescendant={a >= 0 && lanes.length ? rowId(a) : undefined}
        onKeyDown={onKeyDown}
        onFocus={(e) => e.target === scroller.current && setFocused(true)}
        onBlur={(e) => {
          if (e.target !== scroller.current) return;
          setFocused(false);
          setKeyed(false);
          delete scroller.current.dataset['pointer'];
        }}
        onMouseDown={() => {
          if (scroller.current) scroller.current.dataset['pointer'] = '';
          setKeyed(false);
        }}
        onMouseLeave={() => setHover(null)}
        data-testid="timeline-list"
        data-lane-w={laneW}
      >
        <span id={`${id}-keys`} className="cl-sr-only">
          {p.keysText ?? t('keys')}
        </span>
        {/* the axis is drawn for the eye (a list holds options only); its title is described */}
        <span id={`${id}-axis`} className="cl-sr-only">
          {t('axis')}
        </span>
        <div className="cl-tl__canvas" style={{ height: virtual.getTotalSize(), width: total }}>
          <div className="cl-tl__axisrow" style={{ width: total, height: AXIS_H }}>
            <div className="cl-tl__head cl-tl__head--axis" style={{ width: headW }} />
            <TimeAxis scale={scale} width={laneW} title={t('axis')} format={month} hidden />
          </div>
          {items.map((v) => {
            const lane = lanes[v.index]!;
            const current = lane.usubjid === p.selected;
            return (
              <div
                key={lane.usubjid}
                id={rowId(v.index)}
                role="option"
                aria-selected={v.index === a}
                aria-current={current ? 'true' : undefined}
                aria-label={laneLabel(lane, tr, named)}
                className={`cl-tl__row${v.index === a ? ' is-active' : ''}${current ? ' is-current' : ''}`}
                style={{ top: v.start, width: total, height: LANE_H }}
                data-subject={lane.usubjid}
                data-index={v.index}
                onMouseDown={() => setActive(v.index)}
                onClick={p.selectOnMove ? () => p.onSubject(lane.usubjid) : undefined}
                onMouseMove={(e) => setHover({ i: v.index, x: e.clientX, y: e.clientY })}
              >
                <div className="cl-tl__head" style={{ width: headW }}>
                  <ArmMarker style={lane.arm ? p.armStyle[lane.arm] : undefined} />
                  {/* a mouse target only: an option holds no control of its own (the keyboard
                      path is the list's Enter, the option's label names the patient) */}
                  <span
                    className="cl-grid__subject cl-tl__subject"
                    onClick={() => p.onSubject(lane.usubjid)}
                    title={narrow ? lane.usubjid : undefined}
                    data-testid="lane-subject"
                  >
                    {narrow ? shortId(lane.usubjid) : lane.usubjid}
                  </span>
                </div>
                <LaneSvg
                  lane={lane}
                  scale={scale}
                  width={laneW}
                  armStyle={p.armStyle}
                  hatch={`${hatchBase}-${v.index}`}
                  extra={p.extra?.(lane.usubjid) ?? null}
                />
              </div>
            );
          })}
        </div>
      </div>
      {tipLane ? (
        <div
          ref={tipAt}
          className="cl-tooltip cl-tl__tip"
          role="tooltip"
          aria-hidden="true"
          data-testid="timeline-tip"
          data-subject={tipLane.usubjid}
          style={tipPos ? { left: tipPos.left, top: tipPos.top } : { visibility: 'hidden' }}
        >
          <p className="cl-tl__tiphead">
            <ArmMarker style={tipLane.arm ? p.armStyle[tipLane.arm] : undefined} />
            <code>{tipLane.usubjid}</code>
          </p>
          <ul>
            {laneItems(tipLane).map((x) => {
              const w = itemWords(x, tr, named);
              return (
                <li key={x.kind} data-kind={x.kind}>
                  <strong>{w.name}</strong> <span className="cl-mono">{w.date}</span> · {w.day}
                  {w.details.length ? (
                    <span className="cl-tl__tipnote"> · {w.details.join(' · ')}</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
});

export default TimelineView;
