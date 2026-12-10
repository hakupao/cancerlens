'use client';

/**
 * The number-at-risk table under a Kaplan-Meier chart: the result's `atRisk` per curve, each
 * number placed under its time on the chart's x axis (the chart converts the time to pixels).
 * The label column has the chart's left margin, so the two line up whatever the names' length;
 * on a phone (below 600 px) each name is on a line of its own above its numbers instead, and the
 * chart's left margin is the axis' labels only (build/km.ts `KM_AXIS_LEFT`); there the table shows
 * as many of the numbers as stand apart (`riskShown.ts`).
 */
import { useTranslations } from 'next-intl';
import { kmModel, type KmInput } from './build/km';
import type { Ctx } from './build/types';
import { toMonths } from './format';
import { textWidth } from './measure';
import { phoneTimes } from './riskShown';
import type { ECharts } from './runtime';

export function RiskTable({
  result,
  ctx,
  chart,
  gen,
  mark = null,
}: {
  result: KmInput;
  ctx: Ctx;
  chart: ECharts | null;
  /** Changes after each render of the chart (positions are read again). */
  gen: number;
  /** A time (days) on the chart (the crosshair): its column, the last risk time at or before
   * it, is marked. */
  mark?: number | null;
}) {
  const t = useTranslations('chart');
  const m = kmModel(result, ctx);
  const x = (days: number): number | null => {
    if (!chart || gen === 0) return null;
    const px = chart.convertToPixel({ xAxisIndex: 0 }, toMonths(days));
    return typeof px === 'number' && Number.isFinite(px) ? px : null;
  };
  // on a phone only the numbers that stand apart (`riskShown.ts`: at most 5 a row, the widest
  // number and a gap between neighbours); the Table view has them all. The marked column is then
  // the last one shown at or before the line.
  const times = ctx.narrow
    ? new Set(
        phoneTimes(
          m.riskTimes,
          x,
          Math.max(
            0,
            ...m.curves.flatMap((c) =>
              c.atRisk.map((a) => textWidth(ctx.labels.fmt.int(a.n), 14, 400, ctx.palette.font)),
            ),
          ),
        ),
      )
    : null;
  const shown = (d: number) => !times || times.has(d);
  const marked = markedTime(m.riskTimes.filter(shown), mark);
  return (
    <div
      className={ctx.narrow ? 'cl-risk cl-risk--stacked' : 'cl-risk'}
      style={{ ['--risk-label' as string]: `${ctx.labelWidth}px` }}
      data-testid="risk-table"
    >
      <div className="cl-risk__title">
        {t('km.atRisk')}
        {marked !== null ? (
          // the reading says the patients at risk at the line; the table's column is the last
          // time shown at or before it, so the two numbers may differ: the column is named
          <span className="cl-risk__marknote" data-testid="risk-mark-note">
            {' · '}
            {t('km.atRiskMarked', { m: ctx.labels.fmt.monthsShort(marked) })}
          </span>
        ) : null}
      </div>
      {m.curves.map((c, i) => (
        <div className="cl-risk__row" key={i}>
          <span className="cl-risk__label">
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
          {c.atRisk
            .filter((a) => shown(a.t))
            .map((a) => {
              const left = x(a.t);
              return left === null ? null : (
                <span
                  key={a.t}
                  className={a.t === marked ? 'cl-risk__n is-mark' : 'cl-risk__n'}
                  style={{ left }}
                  data-t={a.t}
                  data-value={a.n}
                  data-mark={a.t === marked ? 'true' : undefined}
                >
                  {ctx.labels.fmt.int(a.n)}
                </span>
              );
            })}
        </div>
      ))}
    </div>
  );
}

/** The risk-table column of a time: the last risk time at or before it (none before the
 * first). */
export function markedTime(times: readonly number[], t: number | null): number | null {
  if (t === null) return null;
  let out: number | null = null;
  for (const x of times) if (x <= t) out = x;
  return out;
}
