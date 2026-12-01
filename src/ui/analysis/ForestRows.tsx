'use client';

/**
 * The forest plot's rows as buttons over the chart (positions from the chart's category axis):
 * transparent at rest, so the plot looks as drawn. A level's row shows that subgroup on the
 * Kaplan-Meier curves and the comparison above (`aria-pressed`, marked while chosen); the same
 * row again, or the overall row, goes back to all patients of the current group.
 */
import { useTranslations } from 'next-intl';
import type { ForestResult } from '../../engine/analysis/index.ts';
import { forestModel } from '../charts/build/forest';
import type { Ctx } from '../charts/build/types';
import type { ECharts } from '../charts/runtime';
import { sameSub, type Subgroup } from './address';

export function ForestRows({
  result,
  ctx,
  chart,
  gen,
  hideEmpty,
  selected,
  onPick,
}: {
  result: ForestResult;
  ctx: Ctx;
  chart: ECharts | null;
  gen: number;
  hideEmpty: boolean;
  selected: Subgroup | null;
  onPick: (s: Subgroup | null) => void;
}) {
  const t = useTranslations('analysis.forest');
  if (!chart || gen === 0 || result.status !== 'ok') return null;
  const m = forestModel(result, ctx, hideEmpty);
  const y = (i: number) => {
    const v = chart.convertToPixel({ yAxisIndex: 0 }, String(i));
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  const y0 = y(0);
  const y1 = m.lines.length > 1 ? y(1) : null;
  if (y0 === null) return null;
  const band = y1 !== null ? y1 - y0 : 26;
  return (
    <div className="cl-frows" data-testid="forest-rows">
      {m.lines.map((l, i) => {
        if (l.kind !== 'row' || !l.row) return null;
        const yi = y(i);
        if (yi === null) return null;
        const sub: Subgroup | null =
          l.field === null ? null : { field: l.field, key: l.row.missing ? null : l.row.key };
        const pressed = sub === null ? selected === null : sameSub(sub, selected);
        const name =
          sub === null
            ? t('overall')
            : t('row', { field: ctx.labels.field(l.field!, undefined, 'text'), value: l.label });
        return (
          <button
            key={i}
            type="button"
            className={pressed && sub ? 'cl-frows__row is-on' : 'cl-frows__row'}
            style={{ top: yi - band / 2, height: band }}
            aria-pressed={pressed}
            aria-label={name}
            data-testid="forest-row"
            data-field={l.field ?? ''}
            data-key={sub ? (sub.key === null ? '' : String(sub.key)) : ''}
            data-missing={sub?.key === null ? 'true' : undefined}
            onClick={() => onPick(sub === null || pressed ? null : sub)}
          />
        );
      })}
    </div>
  );
}
