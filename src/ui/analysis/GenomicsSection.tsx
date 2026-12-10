'use client';

/**
 * The analysis page's tumour genomics section (descriptive), two tiles drawn from the ADGF rows of
 * the current group's subjects in the browser, as the waterfall is (no engine request,
 * `views/DataTile.tsx`):
 *
 * - **OncoPrint** (`Oncoprint.tsx`): which of the ORV-Seq9 panel's nine genes are altered in
 *   which patient, one panel per planned arm; the table view counts per gene and class, "n (%)"
 *   per arm and in total.
 * - **Lollipop**: for one gene (`gene` in the address, KRAS by default; one history entry per
 *   choice), the patients with a change at each codon of the protein, optionally by arm; the
 *   table view lists every change.
 *
 * The denominator is the group's patients with panel results (the randomized ones). The table
 * views, summaries and the lollipop chart are loaded on demand (`genomicsBuild.ts`) once the page's
 * data is there, so the rest of the page does not wait for them.
 */
import { useTranslations } from 'next-intl';
import { useMemo, useState, type ReactNode } from 'react';
import { evaluate } from '../../engine/query/index.ts';
import type { Row } from '../../pipeline/adam/types.ts';
import type { Ctx } from '../charts/build/types';
import { EChart } from '../charts/EChart';
import { share } from '../charts/format';
import type { T } from '../charts/labels';
import { useChartKit } from '../charts/useChartKit';
import { useNarrow } from '../charts/useNarrow';
import { useGroup } from '../data/group';
import { useData } from '../data/store';
import { loader, useCode } from '../timeline/load';
import { DataTile, type DataTileState } from '../views/DataTile';
import type { Reserve } from '../views/ViewTile';
import { CLASS_TOKEN, LOLLIPOP_GENES, type Gene, type LolliRun, type OncoRun } from './genomics';
import { Oncoprint } from './Oncoprint';

const code = loader(() => import('./genomicsBuild'));

/** Reserved heights (measured: the tallest drawn default view in the three languages at the
 * bounds of each width). */
export const GENOMICS_RESERVE = {
  oncoprint: { wide: 300, mid: 300, tablet: 375, narrow: 421 },
  lollipop: { wide: 389, mid: 389, tablet: 413, narrow: 437 },
} satisfies Record<string, Reserve>;

/** What the tiles read: ADGF's own arm (TRTP, the planned arm) and the alteration fields. */
const ONCO_FIELDS = ['ADGF.USUBJID', 'ADGF.TRTP', 'ADGF.PARAMCD', 'ADGF.AVALC', 'ADGF.AACHG'];
const LOLLI_FIELDS = [
  'ADGF.USUBJID',
  'ADGF.TRTP',
  'ADGF.PARAMCD',
  'ADGF.AVALC',
  'ADGF.AACHG',
  'ADGF.AAPOS',
];

export interface GenomicsSectionProps {
  gene: Gene;
  /** The choice of gene (none: the gene and arm switches are left out, as on the dashboard). */
  onGene?: (g: Gene) => void;
  /** The "how to read" line of a tile (plain language), or undefined. */
  howTo?: (tile: string) => string | undefined;
  /** One of the two tiles only (a dashboard tile): the other is neither computed nor drawn. */
  only?: 'oncoprint' | 'lollipop';
  /** The tiles' actions in their title bars ("Add to dashboard", the dashboard's own). */
  actions?: { oncoprint?: ReactNode; lollipop?: ReactNode };
  /** A dashboard tile: its id, and its reserved height (none in a grid cell, where the tile
   * takes its cell). */
  board?: { id: string; reserve?: Reserve };
}

export function GenomicsSection({
  gene,
  onGene,
  howTo,
  only,
  actions,
  board,
}: GenomicsSectionProps) {
  const t = useTranslations('genomics');
  const tc = useTranslations('chart');
  const kit = useChartKit();
  const narrow = useNarrow();
  const status = useData((s) => s.status);
  const data = useData((s) => s.data);
  const prepared = useData((s) => s.prepared);
  const group = useGroup((s) => s.group);
  const [byArm, setByArm] = useState(false);
  const evaluated = useMemo(() => (prepared ? evaluate(prepared, group) : null), [prepared, group]);
  const subjects = useMemo(() => (evaluated?.ok ? new Set(evaluated.subjects) : null), [evaluated]);
  const adgf = useMemo(() => {
    const d = data?.adam.datasets as Record<string, Row[]> | undefined;
    return d ? (d['ADGF'] ?? []) : null;
  }, [data]);
  const mod = useCode(code, !!adgf);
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
  const tg: T = (k, v) => (t as unknown as T)(k, v);
  const ready = mod.state === 'ready' ? mod.mod : null;

  // computed once per group (and gene); a failure is a failed tile, not a page
  const onco = useMemo((): OncoRun | 'failed' | null => {
    if (!ready || !adgf || !subjects || only === 'lollipop') return null;
    try {
      return ready.oncoRun(adgf, subjects);
    } catch {
      return 'failed';
    }
  }, [ready, adgf, subjects, only]);
  const lolli = useMemo((): LolliRun | 'failed' | null => {
    if (!ready || !adgf || !subjects || only === 'oncoprint') return null;
    try {
      return ready.lollipopRun(adgf, subjects, gene);
    } catch {
      return 'failed';
    }
  }, [ready, adgf, subjects, gene, only]);

  const population = evaluated?.ok ? { pop: evaluated.population, n: evaluated.count } : null;
  const failed = status === 'error' || mod.state === 'failed';
  const groupEmpty = evaluated?.ok === true && evaluated.count === 0;
  const f = kit.labels.fmt;

  // ---------- OncoPrint ----------
  const oncoR = onco && onco !== 'failed' ? onco : null;
  const oncoBuilt = useMemo(
    () =>
      ready && ctx && oncoR && oncoR.n > 0
        ? { table: ready.oncoTable(oncoR, ctx, tg), summary: ready.oncoSummary(oncoR, ctx, tg) }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tg follows `t`
    [ready, ctx, oncoR, t],
  );
  const oncoView: DataTileState =
    failed || onco === 'failed'
      ? { state: 'error' }
      : !onco || !ctx || !evaluated
        ? { state: 'loading' }
        : groupEmpty
          ? { state: 'empty', text: tc('empty.group'), table: null }
          : onco.n === 0 || !oncoBuilt
            ? { state: 'empty', text: t('noPanel'), table: null }
            : { state: 'ready', table: oncoBuilt.table, summary: oncoBuilt.summary, legend: [] };

  // ---------- lollipop ----------
  const lolliR = lolli && lolli !== 'failed' ? lolli : null;
  const split = byArm && !!lolliR && lolliR.arms.length === 2;
  const lolliBuilt = useMemo(
    () =>
      ready && ctx && lolliR && lolliR.positions.length > 0
        ? ready.lolliBuild(lolliR, ctx, tg, byArm)
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tg follows `t`
    [ready, ctx, lolliR, byArm, t],
  );
  // the classes drawn, with their heads' shapes (the HTML legend of colour-only swatches would
  // not show the shapes)
  const drawnClasses = lolliR
    ? (['MISSENSE', 'TRUNCATING'] as const).filter((c) => lolliR.changes.some((x) => x.cls === c))
    : [];
  const lolliView: DataTileState =
    failed || lolli === 'failed'
      ? { state: 'error' }
      : !lolli || !ctx || !evaluated
        ? { state: 'loading' }
        : groupEmpty
          ? { state: 'empty', text: tc('empty.group'), table: null }
          : lolli.n === 0
            ? { state: 'empty', text: t('noPanel'), table: null }
            : !lolliBuilt
              ? { state: 'empty', text: t('lolli.none', { gene }), table: null }
              : {
                  state: 'ready',
                  table: lolliBuilt.table,
                  summary: lolliBuilt.summary,
                  legend: [],
                };

  const tile = (name: 'oncoprint' | 'lollipop') =>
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
      {only === 'lollipop' ? null : (
        <DataTile
          {...tile('oncoprint')}
          howTo={howTo?.('oncoprint')}
          title={t('onco.title')}
          caption={t('onco.caption')}
          method={t('onco.method')}
          fields={ONCO_FIELDS}
          rows={oncoR?.n ?? 0}
          population={population}
          reserve={board ? board.reserve : GENOMICS_RESERVE.oncoprint}
          view={oncoView}
          under={
            oncoR && oncoR.n > 0 && evaluated?.ok && oncoR.n < evaluated.count ? (
              <p className="cl-tile__note" data-testid="onco-untested">
                {t('untested', { n: evaluated.count - oncoR.n })}
              </p>
            ) : null
          }
          body={
            oncoR && ctx ? (
              <Oncoprint
                run={oncoR}
                labels={kit.labels}
                titleId={`${tile('oncoprint').id}-title`}
              />
            ) : null
          }
        />
      )}
      {only === 'oncoprint' ? null : (
        <DataTile
          {...tile('lollipop')}
          howTo={howTo?.('lollipop')}
          title={t('lolli.title', { gene })}
          caption={t('lolli.caption')}
          method={t('lolli.method')}
          fields={LOLLI_FIELDS}
          rows={lolliR?.changes.reduce((a, c) => a + c.n, 0) ?? 0}
          population={population}
          reserve={board ? board.reserve : GENOMICS_RESERVE.lollipop}
          view={lolliView}
          controls={
            onGene ? (
              <>
                <div
                  className="cl-seg"
                  role="group"
                  aria-label={t('lolli.gene')}
                  data-testid="lolli-gene"
                >
                  {LOLLIPOP_GENES.map((g) => (
                    <button
                      key={g}
                      type="button"
                      aria-pressed={g === gene}
                      onClick={() => {
                        if (g !== gene) onGene(g);
                      }}
                    >
                      {g}
                    </button>
                  ))}
                </div>
                <label className="cl-check">
                  <input
                    type="checkbox"
                    // with one arm there is nothing to split: the box says what the chart shows
                    checked={byArm && !!lolliR && lolliR.arms.length === 2}
                    disabled={!lolliR || lolliR.arms.length < 2}
                    onChange={(e) => setByArm(e.target.checked)}
                    data-testid="lolli-byarm"
                  />
                  {t('lolli.byArm')}
                </label>
              </>
            ) : undefined
          }
          body={
            lolliBuilt && ctx && lolliR ? (
              <div className="cl-tile__plot" data-testid="lolli-plot">
                <ul className="cl-legend cl-lolli__legend" aria-hidden="true">
                  {drawnClasses.map((c) => (
                    <li key={c}>
                      <svg className="cl-lolli__head" viewBox="0 0 12 12">
                        {c === 'TRUNCATING' ? (
                          <path
                            d="M6 0 12 6 6 12 0 6z"
                            style={{ fill: `var(--cl-${CLASS_TOKEN[c]})` }}
                          />
                        ) : (
                          <circle
                            cx="6"
                            cy="6"
                            r="5"
                            style={{ fill: `var(--cl-${CLASS_TOKEN[c]})` }}
                          />
                        )}
                      </svg>
                      {t(`class.${c}`)}
                    </li>
                  ))}
                </ul>
                {split ? (
                  <p className="cl-lolli__dir" data-testid="lolli-dir">
                    <span>
                      <span aria-hidden="true">↑ </span>
                      {t('lolli.up', { arm: kit.labels.value('ADSL.TRT01P', lolliR.arms[0]!.key) })}
                    </span>
                    <span>
                      <span aria-hidden="true">↓ </span>
                      {t('lolli.down', {
                        arm: kit.labels.value('ADSL.TRT01P', lolliR.arms[1]!.key),
                      })}
                    </span>
                  </p>
                ) : null}
                <EChart
                  option={lolliBuilt.option}
                  mode={ctx.mode}
                  palette={ctx.palette}
                  height={ready!.LOLLI_HEIGHT}
                  label={lolliBuilt.summary}
                />
              </div>
            ) : null
          }
          after={
            lolliR ? (
              <p className="cl-tile__note" data-testid="lolli-count">
                {t('lolli.count', {
                  gene,
                  altered: lolliR.altered,
                  n: lolliR.n,
                  pct: f.pct(share(lolliR.altered, lolliR.n)),
                  codons: lolliR.positions.length,
                })}
              </p>
            ) : null
          }
        />
      )}
    </>
  );
}
