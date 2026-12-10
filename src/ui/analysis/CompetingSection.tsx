'use client';

/**
 * The analysis page's further analyses (exploratory), two tiles drawn from the data in the
 * browser as the waterfall is (no engine request, `views/DataTile.tsx`):
 *
 * - **Competing risks**: the cumulative incidence of progression (CIF-A: death without documented
 *   progression competing) or of death from one cause (CIF-B), per planned arm with its 95%
 *   band, Gray's test stratified as the comparison of the arms, and the table view of every
 *   3 months with the patients at risk.
 * - **ORV-BM1 cut-point**: a slider over the percentiles 20 … 80 (steps of 5); for the cut, the
 *   hazard ratio of KVR-3318 against control at or above it and below it, beside every patient
 *   with a value, with the patients, events, log-rank p and the (exploratory) difference between
 *   the sides; the table view lists all 13 cuts.
 *
 * Both count the current group. The statistics and the builders are loaded on demand
 * (`competingBuild.ts`), the first time the section is shown; the 13 cuts are computed once per
 * group, so moving the slider only picks a row. The choices are in the address (`cif`, `cut`);
 * a step of the slider replaces the address entry (Back leaves the page's views, not each step).
 */
import { useTranslations } from 'next-intl';
import { useMemo, useState, type ReactNode } from 'react';
import { evaluate } from '../../engine/query/index.ts';
import type { Row } from '../../pipeline/adam/types.ts';
import type { Ctx } from '../charts/build/types';
import { EChart } from '../charts/EChart';
import type { T } from '../charts/labels';
import type { Format } from '../charts/format';
import { ARM_CTL, ARM_EXP, ARM_STYLE } from '../charts/tokens';
import { useChartKit } from '../charts/useChartKit';
import { useNarrow } from '../charts/useNarrow';
import { ArmMarker } from '../components/ArmMarker';
import { useGroup } from '../data/group';
import { useData } from '../data/store';
import { loader, useCode } from '../timeline/load';
import { DataTile, type DataTileState } from '../views/DataTile';
import type { Reserve } from '../views/ViewTile';
import { CIF_CAUSE, CUT_MAX, CUT_MIN, CUT_STEP, type CifChoice } from './address';
import type { CutRow, CutSide } from '../../engine/analysis/competing.ts';
import type { CifRun, CutRun } from './competing';

const code = loader(() => import('./competingBuild'));

/** Reserved heights (measured: the tallest drawn default view in the three languages at the
 * bounds of each width). */
export const COMPETING_RESERVE = {
  cif: { wide: 492, mid: 492, tablet: 534, narrow: 576 },
  cutpoint: { wide: 452, mid: 452, tablet: 536, narrow: 557 },
} satisfies Record<string, Reserve>;

const NO_RESERVE: Reserve = { wide: 0, mid: 0, tablet: 0, narrow: 0 };

/** Fewer events of the cause of interest than this in the group: Gray's χ² is said to be
 * unreliable (the published data have 7 deaths from an adverse event). */
export const FEW_EVENTS = 10;
/** A side of the cut with fewer patients than this is shown with a warning (not disabled). */
export const SMALL_SIDE = 100;

/** What the engine reads (`engine/analysis/competing.ts`): the arm of CIF-A and CIF-B is ADTTE's
 * TRTP, Gray's strata the three randomization factors; DTHCAUS for CIF-B only. */
const CIF_FIELDS = [
  'ADTTE.PARAMCD',
  'ADTTE.AVAL',
  'ADTTE.CNSR',
  'ADTTE.EVNTDESC',
  'ADTTE.TRTP',
  'ADSL.DTHCAUS',
  'ADSL.STRAT1R',
  'ADSL.STRAT2R',
  'ADSL.STRAT3R',
];
const CUT_FIELDS = [
  'ADSL.ORVBM1BL',
  'ADSL.ITTFL',
  'ADSL.TRT01P',
  'ADTTE.PARAMCD',
  'ADTTE.AVAL',
  'ADTTE.CNSR',
];

export interface CompetingSectionProps {
  cif: CifChoice;
  cut: number;
  /** The choice of event (none: the switches are left out, as on the dashboard). */
  onCif?: (c: CifChoice) => void;
  /** A step of the slider (the address entry is replaced; none: no slider). */
  onCut?: (percent: number) => void;
  /** The "how to read" line of a tile (plain language), or undefined. */
  howTo?: (tile: string) => string | undefined;
  /** One of the two tiles only (a dashboard tile): the other is neither computed nor drawn. */
  only?: 'cif' | 'cutpoint';
  /** The tiles' actions in their title bars ("Add to dashboard", the dashboard's own). */
  actions?: { cif?: ReactNode; cutpoint?: ReactNode };
  /** A dashboard tile: its id, and its reserved height (none in a grid cell, where the tile
   * takes its cell). */
  board?: { id: string; reserve?: Reserve };
}

export function CompetingSection({
  cif,
  cut,
  onCif,
  onCut,
  howTo,
  only,
  actions,
  board,
}: CompetingSectionProps) {
  const t = useTranslations('competing');
  const tc = useTranslations('chart');
  const kit = useChartKit();
  const narrow = useNarrow();
  const status = useData((s) => s.status);
  const data = useData((s) => s.data);
  const prepared = useData((s) => s.prepared);
  const group = useGroup((s) => s.group);
  const [band, setBand] = useState(true);
  const evaluated = useMemo(() => (prepared ? evaluate(prepared, group) : null), [prepared, group]);
  const subjects = useMemo(() => (evaluated?.ok ? new Set(evaluated.subjects) : null), [evaluated]);
  const sets = useMemo(() => {
    const d = data?.adam.datasets as Record<string, Row[]> | undefined;
    return d ? { adsl: d['ADSL'] ?? [], adtte: d['ADTTE'] ?? [] } : null;
  }, [data]);
  const mod = useCode(code, !!sets);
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
  const tCif: T = (k, v) => (t as unknown as T)(`cif.${k}`, v);
  const tCut: T = (k, v) => (t as unknown as T)(`cut.${k}`, v);

  const ready = mod.state === 'ready' ? mod.mod : null;
  // computed once per group and choice; a failure of the statistics is a failed tile, not a page
  const cifR = useMemo((): CifRun | 'failed' | null => {
    if (!ready || !sets || !subjects || only === 'cutpoint') return null;
    try {
      return ready.cifRun(sets, subjects, cif);
    } catch {
      return 'failed';
    }
  }, [ready, sets, subjects, cif, only]);
  const cutR = useMemo((): CutRun | 'none' | 'failed' | null => {
    if (!ready || !sets || !subjects || only === 'cif') return null;
    try {
      return ready.cutRun(sets, subjects) ?? 'none';
    } catch {
      return 'failed';
    }
  }, [ready, sets, subjects, only]);

  const population = evaluated?.ok ? { pop: evaluated.population, n: evaluated.count } : null;
  const failed = status === 'error' || mod.state === 'failed';
  const groupEmpty = evaluated?.ok === true && evaluated.count === 0;
  const f = kit.labels.fmt;
  const armName = (key: string) => kit.labels.value('ADSL.TRT01P', key);

  // ---------- competing risks ----------
  const cifTitle = t(`cif.title.${cif}`);
  const cifBuilt = useMemo(
    () =>
      ready && ctx && cifR && cifR !== 'failed' && cifR.n > 0
        ? ready.cifBuild(cifR, ctx, tCif, { band, title: cifTitle })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tCif follows `t`
    [ready, ctx, cifR, band, cifTitle, t],
  );
  const cifView: DataTileState =
    failed || cifR === 'failed'
      ? { state: 'error' }
      : !cifR || !ctx || !evaluated
        ? { state: 'loading' }
        : groupEmpty
          ? { state: 'empty', text: tc('empty.group'), table: null }
          : cifR.n === 0 || !cifBuilt
            ? { state: 'empty', text: tCif('noRecords'), table: null }
            : {
                state: 'ready',
                table: cifBuilt.table,
                summary: cifBuilt.summary,
                legend: cifBuilt.legend,
              };
  const cifRun = cifR && cifR !== 'failed' ? cifR : null;
  const gray = cifRun?.gray ?? null;
  const grayText =
    gray === null
      ? null
      : gray.status === 'ok'
        ? tCif('gray', { stat: f.num(gray.statistic!, 2), df: gray.df, p: f.p(gray.p) })
        : tCif(`grayStatus.${gray.status}`);
  // no event at all: Gray's status already says there is nothing to compare
  const few = !!cifRun && cifRun.events > 0 && cifRun.events < FEW_EVENTS;

  // ---------- cut-point ----------
  const cutRun = cutR && cutR !== 'none' && cutR !== 'failed' ? cutR : null;
  const cutBuilt = useMemo(
    () => (ready && ctx && cutRun ? ready.cutBuild(cutRun, cut, ctx, tCut) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tCut follows `t`
    [ready, ctx, cutRun, cut, t],
  );
  const cutView: DataTileState =
    failed || cutR === 'failed'
      ? { state: 'error' }
      : !cutR || !ctx || !evaluated
        ? { state: 'loading' }
        : groupEmpty
          ? { state: 'empty', text: tc('empty.group'), table: null }
          : cutR === 'none' || !cutBuilt
            ? { state: 'empty', text: tCut('noValue'), table: null }
            : { state: 'ready', table: cutBuilt.table, summary: cutBuilt.summary, legend: [] };
  const row = cutBuilt?.row ?? null;
  const cutText = row ? f.num(row.cut, 1) : '–';

  const tile = (name: 'cif' | 'cutpoint') =>
    board
      ? {
          id: board.id,
          page: 'dashboard' as const,
          level: 2 as const,
          actions: actions?.[name],
          switchInHead: false,
        }
      : { id: `analysis-${name}`, actions: actions?.[name] };
  return (
    <>
      {only === 'cutpoint' ? null : (
        <DataTile
          {...tile('cif')}
          howTo={howTo?.('cif')}
          title={cifTitle}
          caption={t(cif === 'pfs' ? 'cif.caption.pfs' : 'cif.caption.death')}
          method={t(cif === 'pfs' ? 'cif.method.pfs' : 'cif.method.death')}
          fields={CIF_FIELDS}
          rows={cifRun?.n ?? 0}
          population={population}
          // the reserve is measured on both arms' curves and readout lines: a group of one arm draws
          // at its own height (no reserved empty space under one curve)
          reserve={
            board
              ? board.reserve
              : cifRun && cifRun.arms.some((a) => a.cif.n === 0)
                ? NO_RESERVE
                : COMPETING_RESERVE.cif
          }
          view={cifView}
          under={
            <p className="cl-tile__note" data-testid="cif-vskm">
              {tCif('versusKm')}
            </p>
          }
          controls={
            onCif ? (
              <>
                <div
                  className="cl-seg"
                  role="group"
                  aria-label={tCif('kind')}
                  data-testid="cif-kind"
                >
                  {(['pfs', 'death'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={k === 'pfs' ? cif === 'pfs' : cif !== 'pfs'}
                      onClick={() => {
                        if (k === 'pfs' && cif !== 'pfs') onCif('pfs');
                        else if (k === 'death' && cif === 'pfs') onCif('pd');
                      }}
                    >
                      {tCif(`kinds.${k}`)}
                    </button>
                  ))}
                </div>
                {cif !== 'pfs' ? (
                  <div
                    className="cl-seg"
                    role="group"
                    aria-label={tCif('cause')}
                    data-testid="cif-cause"
                  >
                    {(['pd', 'ae', 'other'] as const).map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={cif === c}
                        onClick={() => {
                          if (c !== cif) onCif(c);
                        }}
                      >
                        {kit.labels.value('ADSL.DTHCAUS', CIF_CAUSE[c])}
                      </button>
                    ))}
                  </div>
                ) : null}
                <label className="cl-check">
                  <input
                    type="checkbox"
                    checked={band}
                    onChange={(e) => setBand(e.target.checked)}
                    data-testid="cif-band"
                  />
                  {tc('km.band')}
                </label>
              </>
            ) : undefined
          }
          body={
            cifBuilt && ctx ? (
              <div className="cl-tile__plot" data-testid="cif-plot">
                <EChart
                  option={cifBuilt.option}
                  mode={ctx.mode}
                  palette={ctx.palette}
                  height={ready!.CIF_HEIGHT}
                  label={cifBuilt.summary}
                />
              </div>
            ) : null
          }
          after={
            cifRun ? (
              <div className="cl-cif__readout" data-testid="cif-readout">
                <ul className="cl-cif__arms">
                  {cifRun.arms
                    .filter((a) => a.cif.n > 0)
                    .map((a) => (
                      <li
                        key={a.key}
                        data-testid="cif-arm"
                        data-arm={a.key}
                        data-n={a.cif.n}
                        data-events={a.cif.events}
                        data-competing={a.cif.competing}
                      >
                        <ArmMarker style={ARM_STYLE[a.key]} />
                        {tCif('arm', {
                          arm: armName(a.key),
                          n: a.cif.n,
                          events: a.cif.events,
                          competing: a.cif.competing,
                          censored: f.int(a.cif.n - a.cif.events - a.cif.competing),
                        })}
                      </li>
                    ))}
                </ul>
                {grayText !== null ? (
                  <p
                    className="cl-cif__gray"
                    data-testid="cif-gray"
                    data-status={gray!.status}
                    data-statistic={gray!.status === 'ok' ? gray!.statistic! : undefined}
                    data-p={gray!.status === 'ok' ? gray!.p! : undefined}
                    data-strata={gray!.strata}
                  >
                    {grayText}
                  </p>
                ) : null}
                {few ? (
                  <p className="cl-notice" data-testid="cif-few">
                    {tCif('fewEvents', { n: cifRun.events })}
                  </p>
                ) : null}
                {cif === 'other' ? <p className="cl-tile__note">{tCif('otherNote')}</p> : null}
              </div>
            ) : null
          }
        />
      )}
      {only === 'cif' ? null : (
        <DataTile
          {...tile('cutpoint')}
          howTo={howTo?.('cutpoint')}
          title={tCut('title')}
          caption={tCut('caption')}
          method={tCut('method')}
          fields={CUT_FIELDS}
          rows={cutRun?.n ?? 0}
          population={population}
          reserve={board ? board.reserve : COMPETING_RESERVE.cutpoint}
          view={cutView}
          under={
            <>
              <p className="cl-notice" data-testid="cut-exploratory">
                {tCut('exploratory')}
              </p>
              <p className="cl-tile__note">{tCut('planted')}</p>
              {onCut ? null : (
                // the dashboard has no slider: the cut it shows, as the slider's value says it
                <p className="cl-cut__value" data-testid="cut-value">
                  {tCut('value', { p: cut, cut: cutText })}
                </p>
              )}
            </>
          }
          controls={
            onCut ? (
              <div className="cl-cut__slider">
                <label htmlFor="cut-range" className="cl-cut__label">
                  {tCut('slider')}
                </label>
                <input
                  id="cut-range"
                  type="range"
                  min={CUT_MIN}
                  max={CUT_MAX}
                  step={CUT_STEP}
                  value={cut}
                  disabled={!cutRun}
                  aria-valuetext={tCut('valueText', { p: cut, cut: cutText })}
                  onChange={(e) => onCut(Number(e.target.value))}
                  data-testid="cut-slider"
                />
                <output htmlFor="cut-range" className="cl-cut__value" data-testid="cut-value">
                  {tCut('value', { p: cut, cut: cutText })}
                </output>
              </div>
            ) : undefined
          }
          body={
            cutBuilt && ctx ? (
              <div className="cl-tile__plot" data-testid="cut-plot">
                <EChart
                  option={cutBuilt.option}
                  mode={ctx.mode}
                  palette={ctx.palette}
                  height={cutBuilt.height}
                  label={cutBuilt.summary}
                />
                <p className="cl-cut__foot">
                  <span>
                    <span aria-hidden="true">← </span>
                    {tc('forest.favours', { arm: armName(ARM_EXP) })}
                  </span>
                  <span>
                    {tc('forest.favours', { arm: armName(ARM_CTL) })}
                    <span aria-hidden="true"> →</span>
                  </span>
                </p>
              </div>
            ) : null
          }
          after={
            cutRun && row && ready ? (
              <CutReadout
                run={cutRun}
                row={row}
                tCut={tCut}
                armName={armName}
                sideStatus={ready.sideStatus}
                fmt={f}
              />
            ) : null
          }
        />
      )}
    </>
  );
}

function CutReadout({
  run,
  row,
  tCut,
  armName,
  sideStatus,
  fmt: f,
}: {
  run: CutRun;
  row: CutRow;
  tCut: T;
  armName: (key: string) => string;
  sideStatus: (s: CutSide, tc: T) => string | null;
  fmt: Format;
}) {
  const cut = f.num(row.cut, 1);
  const lines = [
    {
      side: 'high',
      label: tCut('row.high', { cut }),
      n: row.high.n,
      n1: row.high.n1,
      n0: row.high.n0,
      events: row.high.events,
      why: sideStatus(row.high, tCut),
      cox: row.high.cox,
      lr: row.high.logRank,
    },
    {
      side: 'low',
      label: tCut('row.low', { cut }),
      n: row.low.n,
      n1: row.low.n1,
      n0: row.low.n0,
      events: row.low.events,
      why: sideStatus(row.low, tCut),
      cox: row.low.cox,
      lr: row.low.logRank,
    },
    {
      side: 'overall',
      label: tCut('row.overall'),
      n: run.n,
      n1: run.n1,
      n0: run.n0,
      events: run.events,
      why: run.overall.status === 'ok' ? null : tCut('status.cox'),
      cox: run.overall,
      lr: run.overallLogRank,
    },
  ];
  const smaller = Math.min(row.high.n, row.low.n);
  const caption = tCut('title');
  return (
    <div className="cl-t1 cl-cut" data-testid="cut-readout">
      <div className="cl-t1__scroll" tabIndex={0} role="region" aria-label={caption}>
        <table className="cl-table cl-t1__table cl-cut__table">
          <caption className="cl-sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className="cl-t1__stub">
                {tCut('col.side')}
              </th>
              <th scope="col" className="cl-num-cell">
                {tCut('col.n', { exp: armName(ARM_EXP), ctl: armName(ARM_CTL) })}
              </th>
              <th scope="col" className="cl-num-cell">
                {tCut('col.events')}
              </th>
              <th scope="col" className="cl-num-cell">
                {tCut('col.hr')}
              </th>
              <th scope="col" className="cl-num-cell">
                {tCut('col.p')}
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr
                key={l.side}
                data-testid="cut-row"
                data-side={l.side}
                data-n={l.n}
                data-events={l.events}
                data-hr={l.why === null ? (l.cox.hr ?? undefined) : undefined}
                data-lower={l.why === null ? (l.cox.lower ?? undefined) : undefined}
                data-upper={l.why === null ? (l.cox.upper ?? undefined) : undefined}
                data-p={l.lr.status === 'ok' ? (l.lr.p ?? undefined) : undefined}
                data-status={l.why === null ? 'ok' : 'none'}
              >
                <th scope="row" className="cl-t1__stub">
                  {l.label}
                </th>
                <td className="cl-num-cell">
                  {f.int(l.n)} ({f.int(l.n1)} / {f.int(l.n0)})
                </td>
                <td className="cl-num-cell">{f.int(l.events)}</td>
                <td className={l.why === null ? 'cl-num-cell' : 'cl-cut__why'}>
                  {l.why ?? `${f.hr(l.cox.hr)} (${f.range(l.cox.lower, l.cox.upper, f.hr)})`}
                </td>
                <td className="cl-num-cell">{l.lr.status === 'ok' ? f.p(l.lr.p) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p
        className="cl-cut__line"
        data-testid="cut-diff"
        data-z={row.interaction?.z}
        data-p={row.interaction?.p}
      >
        {row.interaction
          ? tCut('difference', { z: f.num(row.interaction.z, 2), p: f.p(row.interaction.p) })
          : tCut('differenceNone')}
      </p>
      <p
        className={smaller < SMALL_SIDE ? 'cl-cut__line cl-cut__line--warn' : 'cl-cut__line'}
        data-testid="cut-smaller"
        data-n={smaller}
        data-warn={smaller < SMALL_SIDE ? 'true' : undefined}
      >
        {tCut(smaller < SMALL_SIDE ? 'smallerWarn' : 'smaller', { n: f.int(smaller) })}
      </p>
      <p className="cl-cut__line cl-cut__line--quiet">{tCut('overallLine')}</p>
    </div>
  );
}
