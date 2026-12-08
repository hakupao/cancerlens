'use client';

/**
 * The two-arm comparison as a readout: per arm n, events and median, then
 * the hazard ratio with its interval and the p value. Numbers are the tte result's; when the
 * engine reports a status instead of an estimate, the status is said in words.
 */
import { useTranslations } from 'next-intl';
import type { TteResult } from '../../engine/analysis/index.ts';
import { hrPlain, tteModel } from './build/tte';
import type { Ctx } from './build/types';

export function TteReadout({ result, ctx }: { result: TteResult; ctx: Ctx }) {
  const t = useTranslations('chart');
  const m = tteModel(result, ctx);
  const f = ctx.labels.fmt;
  const plain = hrPlain(m, ctx);
  return (
    <div className="cl-readout" data-testid="tte-readout">
      <div className="cl-readout__hero">
        <span className="cl-readout__k">
          {t(m.stratified ? 'tte.hrOf' : 'tte.hrOfUnstratified', {
            param: m.param,
            other: m.compared,
            ref: m.reference,
          })}
        </span>
        {m.hr ? (
          <>
            <span className="cl-figure" data-testid="tte-hr" data-value={m.hr.estimate}>
              {f.hr(m.hr.estimate)}
            </span>
            <span className="cl-readout__stats">
              <span>
                {t('ci95')} <b>{f.range(m.hr.lower, m.hr.upper, f.hr)}</b>
              </span>
              <span data-testid="tte-p">
                {t(m.stratified ? 'tte.pStratified' : 'tte.p')}{' '}
                <b data-value={m.p ?? undefined}>{f.p(m.p)}</b>
                {m.descriptive ? t('tte.descriptiveNote') : ''}
              </span>
            </span>
          </>
        ) : (
          <span className="cl-tile__note">{t(`status.${m.status ?? 'empty'}`)}</span>
        )}
      </div>
      {plain ? (
        <p className="cl-readout__plain" data-testid="tte-plain">
          {plain}
        </p>
      ) : null}
      <table className="cl-table cl-readout__table">
        <thead>
          <tr>
            <th />
            {m.arms.map((a, i) => (
              <th key={i} scope="col" className="cl-num-cell">
                {a.token ? (
                  <svg className="cl-legend__line" viewBox="0 0 22 10" aria-hidden="true">
                    <line
                      x1="1"
                      y1="5"
                      x2="21"
                      y2="5"
                      style={{ stroke: `var(--cl-${a.token})` }}
                      strokeDasharray={a.dash ? a.dash.join(' ') : undefined}
                    />
                  </svg>
                ) : null}
                {a.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">{t('tte.patients')}</th>
            {m.arms.map((a, i) => (
              <td key={i} className="cl-num-cell" data-value={a.n}>
                {f.int(a.n)}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">{t('km.events')}</th>
            {m.arms.map((a, i) => (
              <td key={i} className="cl-num-cell" data-value={a.events}>
                {f.int(a.events)}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">{t('tte.median', { param: m.param })}</th>
            {m.arms.map((a, i) => (
              <td key={i} className="cl-num-cell" data-value={a.median ?? undefined}>
                {f.months(a.median)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      <p className="cl-readout__foot">{t('nrNote')}</p>
    </div>
  );
}
