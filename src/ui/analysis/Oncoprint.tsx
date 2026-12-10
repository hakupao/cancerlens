'use client';

/**
 * The OncoPrint: a row per gene (most often altered first, with the share of the group's patients
 * with panel results who have an alteration), a column per patient, one panel per planned arm.
 *
 * Drawn as inline SVG, not with ECharts: one panel holds its 9 × n cells in one path per gene and
 * class (at most 27 elements, plus a background bar per gene), so 467 patients cost a few
 * elements, not thousands, and the colours are the tokens' CSS variables (a theme change needs
 * no redraw). The panels stretch to the tile (`preserveAspectRatio="none"`: a column is a share
 * of the width), with at least `MIN_COL` px per patient; narrower, the panels scroll sideways
 * with the gene names held at the left edge.
 *
 * The class is shown by colour and by the cell's shape: an amplification fills the cell, a
 * truncating change its lower half, a missense change a band across its middle.
 *
 * A pointer over a panel (a tap on a touch screen) picks the patient under it; the panels are one
 * focusable layer whose arrow keys move from patient to patient across both arms (Home / End: the
 * first and last, Esc clears). The patient's alterations are written under the chart, in the
 * page's flow, and read out 600 ms after the last move.
 */
import { useTranslations } from 'next-intl';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { share } from '../charts/format';
import type { Labels } from '../charts/labels';
import { ARM_STYLE } from '../charts/tokens';
import { ArmMarker } from '../components/ArmMarker';
import { ScrollBox } from '../components/ScrollBox';
import { CLASS_TOKEN, CLASSES, type AltClass, type OncoPatient, type OncoRun } from './genomics';

/** Height of a gene's row and of a cell in it (px; the SVG's y units). */
export const ROW = 22;
const CELL = 18;
/** The narrowest column (px): below it the panels scroll sideways. */
export const MIN_COL = 1.5;
/** The widest column (px), for a small group. */
const MAX_COL = 24;
const ANNOUNCE_MS = 600;

/** The cell's part a class fills (from its top, as shares of the cell). */
const SHAPE: Readonly<Record<AltClass, [number, number]>> = {
  AMPLIFICATION: [0, 1],
  TRUNCATING: [0.5, 1],
  MISSENSE: [0.3, 0.7],
};

/** The glyph of a class in the legend: the cell's shape on a not-altered background. */
export function ClassGlyph({ cls }: { cls: AltClass | null }) {
  const [a, b] = cls ? SHAPE[cls] : [0, 0];
  return (
    <svg className="cl-onco__glyph" viewBox="0 0 8 14" aria-hidden="true">
      <rect x="0" y="0" width="8" height="14" style={{ fill: 'var(--cl-data-na)' }} />
      {cls ? (
        <rect
          x="0"
          y={a * 14}
          width="8"
          height={(b - a) * 14}
          style={{ fill: `var(--cl-${CLASS_TOKEN[cls]})` }}
        />
      ) : null}
    </svg>
  );
}

/** The paths of one arm's cells: per gene row and class, every altered cell as a rectangle. */
function cellPaths(patients: OncoPatient[], rows: number) {
  const out: { key: string; cls: AltClass; d: string }[] = [];
  for (let r = 0; r < rows; r++)
    for (const cls of CLASSES) {
      const [a, b] = SHAPE[cls];
      const y = r * ROW + (ROW - CELL) / 2 + a * CELL;
      const h = (b - a) * CELL;
      let d = '';
      patients.forEach((p, x) => {
        if (p.cells[r]?.cls === cls) d += `M${x} ${y}h1v${h}h-1z`;
      });
      if (d) out.push({ key: `${r}-${cls}`, cls, d });
    }
  return out;
}

export function Oncoprint({
  run,
  labels,
  titleId,
}: {
  run: OncoRun;
  labels: Labels;
  /** The tile's title (names the scroll region). */
  titleId: string;
}) {
  const t = useTranslations('genomics.onco');
  const tg = useTranslations('genomics');
  const f = labels.fmt;
  const armName = (key: string) => labels.value('ADSL.TRT01P', key);
  const rows = run.genes.length;
  const height = rows * ROW;
  const all = useMemo(() => run.arms.flatMap((a) => a.patients), [run]);
  const paths = useMemo(() => run.arms.map((a) => cellPaths(a.patients, rows)), [run, rows]);
  const [at, setAt] = useState<number | null>(null);
  const [live, setLive] = useState('');
  // a new group: nothing picked
  const [seen, setSeen] = useState(run);
  if (seen !== run) {
    setSeen(run);
    setAt(null);
  }
  const picked = at === null ? null : (all[at] ?? null);

  const reading = (p: OncoPatient) => {
    const alts = run.genes.flatMap((g, i) => {
      const c = p.cells[i];
      if (!c) return [];
      const kind = t(`kind.${c.cls}`);
      return [
        c.change ? t('alt', { gene: g.gene, change: c.change, kind }) : `${g.gene} (${kind})`,
      ];
    });
    if (!alts.length) return t('readingNone', { id: p.id, arm: armName(p.arm) });
    return t('reading', {
      id: p.id,
      arm: armName(p.arm),
      list: alts.join(labels.t('listSep')),
      none: rows - alts.length,
    });
  };
  const text = picked ? reading(picked) : null;
  useEffect(() => {
    if (text === null) return;
    const id = setTimeout(() => setLive(text), ANNOUNCE_MS);
    return () => clearTimeout(id);
  }, [text]);

  const layer = useRef<HTMLDivElement>(null);
  const helpId = useId();
  /** The last move was a key (only then does the box scroll to the column). */
  const byKey = useRef(false);
  // each panel's first column in the run of both arms
  const panels = run.arms.map((a, k) => ({
    a,
    from: run.arms.slice(0, k).reduce((sum, b) => sum + b.n, 0),
    paths: paths[k]!,
  }));
  /** A key moved the pick out of view: scroll the box sideways to it (never the page; the
   * pointer only picks what is in view). */
  useEffect(() => {
    if (at === null || !byKey.current) return;
    byKey.current = false;
    const box = layer.current?.closest<HTMLElement>('.cl-onco__scroll');
    const k = panels.findIndex((p) => at >= p.from && at < p.from + p.a.n);
    const svg = layer.current?.querySelectorAll<SVGSVGElement>('.cl-onco__svg')[k];
    if (!box || !svg || k < 0) return;
    const r = svg.getBoundingClientRect();
    const w = r.width / panels[k]!.a.n;
    const x0 = r.left + (at - panels[k]!.from) * w;
    const b = box.getBoundingClientRect();
    const left =
      b.left + (box.querySelector('.cl-onco__genes')?.getBoundingClientRect().width ?? 0);
    if (x0 < left) box.scrollLeft -= left - x0 + 8;
    else if (x0 + w > b.right) box.scrollLeft += x0 + w - b.right + 8;
    // panels is derived from run, which the effect's pick belongs to
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);

  /** The panels are wider than the tile (a phone): say what is further right. */
  const [wider, setWider] = useState(false);
  useLayoutEffect(() => {
    const box = layer.current?.closest<HTMLElement>('.cl-onco__scroll');
    if (!box || typeof ResizeObserver === 'undefined') return;
    const check = () => setWider(box.scrollWidth > box.clientWidth + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  const pick = (e: PointerEvent<SVGSVGElement>, offset: number, n: number) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width <= 0) return;
    const x = Math.floor(((e.clientX - r.left) / r.width) * n);
    setAt(offset + Math.min(n - 1, Math.max(0, x)));
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const last = all.length - 1;
    let next: number | null | undefined;
    if (e.key === 'ArrowRight') next = at === null ? 0 : Math.min(last, at + 1);
    else if (e.key === 'ArrowLeft') next = at === null ? last : Math.max(0, at - 1);
    else if (e.key === 'PageDown') next = at === null ? 0 : Math.min(last, at + 10);
    else if (e.key === 'PageUp') next = at === null ? last : Math.max(0, at - 10);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = last;
    else if (e.key === 'Escape' && at !== null) next = null;
    if (next === undefined) return;
    e.preventDefault();
    byKey.current = next !== null;
    setAt(next);
  };

  const cols = all.length;
  const further = run.arms.length > 1 ? run.arms[run.arms.length - 1]! : null;
  return (
    <div className="cl-onco" data-testid="onco">
      <ul className="cl-legend cl-onco__legend" aria-hidden="true">
        {[...CLASSES, null].map((c) => (
          <li key={c ?? 'none'}>
            <ClassGlyph cls={c} />
            {c ? tg(`class.${c}`) : t('none')}
          </li>
        ))}
      </ul>
      {wider ? (
        <p className="cl-onco__more" data-testid="onco-more">
          <span aria-hidden="true">→ </span>
          {further ? t('moreArm', { arm: armName(further.key), n: further.n }) : t('more')}
        </p>
      ) : null}
      <ScrollBox className="cl-tile__scroll cl-onco__scroll" labelledBy={titleId}>
        <div
          className="cl-onco__grid"
          style={{
            ['--onco-h' as string]: `${height}px`,
            ['--onco-min' as string]: `${cols * MIN_COL}px`,
            ['--onco-max' as string]: `${cols * MAX_COL}px`,
          }}
        >
          <div className="cl-onco__genes" aria-hidden="true">
            <div className="cl-onco__head" />
            {run.genes.map((g) => (
              <div
                key={g.gene}
                className="cl-onco__gene"
                data-testid="onco-gene"
                data-gene={g.gene}
              >
                <span className="cl-onco__name">{g.gene}</span>
                <span
                  className="cl-onco__pct"
                  data-testid="onco-pct"
                  data-altered={g.altered}
                  data-n={run.n}
                >
                  {f.pct(share(g.altered, run.n))}
                </span>
              </div>
            ))}
          </div>
          <div
            ref={layer}
            className="cl-onco__panels"
            tabIndex={0}
            role="group"
            aria-label={t('layer')}
            aria-describedby={helpId}
            data-testid="onco-layer"
            data-at={at ?? undefined}
            onKeyDown={onKey}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse' && document.activeElement !== e.currentTarget)
                setAt(null);
            }}
          >
            <span className="cl-sr-only" id={helpId}>
              {t('help')}
            </span>
            {panels.map(({ a, from, paths: ps }) => (
              <div
                key={a.key}
                className="cl-onco__panel"
                style={{ flexGrow: a.n }}
                data-testid="onco-arm"
                data-arm={a.key}
                data-n={a.n}
              >
                <div className="cl-onco__head">
                  <ArmMarker style={ARM_STYLE[a.key]} />
                  <span>{t('armHead', { arm: armName(a.key), n: a.n })}</span>
                </div>
                <svg
                  className="cl-onco__svg"
                  viewBox={`0 0 ${a.n} ${height}`}
                  preserveAspectRatio="none"
                  height={height}
                  aria-hidden="true"
                  onPointerMove={(e) => {
                    if (e.pointerType === 'mouse') pick(e, from, a.n);
                  }}
                  onPointerDown={(e) => pick(e, from, a.n)}
                >
                  {run.genes.map((g, r) => (
                    <rect
                      key={g.gene}
                      x="0"
                      y={r * ROW + (ROW - CELL) / 2}
                      width={a.n}
                      height={CELL}
                      style={{ fill: 'var(--cl-data-na)' }}
                    />
                  ))}
                  {ps.map((p) => (
                    <path
                      key={p.key}
                      d={p.d}
                      data-cls={p.cls}
                      style={{ fill: `var(--cl-${CLASS_TOKEN[p.cls]})` }}
                    />
                  ))}
                  {at !== null && at >= from && at < from + a.n ? (
                    <rect
                      className="cl-onco__pick"
                      data-col={at}
                      x={at - from}
                      y="0.5"
                      width="1"
                      height={height - 1}
                      vectorEffect="non-scaling-stroke"
                    />
                  ) : null}
                </svg>
              </div>
            ))}
          </div>
        </div>
      </ScrollBox>
      <p className="cl-onco__reading" data-testid="onco-reading" data-id={picked?.id}>
        {text ?? t('prompt')}
      </p>
      <p className="cl-sr-only" aria-live="polite" data-testid="onco-live">
        {live}
      </p>
    </div>
  );
}
