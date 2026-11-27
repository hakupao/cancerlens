'use client';

/**
 * The number-at-risk table under a Kaplan-Meier chart: the result's `atRisk` per curve, each
 * number placed under its time on the chart's x axis (the chart converts the time to pixels).
 * The label column has the chart's left margin, so the two line up whatever the names' length.
 */
import { useTranslations } from 'next-intl';
import type { KmResult } from '../../engine/analysis/index.ts';
import { kmModel } from './build/km';
import type { Ctx } from './build/types';
import { toMonths } from './format';
import type { ECharts } from './runtime';

export function RiskTable({
  result,
  ctx,
  chart,
  gen,
}: {
  result: KmResult;
  ctx: Ctx;
  chart: ECharts | null;
  /** Changes after each render of the chart (positions are read again). */
  gen: number;
}) {
  const t = useTranslations('chart');
  const m = kmModel(result, ctx);
  const x = (days: number): number | null => {
    if (!chart || gen === 0) return null;
    const px = chart.convertToPixel({ xAxisIndex: 0 }, toMonths(days));
    return typeof px === 'number' && Number.isFinite(px) ? px : null;
  };
  return (
    <div
      className="cl-risk"
      style={{ ['--risk-label' as string]: `${ctx.labelWidth}px` }}
      data-testid="risk-table"
    >
      <div className="cl-risk__title">{t('km.atRisk')}</div>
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
          {c.atRisk.map((a) => {
            const left = x(a.t);
            return left === null ? null : (
              <span key={a.t} className="cl-risk__n" style={{ left }} data-t={a.t} data-value={a.n}>
                {ctx.labels.fmt.int(a.n)}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
