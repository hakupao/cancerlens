'use client';

/**
 * The analysis page's data-maturity replay: the published synthetic data as they stood at seven
 * cut-offs, a quarter apart, the last being the published one. One tile drawn in the browser
 * (`views/DataTile.tsx`, no engine request of its own):
 *
 * - a stepper over the cut-offs (a native range with the date as its value text, a button each
 *   way) and, where the reader allows motion, Play / Pause; the endpoint PFS or OS;
 * - the Kaplan-Meier curves of the frame by planned arm, on the x axis of the published data,
 *   and per arm the patients, events and median, then the stratified hazard ratio with its
 *   interval: the page's own requests on the frame (`replay.ts`), so the last frame shows the
 *   numbers of the Kaplan-Meier and comparison tiles above;
 * - the hazard ratio and its interval at every cut-off computed so far, the frame shown larger;
 * - the table view: every cut-off with each arm's patients and events and the ratio.
 *
 * The frames come from a Web Worker of their own (`data/replay.ts`), started when the tile comes
 * near the screen: the frame shown first, the others one by one when the page is idle. Each
 * frame counts the current group as it stood then; a group on data a frame does not hold says
 * so. Under `prefers-reduced-motion` there is no Play (the stepper only) and nothing moves: the
 * charts never animate. The choices are in the address (`rcut`, `rep`); a step replaces the
 * address entry, as the cut-point slider's.
 */
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { evaluate, type Group } from '../../engine/query/index.ts';
import type { Row } from '../../pipeline/adam/types.ts';
import type { Ctx } from '../charts/build/types';
import { EChart } from '../charts/EChart';
import type { T } from '../charts/labels';
import { ARM_CTL, ARM_EXP, ARM_STYLE } from '../charts/tokens';
import { useChartKit } from '../charts/useChartKit';
import { useNarrow } from '../charts/useNarrow';
import { ArmMarker } from '../components/ArmMarker';
import { useGroup } from '../data/group';
import {
  needFrame,
  prefetch,
  replayDates,
  retryReplay,
  stopReplay,
  useReplay,
} from '../data/replay';
import { useData } from '../data/store';
import { loader, useCode } from '../timeline/load';
import { DataTile, type DataTileState } from '../views/DataTile';
import type { Reserve } from '../views/ViewTile';
import {
  dateIndex,
  fetchOrder,
  lastTime,
  outsideFields,
  REPLAY_DATES,
  REPLAY_LAST,
  type FrameRows,
  type ReplayEp,
  type TrendPoint,
} from './replay';
import type { FrameRun } from './replay';

const code = loader(() => import('./replayBuild'));

/** Reserved height (measured: the tallest drawn default view in the three languages at the
 * bounds of each width, PFS and OS, every cut-off). */
export const REPLAY_RESERVE = {
  wide: 715,
  mid: 715,
  tablet: 757,
  narrow: 841,
} satisfies Reserve;
const NO_RESERVE: Reserve = { wide: 0, mid: 0, tablet: 0, narrow: 0 };

/** The time a frame stays on screen while playing. */
export const PLAY_MS = 1600;

/** What a frame's requests read (`engine/analysis/km.ts`, `tte.ts`): the planned arm, the three
 * randomization factors of the stratified comparison, the ITT flag and the endpoint's records. */
const FIELDS = [
  'ADSL.ITTFL',
  'ADSL.TRT01P',
  'ADSL.STRAT1R',
  'ADSL.STRAT2R',
  'ADSL.STRAT3R',
  'ADTTE.PARAMCD',
  'ADTTE.AVAL',
  'ADTTE.CNSR',
];

const ARMS = [ARM_EXP, ARM_CTL];

const REDUCE = '(prefers-reduced-motion: reduce)';
const subscribeMotion = (on: () => void) => {
  const q = window.matchMedia?.(REDUCE);
  q?.addEventListener('change', on);
  return () => q?.removeEventListener('change', on);
};
/** The reader asks for reduced motion (true on the server: no Play until the client knows). */
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia?.(REDUCE).matches ?? false,
    () => true,
  );
}

type Done = FrameRun & { point: TrendPoint };

/** The runs of each frame received, by endpoint and group (kept with the frame). */
const RUNS = new WeakMap<FrameRows, Map<string, Done | 'failed'>>();

export interface ReplaySectionProps {
  ep: ReplayEp;
  cutoff: string;
  onEp: (ep: ReplayEp) => void;
  /** A step to another cut-off (the address entry is replaced). */
  onCutoff: (cutoff: string) => void;
  /** Read a sentence out (the page's live region). */
  announce: (s: string) => void;
  /** The "how to read" line of a tile (plain language), or undefined. */
  howTo?: (tile: string) => string | undefined;
}

export function ReplaySection({ ep, cutoff, onEp, onCutoff, announce, howTo }: ReplaySectionProps) {
  const t = useTranslations('replay');
  const tc = useTranslations('chart');
  const kit = useChartKit();
  const narrow = useNarrow();
  const reduced = useReducedMotion();
  const status = useData((s) => s.status);
  const data = useData((s) => s.data);
  const prepared = useData((s) => s.prepared);
  const group = useGroup((s) => s.group);
  const tr = t as unknown as T;
  const f = kit.labels.fmt;

  // started when the tile comes within a screen of the viewport, once the published data are here
  const near = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = near.current;
    if (!el || seen) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin: '100% 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  const active = seen && status === 'ready';

  // leaving the page closes the worker (the frames received stay for a later visit)
  useEffect(() => () => stopReplay(), []);
  const frames = useReplay((s) => s.frames);
  const replayFailed = useReplay((s) => s.failed);
  const entry = frames[cutoff] ?? null;
  useEffect(() => {
    if (!active) return;
    replayDates(REPLAY_DATES);
    needFrame(cutoff);
  }, [active, cutoff]);
  const haveCurrent = entry !== null;
  useEffect(() => {
    if (active && haveCurrent) prefetch(fetchOrder(cutoff));
  }, [active, haveCurrent, cutoff]);
  const mod = useCode(code, active);
  const ready = mod.state === 'ready' ? mod.mod : null;

  const outside = useMemo(
    () => (prepared ? outsideFields(group, prepared.catalog) : []),
    [prepared, group],
  );
  const evaluated = useMemo(() => (prepared ? evaluate(prepared, group) : null), [prepared, group]);
  const groupEmpty = evaluated?.ok === true && evaluated.count === 0;
  const invalid = evaluated?.ok === false;
  const replayable = outside.length === 0 && !groupEmpty && !invalid;

  // every frame received, run once per group and endpoint (a new frame runs only itself)
  const groupKey = useMemo(() => JSON.stringify(group), [group]);
  const runs = useMemo(() => {
    const out: (Done | 'failed' | null)[] = REPLAY_DATES.map(() => null);
    if (!ready || !replayable) return out;
    REPLAY_DATES.forEach((d, i) => {
      const fr = frames[d]?.frame;
      if (!fr) return;
      let byKey = RUNS.get(fr);
      if (!byKey) RUNS.set(fr, (byKey = new Map()));
      const key = `${ep}|${groupKey}`;
      let r = byKey.get(key);
      if (!r) {
        try {
          r = ready.runFrame(fr, group as Group, ep);
        } catch {
          r = 'failed';
        }
        byKey.set(key, r);
      }
      out[i] = r;
    });
    return out;
  }, [ready, replayable, frames, ep, group, groupKey]);
  const points = useMemo(() => runs.map((r) => (r && r !== 'failed' ? r.point : null)), [runs]);

  const idx = Math.max(0, dateIndex(cutoff));
  const k = idx + 1;
  const of = REPLAY_DATES.length;
  const isLast = cutoff === REPLAY_LAST;
  const dateText = f.date(cutoff);
  const current = runs[idx] ?? null;
  const done = current && current !== 'failed' ? current : null;
  const ctx = useMemo<Ctx | null>(
    () =>
      kit.palette && kit.mode
        ? {
            palette: kit.palette,
            labels: kit.labels,
            mode: kit.mode,
            width: 0,
            labelWidth: 0,
            narrow,
          }
        : null,
    [kit, narrow],
  );
  const xMax = useMemo(() => {
    const d = data?.adam.datasets as Record<string, readonly Row[]> | undefined;
    return d ? lastTime(d['ADTTE'] ?? [], ep) : 0;
  }, [data, ep]);

  const title = t(`title.${ep}`);
  const km = useMemo(
    () => (ready && ctx && done ? ready.kmFrameBuild(done.km, ctx, xMax) : null),
    [ready, ctx, done, xMax],
  );
  const trend = useMemo(
    () => (ready && ctx ? ready.trendBuild(points, idx, ctx, tr) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tr follows `t`
    [ready, ctx, points, idx, t],
  );
  const table = useMemo(
    () => (ready && ctx ? ready.framesTable(points, ARMS, ctx, tr) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tr follows `t`
    [ready, ctx, points, t],
  );

  // a failure of the worker hides nothing already here: the frame shown stays, and a line under
  // the caption offers to try again
  const failed =
    status === 'error' ||
    mod.state === 'failed' ||
    current === 'failed' ||
    (replayFailed !== null && !done);
  const retry = () => {
    if (mod.state === 'failed') mod.retry();
    retryReplay();
    needFrame(cutoff);
    prefetch(fetchOrder(cutoff));
  };
  const view: DataTileState = failed
    ? { state: 'error' }
    : invalid
      ? { state: 'empty', text: t('invalid'), table: null }
      : outside.length > 0
        ? {
            state: 'empty',
            text: t('outside', {
              list: outside
                .map((id) => (id.includes('.') ? kit.labels.field(id, undefined, 'text') : id))
                .join(tc('listSep')),
            }),
            table: null,
          }
        : groupEmpty
          ? { state: 'empty', text: tc('empty.group'), table: null }
          : !done || !ctx || !km || !table || !ready
            ? { state: 'loading' }
            : done.point.n === 0
              ? { state: 'empty', text: t('noneYet', { date: dateText }), table }
              : {
                  state: 'ready',
                  table,
                  summary: ready.frameSummary(done.point, ctx, tr, { title, date: dateText, k }),
                  legend: km.legend,
                };

  // ---------- stepping and playing ----------
  const [playing, setPlaying] = useState(false);
  if (playing && reduced) setPlaying(false);
  /** A step by hand: it stops playing. A button's step is read out (the focus stays on the
   * button, so the slider's value is not); the slider's own value text says its step. */
  const step = (to: number, by: 'slider' | 'button') => {
    const i = Math.min(of - 1, Math.max(0, to));
    setPlaying(false);
    if (i === idx) return;
    const d = REPLAY_DATES[i]!;
    if (by === 'button') announce(t('valueText', { date: f.date(d), k: i + 1, of }));
    onCutoff(d);
  };
  const next = idx + 1 < of ? REPLAY_DATES[idx + 1]! : null;
  const nextReady = next !== null && next in frames;
  useEffect(() => {
    if (!playing || next === null) return;
    if (!nextReady) {
      needFrame(next);
      return;
    }
    const id = window.setTimeout(() => {
      onCutoff(next);
      if (next === REPLAY_LAST) {
        setPlaying(false);
        announce(t('playEnded'));
      }
    }, PLAY_MS);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onCutoff / announce / t are stable enough
  }, [playing, next, nextReady]);
  const togglePlay = () => {
    if (playing) {
      setPlaying(false);
      announce(t('paused'));
      return;
    }
    announce(t('playing'));
    // from the last cut-off, play from the first
    if (idx === of - 1) onCutoff(REPLAY_DATES[0]!);
    setPlaying(true);
  };

  const hr = done?.point.hr ?? null;
  const oneArm = !!done && done.point.arms.length < 2;
  const armName = (key: string) => kit.labels.value('ADSL.TRT01P', key);

  return (
    <>
      <div ref={near} aria-hidden="true" />
      <DataTile
        id="analysis-replay"
        howTo={howTo?.('replay')}
        title={title}
        caption={t('caption')}
        method={t('method')}
        fields={FIELDS}
        rows={done?.point.n ?? 0}
        // the group's size in the frame shown (the published data's until a frame is here)
        population={
          evaluated?.ok
            ? { pop: evaluated.population, n: done ? done.km.group.count : evaluated.count }
            : null
        }
        reserve={oneArm ? NO_RESERVE : REPLAY_RESERVE}
        view={view}
        under={
          <>
            <p className="cl-notice" data-testid="replay-notice">
              {t('notice')}
            </p>
            {replayFailed !== null || mod.state === 'failed' ? (
              <p className="cl-tile__note" role="alert" data-testid="replay-failed">
                {t(done ? 'failedSome' : 'failed')}{' '}
                <button
                  type="button"
                  className="cl-tbtn"
                  onClick={retry}
                  data-testid="replay-retry"
                >
                  {t('retry')}
                </button>
              </p>
            ) : null}
            <details className="cl-replay__more" data-testid="replay-differs">
              <summary>{t('differs.title')}</summary>
              <ol>
                {(['ae', 'lost', 'therapy', 'screening', 'checks'] as const).map((key) => (
                  <li key={key}>{t(`differs.${key}`)}</li>
                ))}
              </ol>
            </details>
          </>
        }
        controls={
          <>
            <div
              className="cl-seg"
              role="group"
              aria-label={tc('endpoint')}
              data-testid="replay-ep"
            >
              {(['PFS', 'OS'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={ep === p}
                  onClick={() => {
                    if (p !== ep) onEp(p);
                  }}
                >
                  {t(`ep.${p}`)}
                </button>
              ))}
            </div>
            <div className="cl-replay__step" data-testid="replay-step">
              <button
                type="button"
                className="cl-tbtn cl-replay__btn"
                aria-label={t('prev')}
                disabled={idx === 0}
                onClick={() => step(idx - 1, 'button')}
                data-testid="replay-prev"
              >
                <span aria-hidden="true">‹</span>
              </button>
              <input
                id="replay-range"
                type="range"
                min={0}
                max={of - 1}
                step={1}
                value={idx}
                aria-label={t('slider')}
                aria-valuetext={t('valueText', { date: dateText, k, of })}
                onChange={(e) => step(Number(e.target.value), 'slider')}
                data-testid="replay-slider"
              />
              <button
                type="button"
                className="cl-tbtn cl-replay__btn"
                aria-label={t('next')}
                disabled={idx === of - 1}
                onClick={() => step(idx + 1, 'button')}
                data-testid="replay-next"
              >
                <span aria-hidden="true">›</span>
              </button>
              {/* not an <output>: that is a live region, read out at every step of Play */}
              <span className="cl-replay__date" data-testid="replay-date">
                {t('value', { date: dateText, k, of })}
              </span>
              {reduced ? null : (
                <button
                  type="button"
                  className="cl-tbtn"
                  aria-pressed={playing}
                  onClick={togglePlay}
                  data-testid="replay-play"
                >
                  {t(playing ? 'pause' : 'play')}
                </button>
              )}
            </div>
          </>
        }
        body={
          km && trend && ctx && ready && done ? (
            <>
              <div className="cl-tile__plot" data-testid="replay-plot">
                <EChart
                  option={km.option}
                  mode={ctx.mode}
                  palette={ctx.palette}
                  height={ready.REPLAY_KM_HEIGHT}
                  label={view.state === 'ready' ? view.summary : title}
                />
              </div>
              <div
                className="cl-cif__readout cl-replay__readout"
                data-testid="replay-readout"
                data-cutoff={cutoff}
              >
                <p className="cl-replay__when" data-testid="replay-when">
                  {t(isLast ? 'when.published' : 'when.earlier', { date: dateText })}
                </p>
                <ul className="cl-cif__arms">
                  {done.point.arms.map((a) => (
                    <li
                      key={a.key}
                      data-testid="replay-arm"
                      data-arm={a.key}
                      data-n={a.n}
                      data-events={a.events}
                      data-median={a.median ?? undefined}
                    >
                      <ArmMarker style={ARM_STYLE[a.key]} />
                      {t('arm', {
                        arm: armName(a.key),
                        n: a.n,
                        events: a.events,
                        median:
                          a.median === null
                            ? tc('km.medianNotReached')
                            : tc('km.medianValue', { m: f.months(a.median) }),
                      })}
                    </li>
                  ))}
                </ul>
                <p
                  className="cl-cif__gray"
                  data-testid="replay-hr"
                  data-hr={hr?.estimate}
                  data-lower={hr?.lower}
                  data-upper={hr?.upper}
                  data-p={hr ? (done.point.p ?? undefined) : undefined}
                  data-status={hr ? 'ok' : (done.point.status ?? 'empty')}
                >
                  {hr
                    ? t('hr', {
                        hr: f.hr(hr.estimate),
                        ci: f.range(hr.lower, hr.upper, f.hr),
                        p: f.p(done.point.p),
                      })
                    : ready.statusText(done.point, tc as unknown as T)}
                </p>
              </div>
              <h4 className="cl-replay__sub">{t('trend.title')}</h4>
              {points.some((p) => p?.hr) ? (
                <div className="cl-tile__plot" data-testid="replay-trend">
                  <EChart
                    option={trend}
                    mode={ctx.mode}
                    palette={ctx.palette}
                    height={ready.TREND_HEIGHT}
                    label={t('trend.label', {
                      done: points.filter((p) => p !== null).length,
                      of,
                    })}
                  />
                </div>
              ) : (
                // no cut-off computed so far has a ratio (a group of one arm, too few events): an
                // empty chart would say nothing
                <p className="cl-tile__note" data-testid="replay-trend-none">
                  {t('trend.none')}
                </p>
              )}
            </>
          ) : null
        }
      />
    </>
  );
}
