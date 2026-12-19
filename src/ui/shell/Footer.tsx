'use client';

import { useTranslations } from 'next-intl';
import { AUTHOR, LICENSE_URL, SOURCE_URL } from '../../i18n/site';
import { PUBLISHED_SEED } from '../../pipeline/published.ts';
import { RWD_PUBLISHED_SEED } from '../../pipeline/rwd/published.ts';
import { Skeleton } from '../components/Skeleton';
import { StatusMark } from '../components/icons';
import { LAYERS } from '../data/protocol';
import { useRwd } from '../data/rwd-state';
import { useData, type DataState } from '../data/store';
import type { Section } from './pages';

/** The fingerprints' state, from the same data as the overview's fingerprint panel: being
 * checked (the data still loading, or shown and being checked), n of 3 reproduced (all, or a
 * mismatch), or not checked (the worker or its checks failed). Its box keeps the width of
 * "3 of 3 reproduced" from the first paint, so the line does not move. */
function Fingerprints() {
  const checks = useData((s) => s.checks);
  const failed = useData((s) => s.status === 'error' || s.verify === 'failed');
  const shown = useData((s) => s.status === 'ready');
  return <FingerprintsView checks={checks} failed={failed} shown={shown} />;
}

/** The same for the cohort's three layers (SRC, CDM, ANL), on the cohort's pages (F1). */
function RwdFingerprints() {
  const checks = useRwd((s) => s.checks);
  const failed = useRwd((s) => s.status === 'error' || s.verify === 'failed');
  const shown = useRwd((s) => s.status === 'ready');
  return <FingerprintsView checks={checks} failed={failed} shown={shown} />;
}

/** The state itself, from the data it shows (tested on its own). */
export function FingerprintsView({
  checks,
  failed,
  shown = false,
}: {
  /** The trial's checks, or the cohort's (the same three-layer shape). */
  checks: DataState['checks'] | ReturnType<typeof useRwd.getState>['checks'];
  failed: boolean;
  /** The data is on screen and its checks are running: "being checked" in words, not a skeleton
   * (Step 55a). */
  shown?: boolean;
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
      ) : shown ? (
        <span>{t('checking')}</span>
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
 * the fingerprints' state and the fixed data cut-off. On the cohort's pages, the cohort's note,
 * seed and fingerprints (F1: the cohort is generated on those pages only). */
export function Footer({ section }: { section: Section }) {
  const t = useTranslations('common.footer');
  const rwd = section === 'rwd';
  return (
    <footer className="cl-foot">
      <div className="cl-foot__row">
        <span className="cl-hatch" aria-hidden="true" />
        <p className="cl-foot__note">
          {t(rwd ? 'rwdNote' : 'note')} {t('demo')}
        </p>
        <p className="cl-foot__links">
          <span>{t('builtBy', { name: AUTHOR })}</span>
          <span aria-hidden="true">·</span>
          <a href={SOURCE_URL}>{t('source')}</a>
          <span aria-hidden="true">·</span>
          <a href={LICENSE_URL}>{t('licence')}</a>
        </p>
      </div>
      <p className="cl-foot__meta">
        <span>
          {t.rich('seed', {
            seed: rwd ? RWD_PUBLISHED_SEED : PUBLISHED_SEED,
            b: (c) => <b>{c}</b>,
          })}
        </span>
        {rwd ? <RwdFingerprints /> : <Fingerprints />}
        <span>{t('cutoff')}</span>
      </p>
    </footer>
  );
}
