'use client';

/**
 * The response section's three linked charts: the waterfall (best change of each patient), the
 * spider plot (each patient's changes over time) and the swimmer plot (each patient's course).
 * Drawn from the data in the browser (`responseRows.ts`, no engine request), for the current
 * group, BOR or CBOR as the section's switch.
 *
 * One patient can be selected (a click, a tap, or ← / → / Home / End on a focused chart; Esc
 * clears; the address keeps it as `subj`). The three charts show the same patient and the same
 * reading; a chart the patient is not in says so and why. The pointer only highlights, in its own
 * chart; a click selects (one behaviour for mouse and touch). Every reading is a line under its
 * chart, in the page's flow, at every width: nothing floats over a chart, so nothing covers the
 * mark it reads or leaves the screen. From the reading the patient's record opens on the data
 * page.
 */
import { useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { evaluate } from '../../engine/query/index.ts';
import type { Row } from '../../pipeline/adam/types.ts';
import { Link } from '../../i18n/navigation';
import {
  change,
  markOf,
  spiderBuild,
  waterfallBuild,
  type SpiderBy,
} from '../charts/build/waterfall';
import type { Ctx, TableModel } from '../charts/build/types';
import { cell } from '../charts/build/types';
import { EChart } from '../charts/EChart';
import type { ECharts } from '../charts/runtime';
import { ARM_STYLE, BOR_MARK } from '../charts/tokens';
import { useChartKit } from '../charts/useChartKit';
import { useNarrow } from '../charts/useNarrow';
import { useGroup } from '../data/group';
import { useData } from '../data/store';
import { Failed, Loading, loader, useCode } from '../timeline/load';
import { DAYS_PER_MONTH } from '../timeline/scale';
import type { Reserve } from '../views/ViewTile';
import { DataTile, type DataTileState } from '../views/DataTile';
import {
  absence,
  isResponder,
  responseRows,
  type Absence,
  type ResponseParam,
  type ResponseRows,
  type SubjectInfo,
} from './responseRows';

const timelineCode = loader(() => import('../timeline/TimelineView'));

/** Reserved heights (measured: the tallest drawn default view in the three languages at the
 * bounds of each width, BOR and CBOR). */
export const RESPONSE_RESERVE = {
  waterfall: { wide: 649, mid: 649, tablet: 698, narrow: 736 },
  spider: { wide: 441, mid: 441, tablet: 466, narrow: 525 },
  swimmer: { wide: 602, mid: 627, tablet: 677, narrow: 776 },
} satisfies Record<string, Reserve>;
/** The swimmer list's height (whole pixels). */
const SWIM_H = 440;
const WF_FIELDS = ['ADTR.PCHG', 'ADTR.DTYPE', 'ADRS.AVALC', 'ADSL.TRT01P'];
const SP_FIELDS = ['ADTR.PCHG', 'ADTR.ADT', 'ADTR.ANL01FL', 'ADSL.RANDDT', 'ADRS.AVALC'];
const SW_FIELDS = [
  'ADSL.RANDDT',
  'ADSL.TRTSDT',
  'ADSL.TRTEDT',
  'ADSL.EOTSTT',
  'ADSL.DTHDT',
  'ADSL.LSTALVDT',
  'ADSL.SUBL2C',
  'ADSL.SUBL2SDT',
  'ADSL.SUBL2EDT',
  'ADSL.SUBL3C',
  'ADSL.SUBL3SDT',
  'ADSL.SUBL3EDT',
  'ADRS.AVALC',
  'ADTTE.AVAL',
];

export interface ResponseChartsProps {
  param: ResponseParam;
  /** The selected patient as the address has it (may be outside the group: then none). */
  subj: string | null;
  /** Select (null: clear); `step`: a keyboard step (the address is replaced, not pushed). */
  onSelect: (usubjid: string | null, step: boolean) => void;
  announce: (text: string) => void;
  /** The "how to read" line of a tile (plain language), or undefined. */
  howTo?: (tile: string) => string | undefined;
}

type Chart = 'waterfall' | 'spider' | 'swimmer';

export function ResponseCharts({ param, subj, onSelect, announce, howTo }: ResponseChartsProps) {
  const t = useTranslations('analysis.resp');
  const kit = useChartKit();
  const narrow = useNarrow();
  const status = useData((s) => s.status);
  const data = useData((s) => s.data);
  const prepared = useData((s) => s.prepared);
  const group = useGroup((s) => s.group);
  const evaluated = useMemo(() => (prepared ? evaluate(prepared, group) : null), [prepared, group]);
  const sets = useMemo(() => {
    const d = data?.adam.datasets as Record<string, Row[]> | undefined;
    if (!d) return null;
    const adrsOf = new Map<string, Row[]>();
    for (const r of d['ADRS'] ?? []) {
      const u = String(r['USUBJID']);
      (adrsOf.get(u) ?? adrsOf.set(u, []).get(u)!).push(r);
    }
    return {
      adsl: d['ADSL'] ?? [],
      adrs: d['ADRS'] ?? [],
      adtr: d['ADTR'] ?? [],
      adtte: d['ADTTE'] ?? [],
      adrsOf: (u: string) => adrsOf.get(u) ?? [],
    };
  }, [data]);
  const rows = useMemo(
    () => (sets && evaluated?.ok ? responseRows(sets, evaluated.subjects, param) : null),
    [sets, evaluated, param],
  );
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

  // the selection: the address's patient when the group has them
  const selected = subj && rows?.info.has(subj) ? subj : null;
  const [hover, setHover] = useState<{ chart: Chart; usubjid: string } | null>(null);
  // a patient the group lost: cleared, and said once
  const was = useRef<string | null>(null);
  useEffect(() => {
    if (was.current && subj === was.current && !selected && rows) {
      announce(t('leftGroup', { id: was.current }));
      // and out of the address (replacing the entry): going back to the old group does not
      // select the patient again without a word
      onSelect(null, true);
    }
    was.current = selected;
  }, [selected, subj, rows, announce, t, onSelect]);

  const [swimAll, setSwimAll] = useState(false);
  const [wfChart, setWfChart] = useState<{ c: ECharts; gen: number } | null>(null);
  const [spChart, setSpChart] = useState<{ c: ECharts; gen: number } | null>(null);
  const wfGen = useRef(0);
  const spGen = useRef(0);
  const [spiderBy, setSpiderBy] = useState<SpiderBy>('bor');

  const describe = useCallback(
    (s: SubjectInfo) =>
      [
        s.usubjid,
        kit.labels.value('ADSL.TRT01P', s.arm),
        s.bor === null ? kit.labels.t('noResponse') : kit.labels.value('DERIVED.BOR', s.bor),
      ].join(', '),
    [kit],
  );
  const select = useCallback(
    (u: string | null, step: boolean) => {
      onSelect(u, step);
      if (u && rows?.info.get(u)) announce(t('selected', { what: describe(rows.info.get(u)!) }));
      else if (!u) announce(t('cleared'));
    },
    [onSelect, rows, announce, t, describe],
  );

  const population = evaluated?.ok ? { pop: evaluated.population, n: evaluated.count } : null;
  const loading = !rows || !ctx;
  const failed = status === 'error';
  const groupEmpty = !!rows && rows.info.size === 0;
  const tc = useTranslations('chart');

  // the patients without a bar, by reason: no measurement after the baseline scan, or only
  // measurements after progression or a new treatment (in the spider plot, not in the waterfall)
  const noBarWhy = useMemo(() => {
    if (!rows) return { none: 0, after: 0 };
    const inSpider = new Set(rows.spider.map((l) => l.subject.usubjid));
    const after = rows.noBar.filter((s) => inSpider.has(s.usubjid)).length;
    return { none: rows.noBar.length - after, after };
  }, [rows]);
  const noBarText = [
    noBarWhy.none > 0 ? t('waterfall.noBarNone', { n: noBarWhy.none }) : null,
    noBarWhy.after > 0 ? t('waterfall.noBarAfter', { n: noBarWhy.after }) : null,
  ]
    .filter(Boolean)
    .join(' ');

  // ---------- waterfall ----------
  const wf = useMemo(
    () => (rows && ctx ? waterfallBuild(rows.waterfall, rows.noBar.length, ctx) : null),
    [rows, ctx],
  );
  const wfView: DataTileState = failed
    ? { state: 'error' }
    : loading || !wf
      ? { state: 'loading' }
      : groupEmpty
        ? { state: 'empty', text: tc('empty.group'), table: null }
        : rows!.waterfall.length === 0
          ? {
              state: 'empty',
              text:
                noBarWhy.after > 0 ? `${t('waterfall.noneBar')} ${noBarText}` : t('waterfall.none'),
              table: null,
            }
          : { state: 'ready', table: wf.table, summary: wf.summary, legend: wf.legend };

  // ---------- spider ----------
  const sp = useMemo(
    () => (rows && ctx ? spiderBuild(rows.spider, spiderBy, ctx) : null),
    [rows, ctx, spiderBy],
  );
  const spView: DataTileState = failed
    ? { state: 'error' }
    : loading || !sp
      ? { state: 'loading' }
      : groupEmpty
        ? { state: 'empty', text: tc('empty.group'), table: null }
        : rows!.spider.length === 0
          ? { state: 'empty', text: t('spider.none'), table: null }
          : { state: 'ready', table: sp.table, summary: sp.summary, legend: sp.legend };

  // ---------- swimmer ----------
  const shownLanes = useMemo(
    () => (rows ? rows.lanes.filter((l) => swimAll || isResponder(l.subject)) : []),
    [rows, swimAll],
  );
  const swTable = useMemo<TableModel | null>(() => {
    if (!rows || !ctx) return null;
    const f = ctx.labels.fmt;
    return {
      columns: [
        { label: tc('response.patient'), numeric: false },
        { label: ctx.labels.field('ADSL.TRT01P'), numeric: false },
        { label: tc('response.bor'), numeric: false },
        { label: t('swimmer.colResponse'), numeric: true },
        { label: t('swimmer.colPd'), numeric: true },
        { label: t('swimmer.colEnd'), numeric: true },
      ],
      rows: shownLanes.map((l) => {
        const pd = l.lane.marks.find((m) => m.kind === 'pd');
        return {
          head: l.subject.usubjid,
          cells: [
            cell(ctx.labels.value('ADSL.TRT01P', l.subject.arm)),
            cell(
              l.subject.bor === null
                ? tc('noResponse')
                : ctx.labels.value('DERIVED.BOR', l.subject.bor),
            ),
            l.firstResponse ? cell(f.int(l.firstResponse.day), l.firstResponse.day) : cell('–'),
            pd ? cell(f.int(pd.day), pd.day) : cell('–'),
            cell(f.int(l.lane.endDay), l.lane.endDay),
          ],
        };
      }),
    };
  }, [rows, ctx, shownLanes, t, tc]);
  const swView: DataTileState = failed
    ? { state: 'error' }
    : loading || !swTable
      ? { state: 'loading' }
      : groupEmpty
        ? { state: 'empty', text: tc('empty.group'), table: null }
        : shownLanes.length === 0
          ? { state: 'empty', text: t('swimmer.none'), table: null }
          : {
              state: 'ready',
              table: swTable,
              summary: t('swimmer.summary', { n: shownLanes.length }),
              legend: [],
            };
  const code = useCode(timelineCode, !loading && !groupEmpty);
  const Timeline = code.state === 'ready' ? code.mod.default : null;

  const reading = (chart: Chart) => {
    if (!rows || !ctx) return null;
    const h = hover?.chart === chart ? hover.usubjid : null;
    const who = h ?? selected;
    const gone: Absence = who ? absence(rows, who, chart, swimAll) : null;
    return (
      <Reading
        chart={chart}
        subject={who ? (rows.info.get(who) ?? null) : null}
        hovered={!!h}
        absent={gone}
        ctx={ctx}
      />
    );
  };

  const order = (chart: Chart): string[] =>
    !rows
      ? []
      : chart === 'waterfall'
        ? rows.waterfall.map((s) => s.usubjid)
        : chart === 'spider'
          ? rows.spider.map((l) => l.subject.usubjid)
          : shownLanes.map((l) => l.subject.usubjid);
  const keyStep = (chart: Chart) => (e: KeyboardEvent<HTMLElement>) => {
    const list = order(chart);
    if (e.key === 'Escape') {
      if (selected) {
        e.preventDefault();
        select(null, false);
      }
      return;
    }
    if (!list.length) return;
    const at = selected ? list.indexOf(selected) : -1;
    const to: Record<string, number> = {
      ArrowRight: at < 0 ? 0 : Math.min(list.length - 1, at + 1),
      ArrowLeft: at < 0 ? 0 : Math.max(0, at - 1),
      Home: 0,
      End: list.length - 1,
    };
    if (e.key in to) {
      e.preventDefault();
      select(list[to[e.key]!]!, true);
    }
  };

  return (
    <>
      <span id="resp-keys" className="cl-sr-only">
        {t('keys')}
      </span>
      <DataTile
        id="analysis-waterfall"
        howTo={howTo?.('waterfall')}
        title={t(`waterfall.title.${param === 'CBOR' ? 'cbor' : 'bor'}`)}
        caption={t('waterfall.caption')}
        method={t('waterfall.method')}
        fields={WF_FIELDS}
        rows={rows?.waterfall.length ?? 0}
        population={population}
        reserve={RESPONSE_RESERVE.waterfall}
        view={wfView}
        body={
          wf && ctx ? (
            <div className="cl-tile__plot" data-testid="waterfall-plot">
              <EChart
                option={wf.option}
                mode={ctx.mode}
                palette={ctx.palette}
                height={wf.height}
                label={wf.summary}
                onDrawn={(c) => setWfChart({ c, gen: ++wfGen.current })}
              />
              <WaterfallLayer
                chart={wfChart?.c ?? null}
                gen={wfChart?.gen ?? 0}
                panels={wf.panels.map((p) => p.bars)}
                selected={selected}
                hover={hover?.chart === 'waterfall' ? hover.usubjid : null}
                label={t('waterfall.layer')}
                onHover={(u) => setHover(u ? { chart: 'waterfall', usubjid: u } : null)}
                onSelect={(u) => select(u, false)}
                onKeyDown={keyStep('waterfall')}
              />
            </div>
          ) : null
        }
        after={
          <>
            {rows ? (
              <p
                className="cl-tile__note"
                data-testid="waterfall-nobar"
                data-n={rows.noBar.length}
                data-none={noBarWhy.none}
                data-after={noBarWhy.after}
              >
                {rows.noBar.length > 0
                  ? `${noBarText} ${t('waterfall.notInChart')}`
                  : t('waterfall.allMeasured')}
              </p>
            ) : null}
            {reading('waterfall')}
          </>
        }
      />
      <DataTile
        id="analysis-spider"
        howTo={howTo?.('spider')}
        title={t(`spider.title.${param === 'CBOR' ? 'cbor' : 'bor'}`)}
        caption={t('spider.caption')}
        method={t('spider.method')}
        fields={SP_FIELDS}
        rows={rows?.spider.length ?? 0}
        population={population}
        reserve={RESPONSE_RESERVE.spider}
        view={spView}
        controls={
          <div className="cl-seg" role="group" aria-label={t('spider.colourBy')}>
            {(['bor', 'arm'] as const).map((b) => (
              <button
                key={b}
                type="button"
                aria-pressed={spiderBy === b}
                onClick={() => setSpiderBy(b)}
                data-testid={`spider-by-${b}`}
              >
                {t(`spider.by.${b}`)}
              </button>
            ))}
          </div>
        }
        body={
          sp && ctx && rows ? (
            <div className="cl-tile__plot" data-testid="spider-plot">
              <EChart
                option={sp.option}
                mode={ctx.mode}
                palette={ctx.palette}
                height={sp.height}
                label={sp.summary}
                onDrawn={(c) => setSpChart({ c, gen: ++spGen.current })}
              />
              <SpiderLayer
                chart={spChart?.c ?? null}
                gen={spChart?.gen ?? 0}
                lines={rows.spider}
                by={spiderBy}
                selected={selected}
                hover={hover?.chart === 'spider' ? hover.usubjid : null}
                label={t('spider.layer')}
                onHover={(u) => setHover(u ? { chart: 'spider', usubjid: u } : null)}
                onSelect={(u) => select(u, false)}
                onKeyDown={keyStep('spider')}
              />
            </div>
          ) : null
        }
        after={reading('spider')}
      />
      <DataTile
        id="analysis-swimmer"
        howTo={howTo?.('swimmer')}
        title={t(
          `swimmer.title.${swimAll ? 'all' : param === 'CBOR' ? 'respondersCbor' : 'responders'}`,
        )}
        caption={t('swimmer.caption')}
        method={t('swimmer.method')}
        fields={SW_FIELDS}
        rows={shownLanes.length}
        population={population}
        reserve={RESPONSE_RESERVE.swimmer}
        view={swView}
        controls={
          <label className="cl-check">
            <input
              type="checkbox"
              checked={swimAll}
              onChange={(e) => setSwimAll(e.target.checked)}
              data-testid="swimmer-all"
            />
            {t('swimmer.all')}
          </label>
        }
        body={
          sets && rows ? (
            code.state === 'failed' ? (
              <Failed onRetry={code.retry} timedOut={code.timedOut} testId="swimmer-failed" />
            ) : Timeline ? (
              <div className="cl-swim" data-testid="swimmer">
                <Timeline
                  adsl={sets.adsl}
                  adrsOf={sets.adrsOf}
                  scope={{
                    all: false,
                    subjects: new Set(shownLanes.map((l) => l.subject.usubjid)),
                  }}
                  sort="id"
                  order={rows.order}
                  selected={selected}
                  armStyle={ARM_STYLE}
                  onSubject={(u) => select(u, false)}
                  onEscape={() => {
                    if (!selected) return false;
                    select(null, false);
                    return true;
                  }}
                  extra={(u) => {
                    const l = rows.lanes.find((x) => x.subject.usubjid === u);
                    return l?.firstResponse
                      ? {
                          day: l.firstResponse.day,
                          value: l.firstResponse.value,
                          // the colour of the first response itself (CR or PR), as the legend
                          token: BOR_MARK[l.firstResponse.value] ?? 'bor-pr-mark',
                        }
                      : null;
                  }}
                  extraLegend={(['CR', 'PR'] as const).map((c) => ({
                    token: BOR_MARK[c]!,
                    label: t('swimmer.firstResponse', {
                      bor: kit.labels.t('withCode', {
                        label: kit.labels.value('DERIVED.BOR', c),
                        code: c,
                      }),
                    }),
                  }))}
                  selectOnMove
                  armLabel={(a) => kit.labels.value('ADSL.TRT01P', a)}
                  noTip
                  keysText={t('swimmer.keys')}
                  subjectLabel={(u) => t('swimmer.selectLane', { id: u })}
                  height={SWIM_H}
                  countText={t(swimAll ? 'swimmer.countAll' : 'swimmer.countResponders', {
                    n: shownLanes.length,
                  })}
                />
              </div>
            ) : (
              <Loading className="cl-tl cl-tl--loading" testId="swimmer-loading" height={SWIM_H} />
            )
          ) : null
        }
        after={reading('swimmer')}
      />
    </>
  );
}

/** Where the reading's "open the record" link goes: the data page, ADSL, the patient. */
const recordHref = (u: string) =>
  `/data/?${new URLSearchParams({ layer: 'adam', table: 'ADSL', scope: 'group', subject: u })}`;

/** The reading of a chart: the selected (or pointed) patient, or why they are not in this chart,
 * or how to choose one. A line in the page's flow under the chart. */
function Reading({
  chart,
  subject,
  hovered,
  absent,
  ctx,
}: {
  chart: Chart;
  subject: SubjectInfo | null;
  hovered: boolean;
  absent: Absence;
  ctx: Ctx;
}) {
  const t = useTranslations('analysis.resp');
  const L = ctx.labels;
  const f = L.fmt;
  if (!subject)
    return (
      <p className="cl-resp__reading" data-testid={`reading-${chart}`} data-state="prompt">
        {t('prompt')}
      </p>
    );
  const bor = subject.bor === null ? L.t('noResponse') : L.value('DERIVED.BOR', subject.bor);
  // a duration of response only for a responder of the parameter shown (ADTTE DOR is derived from
  // the unconfirmed responses: under CBOR a patient may have one and no confirmed response)
  const dorShown = !!subject.dor && isResponder(subject);
  return (
    <div
      className="cl-resp__reading"
      data-testid={`reading-${chart}`}
      data-state={absent ? 'absent' : hovered ? 'hover' : 'selected'}
      data-subject={subject.usubjid}
      data-absent={absent ?? undefined}
    >
      <p className="cl-resp__line">
        <span className="cl-resp__id">
          {hovered ? t('pointing') : null}
          <code>{subject.usubjid}</code>
        </span>
        <span>{L.value('ADSL.TRT01P', subject.arm)}</span>
        <span data-testid="reading-bor">
          {t('bor')} {bor}
        </span>
        <span data-testid="reading-best" data-value={subject.best ?? undefined}>
          {t('best')} {change(subject.best, ctx)}
        </span>
        <span
          data-testid="reading-dor"
          data-value={dorShown ? subject.dor!.days : undefined}
          data-censored={dorShown ? String(subject.dor!.censored) : undefined}
        >
          {t('dor')}{' '}
          {dorShown
            ? t(subject.dor!.censored ? 'dorCensored' : 'dorEvent', {
                // under a month in days, from a month in months
                x:
                  subject.dor!.days < DAYS_PER_MONTH
                    ? t('days', { n: subject.dor!.days })
                    : t('months', { months: f.months(subject.dor!.days) }),
              })
            : subject.dor
              ? t('notConfirmed')
              : '–'}
        </span>
        {!hovered ? (
          <Link
            className="cl-linkbtn"
            href={recordHref(subject.usubjid)}
            data-testid="reading-record"
          >
            {t('record')}
          </Link>
        ) : null}
      </p>
      {absent ? (
        <p className="cl-resp__absent" data-testid="reading-absent">
          {t(`absent.${absent}`)}
        </p>
      ) : null}
    </div>
  );
}

/** The geometry of a drawn chart, read after each render. */
/** A counter that moves when the element changes size (after the chart has resized itself). */
function useResized(ref: React.RefObject<HTMLElement | null>): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setN((x) => x + 1));
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [ref]);
  return n;
}

/** The geometry of a drawn chart, read after each render and each change of size. */
function useDrawn<T>(
  chart: ECharts | null,
  gen: number,
  size: number,
  read: (c: ECharts) => T,
): T | null {
  return useMemo(
    () => (chart && !chart.isDisposed?.() ? read(chart) : null),
    // a new render, a new chart or a new size
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chart, gen, size],
  );
}

interface Box {
  u: string;
  x: number;
  w: number;
  top: number;
  bottom: number;
  panel: { left: number; right: number; top: number; bottom: number };
}

/** The waterfall's layer: the pointer's bar (an outline), the selection (a ring and a caret),
 * keyboard focus. Positions from the chart (convertToPixel); bars at least 4 px wide to hit. */
function WaterfallLayer({
  chart,
  gen,
  panels,
  selected,
  hover,
  label,
  onHover,
  onSelect,
  onKeyDown,
}: {
  chart: ECharts | null;
  gen: number;
  panels: SubjectInfo[][];
  selected: string | null;
  hover: string | null;
  label: string;
  onHover: (u: string | null) => void;
  onSelect: (u: string) => void;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const size = useResized(box);
  const boxes = useDrawn(chart, gen, size, (c) => {
    const out: Box[] = [];
    panels.forEach((bars, g) => {
      if (!bars.length) return;
      const zero = c.convertToPixel({ yAxisIndex: g }, 0) as number;
      const x0 = c.convertToPixel({ xAxisIndex: g }, 0) as number;
      const x1 = bars.length > 1 ? (c.convertToPixel({ xAxisIndex: g }, 1) as number) : x0 + 8;
      const w = Math.abs(x1 - x0);
      const top = c.convertToPixel(
        { yAxisIndex: g },
        (c.getOption() as { yAxis: { max: number }[] }).yAxis[g]!.max,
      ) as number;
      const bottom = c.convertToPixel(
        { yAxisIndex: g },
        (c.getOption() as { yAxis: { min: number }[] }).yAxis[g]!.min,
      ) as number;
      const panel = { left: x0 - w * 0.5, right: x0 + w * (bars.length - 0.5), top, bottom };
      bars.forEach((b, i) => {
        const x = x0 + i * (x1 - x0);
        const y = c.convertToPixel({ yAxisIndex: g }, b.best!) as number;
        out.push({ u: b.usubjid, x, w, top: Math.min(y, zero), bottom: Math.max(y, zero), panel });
      });
    });
    return out;
  });
  const at = (e: PointerEvent<HTMLDivElement>): string | null => {
    if (!boxes?.length) return null;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    let best: Box | null = null;
    for (const b of boxes) {
      if (y < b.panel.top || y > b.panel.bottom || x < b.panel.left || x > b.panel.right) continue;
      if (!best || Math.abs(b.x - x) < Math.abs(best.x - x)) best = b;
    }
    return best?.u ?? null;
  };
  const ring = (u: string | null, kind: 'hover' | 'selected') => {
    const b = u ? boxes?.find((x) => x.u === u) : null;
    if (!b) return null;
    const w = Math.max(4, b.w);
    return (
      <div
        className={`cl-resp__bar cl-resp__bar--${kind}`}
        data-testid={`waterfall-${kind}`}
        data-subject={b.u}
        style={{
          left: b.x - w * 0.5 - 2,
          width: w + 4,
          top: b.top - 2,
          height: Math.max(4, b.bottom - b.top) + 4,
        }}
      />
    );
  };
  return (
    <div
      ref={box}
      className="cl-resp__layer"
      role="group"
      tabIndex={0}
      aria-label={label}
      aria-describedby="resp-keys"
      data-testid="waterfall-layer"
      data-bars={boxes?.length ?? 0}
      onPointerMove={(e) => onHover(at(e))}
      onPointerLeave={() => onHover(null)}
      onClick={(e) => {
        const u = at(e as unknown as PointerEvent<HTMLDivElement>);
        if (u) onSelect(u);
      }}
      onKeyDown={onKeyDown}
    >
      {hover !== selected ? ring(hover, 'hover') : null}
      {ring(selected, 'selected')}
    </div>
  );
}

/** The spider plot's layer: the pointer's line and the selected line drawn over the others,
 * the nearest point to the pointer (within 16 px) choosing the patient. */
function SpiderLayer({
  chart,
  gen,
  lines,
  by,
  selected,
  hover,
  label,
  onHover,
  onSelect,
  onKeyDown,
}: {
  chart: ECharts | null;
  gen: number;
  lines: ResponseRows['spider'];
  by: SpiderBy;
  selected: string | null;
  hover: string | null;
  label: string;
  onHover: (u: string | null) => void;
  onSelect: (u: string) => void;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const size = useResized(box);
  const geo = useDrawn(chart, gen, size, (c) => {
    const w = c.getWidth();
    const h = c.getHeight();
    const pts = new Map<string, [number, number][]>();
    for (const l of lines)
      pts.set(
        l.subject.usubjid,
        l.points.map(
          (p) =>
            c.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, [p.month, p.pchg]) as [
              number,
              number,
            ],
        ),
      );
    return { w, h, pts };
  });
  const at = (e: PointerEvent<HTMLDivElement>): string | null => {
    if (!geo) return null;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    let best: [string, number] | null = null;
    for (const [u, ps] of geo.pts)
      for (const [px, py] of ps) {
        const d = Math.hypot(px - x, py - y);
        if (d <= 16 && (!best || d < best[1])) best = [u, d];
      }
    return best?.[0] ?? null;
  };
  const line = (u: string | null, kind: 'hover' | 'selected') => {
    const ps = u ? geo?.pts.get(u) : null;
    const s = u ? lines.find((l) => l.subject.usubjid === u)?.subject : null;
    if (!ps || !s) return null;
    const colour =
      by === 'bor'
        ? `var(--cl-${markOf(s.bor)})`
        : `var(--cl-${(s.arm && ARM_STYLE[s.arm]?.token) || 'data-na'})`;
    const pts = ps.map(([x, y]) => `${x},${y}`).join(' ');
    return (
      <>
        {kind === 'selected' ? <polyline points={pts} className="cl-resp__line--halo" /> : null}
        <polyline
          points={pts}
          className={`cl-resp__line--${kind}`}
          style={{ stroke: kind === 'selected' ? colour : undefined }}
          data-testid={`spider-${kind}`}
          data-subject={u}
        />
      </>
    );
  };
  return (
    <div
      ref={box}
      className="cl-resp__layer"
      role="group"
      tabIndex={0}
      aria-label={label}
      aria-describedby="resp-keys"
      data-testid="spider-layer"
      data-lines={geo?.pts.size ?? 0}
      onPointerMove={(e) => onHover(at(e))}
      onPointerLeave={() => onHover(null)}
      onClick={(e) => {
        const u = at(e as unknown as PointerEvent<HTMLDivElement>);
        if (u) onSelect(u);
      }}
      onKeyDown={onKeyDown}
    >
      {geo ? (
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${geo.w} ${geo.h}`}
          aria-hidden="true"
          className="cl-resp__svg"
        >
          {hover !== selected ? line(hover, 'hover') : null}
          {line(selected, 'selected')}
        </svg>
      ) : null}
    </div>
  );
}
