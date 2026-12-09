'use client';

import { useTranslations } from 'next-intl';
import { LICENSE_URL, SOURCE_URL } from '../../i18n/site';
import { PUBLISHED_SEED } from '../../pipeline/published.ts';
import { Skeleton } from '../components/Skeleton';
import { StatusMark } from '../components/icons';
import { LAYERS } from '../data/protocol';
import { useData, type DataState } from '../data/store';

/** The fingerprints' state, from the same data as the overview's fingerprint panel: being
 * checked, n of 3 reproduced (all, or a mismatch), or not checked (the worker failed). Its box
 * keeps the width of "3 of 3 reproduced" from the first paint, so the line does not move. */
function Fingerprints() {
  const checks = useData((s) => s.checks);
  const failed = useData((s) => s.status === 'error');
  return <FingerprintsView checks={checks} failed={failed} />;
}

/** The state itself, from the data it shows (tested on its own). */
export function FingerprintsView({
  checks,
  failed,
}: {
  checks: DataState['checks'];
  failed: boolean;
}) {
  const t = useTranslations('common.footer');
  const all = LAYERS.length;
  const n = checks?.filter((c) => c.match).length ?? 0;
  const ok = !!checks && n === all;
  return (
    <span
      className="cl-foot__check"
      data-testid="foot-fingerprints"
      data-state={checks ? (ok ? 'reproduced' : 'mismatch') : failed ? 'failed' : 'pending'}
    >
      <span className="cl-foot__room cl-status" aria-hidden="true">
        <StatusMark ok />
        {t('fingerprints', { n: all, all })}
      </span>
      {checks ? (
        <span className={`cl-status ${ok ? 'cl-status--good' : 'cl-status--bad'}`}>
          <StatusMark ok={ok} />
          {t('fingerprints', { n, all })}
        </span>
      ) : failed ? (
        <span>{t('failed')}</span>
      ) : (
        <span>
          <Skeleton width="100%" />
          <span className="cl-sr-only">{t('checking')}</span>
        </span>
      )}
    </span>
  );
}

/** The page's footer (D74): what the data is and is not, the source and its licence; the seed,
 * the fingerprints' state and the fixed data cut-off. */
export function Footer() {
  const t = useTranslations('common.footer');
  return (
    <footer className="cl-foot">
      <div className="cl-foot__row">
        <span className="cl-hatch" aria-hidden="true" />
        <p className="cl-foot__note">
          {t('note')} {t('demo')}
        </p>
        <p className="cl-foot__links">
          <a href={SOURCE_URL}>{t('source')}</a>
          <span aria-hidden="true">·</span>
          <a href={LICENSE_URL}>{t('licence')}</a>
        </p>
      </div>
      <p className="cl-foot__meta">
        <span>{t.rich('seed', { seed: PUBLISHED_SEED, b: (c) => <b>{c}</b> })}</span>
        <Fingerprints />
        <span>{t('cutoff')}</span>
      </p>
    </footer>
  );
}
