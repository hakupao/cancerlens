'use client';

/**
 * The lineage of a cohort view's variables (`cohortLineage.ts`), from the cohort's specification,
 * loaded on demand (the trial's Inspector never loads it).
 */
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { rwdLineage, type RwdSpecPart } from './cohortLineage';

let spec: Promise<RwdSpecPart> | null = null;
const loadSpec = () =>
  (spec ??= import('../../pipeline/rwd/design.ts').then(
    (m) => m.RWD_SPEC as unknown as RwdSpecPart,
  ));

export function RwdLineage({ fields }: { fields: string[] }) {
  const t = useTranslations('inspector');
  const [s, setS] = useState<RwdSpecPart | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    loadSpec().then(
      (x) => alive && setS(x),
      () => {
        spec = null; // a later opening tries again
        if (alive) setFailed(true);
      },
    );
    return () => {
      alive = false;
    };
  }, []);
  if (failed)
    return (
      <p role="alert" data-testid="rwd-lineage-failed">
        {t('dataView.rwdFailed')}
      </p>
    );
  if (!s) return <p aria-busy="true">{t('lineage.loading')}</p>;
  return (
    <div className="cl-lin" data-testid="rwd-lineage">
      <p className="cl-lin__intro">{t('dataView.rwdLineage')}</p>
      <ul>
        {fields.map((f) => {
          const n = rwdLineage(f, s);
          return (
            <li key={f} className="cl-lin__node" data-kind={n.kind}>
              <code className="cl-lin__id">{f}</code>{' '}
              {n.kind === 'anl' ? (
                <>
                  <span className="cl-lin__label">
                    {t('dataView.rwdAnl', { dataset: n.dataset, label: n.label })}
                  </span>
                  {/* the time-to-event records are the endpoints of §9; the other variables have no
                      rule of their own in the specification */}
                  <div className="cl-lin__detail">
                    {t(n.dataset === 'ADTTE' ? 'dataView.rwdEndpoint' : 'dataView.rwdUnrecorded')}
                  </div>
                </>
              ) : n.kind === 'cdm' ? (
                <>
                  <span className="cl-lin__label">
                    {t('dataView.rwdCdm', { table: n.table, column: n.column })}
                  </span>
                  {n.rules.map((r) => (
                    <div key={r.id} className="cl-lin__detail">
                      {t('dataView.rwdRule', { id: r.id, target: r.target, a: r.a, b: r.b })}
                    </div>
                  ))}
                </>
              ) : (
                <span className="cl-lin__note">{t('dataView.rwdUnknown')}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
