'use client';

/**
 * The drawing of one lane (SVG), the time axis and the legend samples. Colours come from tokens
 * through CSS classes (`.cl-tl__*` in src/app/globals.css); the study treatment takes its arm's
 * colour, every other part is ink or neutral and told apart by shape. Every drawn part carries
 * its facts as data attributes (kind, ISO start and end, open, value) and its anchor x.
 */
import type { ArmStyle } from '../charts/tokens';
import { aliveBox, barBox, deathPath, LANE_H, MID_Y, PD_Y, pdPath } from './geometry';
import type { Bar, Lane, Mark } from './model';
import { monthTicks, type TimeScale } from './scale';

/** The 45° hatch of line 3, one pattern per SVG (ids from useId). */
export function Hatch({ id }: { id: string }) {
  return (
    <defs>
      <pattern
        id={id}
        width="5"
        height="5"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(45)"
      >
        <rect width="5" height="5" className="cl-tl__hatchbg" />
        <line x1="0" y1="0" x2="0" y2="5" className="cl-tl__hatchline" />
      </pattern>
    </defs>
  );
}

const dataOf = (
  kind: string,
  start: string,
  end: string,
  open: boolean,
  value: string | null,
  anchor: 'start' | 'center',
  x: number,
) => ({
  'data-kind': kind,
  'data-start': start,
  'data-end': end,
  'data-open': open ? 'true' : 'false',
  'data-value': value ?? '',
  'data-anchor': anchor,
  'data-x': Math.round(x * 100) / 100,
});

/** A cohort line is hatched when its number is even (line 2, line 4). */
export const lotHatched = (bar: Bar): boolean => bar.kind === 'lot' && (bar.line ?? 1) % 2 === 0;

export function BarShape({
  bar,
  scale,
  armStyle,
  hatch,
}: {
  bar: Bar;
  scale: TimeScale;
  armStyle: Record<string, ArmStyle>;
  hatch: string;
}) {
  const box = barBox(scale, bar.startDay, bar.endDay, bar.open);
  const arm = bar.kind === 'trt' && bar.value ? armStyle[bar.value] : undefined;
  // a cohort line: odd lines filled, even lines hatched, so neighbours always differ
  const hatched = bar.kind === 'line3' || (bar.kind === 'lot' && lotHatched(bar));
  return (
    <path
      d={box.d}
      className={`cl-tl__bar cl-tl__bar--${bar.kind}`}
      style={
        bar.kind === 'trt'
          ? { fill: arm ? `var(--cl-${arm.token})` : 'var(--cl-data-3)' }
          : hatched
            ? { fill: `url(#${hatch})` }
            : undefined
      }
      {...dataOf(bar.kind, bar.startIso, bar.endIso, bar.open, bar.value, 'start', box.x0)}
      data-day-start={bar.startDay}
      data-day-end={bar.endDay}
      data-line={bar.line}
    />
  );
}

export function MarkShape({ mark, scale }: { mark: Mark; scale: TimeScale }) {
  const x = scale.x(mark.day);
  const data = dataOf(
    mark.kind,
    mark.iso,
    mark.iso,
    false,
    mark.value,
    mark.kind === 'pd' ? 'center' : 'start',
    x,
  );
  if (mark.kind === 'pd')
    return (
      <path
        d={pdPath(x)}
        className="cl-tl__pd"
        {...data}
        data-day-start={mark.day}
        data-day-end={mark.day}
      />
    );
  if (mark.kind === 'death')
    return (
      <path
        d={deathPath(x)}
        className="cl-tl__death"
        {...data}
        data-day-start={mark.day}
        data-day-end={mark.day}
      />
    );
  return (
    <rect
      {...aliveBox(x)}
      className="cl-tl__alive"
      {...data}
      data-day-start={mark.day}
      data-day-end={mark.day}
    />
  );
}

/** The parts of a lane: the follow-up line, the bars, then the marks (end mark last). */
export function LaneParts({
  lane,
  scale,
  armStyle,
  hatch,
}: {
  lane: Lane;
  scale: TimeScale;
  armStyle: Record<string, ArmStyle>;
  hatch: string;
}) {
  return (
    <>
      <line
        x1={scale.x(1)}
        x2={scale.x(lane.endDay)}
        y1={MID_Y}
        y2={MID_Y}
        className="cl-tl__follow"
        data-follow-to={lane.endDay}
      />
      {lane.bars.map((b, i) => (
        <BarShape key={`${b.kind}-${i}`} bar={b} scale={scale} armStyle={armStyle} hatch={hatch} />
      ))}
      {lane.marks.map((m) => (
        <MarkShape key={m.kind} mark={m} scale={scale} />
      ))}
    </>
  );
}

/** The scale's facts on its SVG, so a reader of the page can compute every x. */
export const scaleData = (s: TimeScale) => ({
  'data-d0': s.d0,
  'data-d1': s.d1,
  'data-x0': s.x0,
  'data-x1': s.x0 + s.width,
});

/** A first response on a lane (the analysis page's swimmer plot only): a dot above the bars, at
 * the height of the progression mark, in the response's thin-mark colour (`bor-*-mark`, D38). */
export interface LaneExtra {
  day: number;
  /** CR or PR. */
  value: string;
  /** The colour token, without its `--cl-` prefix. */
  token: string;
}

export function ResponseDot({ x, extra }: { x: number; extra: LaneExtra }) {
  return (
    <circle
      cx={x}
      cy={PD_Y - 1}
      r={4}
      className="cl-tl__resp"
      style={{ fill: `var(--cl-${extra.token})` }}
      data-kind="response"
      data-value={extra.value}
      data-day-start={extra.day}
      data-day-end={extra.day}
      data-x={x}
    />
  );
}

/** One lane as its own SVG. */
export function LaneSvg({
  lane,
  scale,
  width,
  armStyle,
  hatch,
  extra,
}: {
  lane: Lane;
  scale: TimeScale;
  width: number;
  armStyle: Record<string, ArmStyle>;
  hatch: string;
  /** Opt-in (the analysis page): the first response. */
  extra?: LaneExtra | null;
}) {
  return (
    <svg
      className="cl-tl__svg"
      width={width}
      height={LANE_H}
      aria-hidden="true"
      data-testid="lane-svg"
      {...scaleData(scale)}
    >
      {lane.bars.some((b) => b.kind === 'line3' || (b.kind === 'lot' && lotHatched(b))) ? (
        <Hatch id={hatch} />
      ) : null}
      <LaneParts lane={lane} scale={scale} armStyle={armStyle} hatch={hatch} />
      {extra ? <ResponseDot x={scale.x(extra.day)} extra={extra} /> : null}
    </svg>
  );
}

export const AXIS_H = 44;

/** Month ticks and the axis title. */
export function TimeAxis({
  scale,
  width,
  title,
  format,
  hidden = false,
}: {
  scale: TimeScale;
  width: number;
  title: string;
  format: (month: number) => string;
  /** Hidden from assistive technology (inside a list, whose description gives the title). */
  hidden?: boolean;
}) {
  const { ticks, step } = monthTicks(scale);
  return (
    <svg
      className="cl-tl__axis"
      width={width}
      height={AXIS_H}
      {...(hidden ? { 'aria-hidden': true } : { role: 'img', 'aria-label': title })}
      data-testid="time-axis"
      data-step={step ?? ''}
      {...scaleData(scale)}
    >
      <line
        x1={scale.x0}
        x2={scale.x0 + scale.width}
        y1={AXIS_H - 1}
        y2={AXIS_H - 1}
        className="cl-tl__axisline"
      />
      {ticks.map((t) => (
        <g key={t.month} data-month={t.month} data-x={Math.round(t.x * 100) / 100}>
          <line x1={t.x} x2={t.x} y1={AXIS_H - 6} y2={AXIS_H - 1} className="cl-tl__axisline" />
          <text x={t.x} y={AXIS_H - 10} textAnchor="middle" className="cl-tl__tick">
            {format(t.month)}
          </text>
        </g>
      ))}
      <text x={scale.x0} y={14} className="cl-tl__axistitle">
        {title}
      </text>
    </svg>
  );
}

export type SampleKind =
  | 'trt'
  | 'line2'
  | 'line3'
  | 'lot'
  | 'lotEven'
  | 'open'
  | 'pd'
  | 'death'
  | 'alive'
  | 'last'
  | 'follow'
  | 'response'
  | 'visit';

/** A sample of a lane part, as drawn (28 × 20 px; a response label 30 px): the legend's items and
 * the first cell of the panel's event table. A study treatment sample takes its arm's colour. */
export function Sample({
  kind,
  arm,
  open = false,
  value,
  hatch,
}: {
  kind: SampleKind;
  arm?: ArmStyle | undefined;
  open?: boolean;
  /** The text of a response label. */
  value?: string;
  hatch: string;
}) {
  const s = { d0: 0, d1: 20, x0: 4, width: 20, x: (d: number) => 4 + d } as TimeScale;
  const bar = (k: 'trt' | 'line2' | 'line3' | 'lot' | 'lotEven', o: boolean) => (
    <path
      d={barBox(s, 0, 20, o).d}
      className={`cl-tl__bar cl-tl__bar--${k === 'lotEven' ? 'lot' : k}`}
      style={
        k === 'trt'
          ? { fill: arm ? `var(--cl-${arm.token})` : 'var(--cl-data-3)' }
          : k === 'line3' || k === 'lotEven'
            ? { fill: `url(#${hatch})` }
            : undefined
      }
    />
  );
  const w = kind === 'response' ? 30 : 28;
  return (
    <svg
      className="cl-tl__sample"
      width={w}
      height="20"
      // a response's boxed letters are its value: read out; every other sample is decoration
      {...(kind === 'response' && value
        ? { role: 'img', 'aria-label': value }
        : { 'aria-hidden': true })}
      data-sample={kind}
    >
      {kind === 'line3' || kind === 'lotEven' ? <Hatch id={hatch} /> : null}
      {kind === 'response' ? (
        <g className="cl-ptl__resp">
          <rect x={2} y={1} width={26} height={18} />
          <text x={15} y={14} textAnchor="middle">
            {value}
          </text>
        </g>
      ) : kind === 'visit' ? (
        <rect x={13} y={3} width={2} height={14} className="cl-ptl__mark" />
      ) : (
        <g transform="translate(0 -9)">
          {kind === 'trt' ||
          kind === 'line2' ||
          kind === 'line3' ||
          kind === 'lot' ||
          kind === 'lotEven' ? (
            bar(kind, open)
          ) : kind === 'open' ? (
            bar('line2', true)
          ) : kind === 'follow' ? (
            <line x1={2} x2={26} y1={MID_Y} y2={MID_Y} className="cl-tl__follow" />
          ) : kind === 'pd' ? (
            <path d={pdPath(14)} transform="translate(0 11)" className="cl-tl__pd" />
          ) : kind === 'death' ? (
            <path d={deathPath(9)} className="cl-tl__death" />
          ) : (
            <rect {...aliveBox(9)} className="cl-tl__alive" />
          )}
        </g>
      )}
    </svg>
  );
}
