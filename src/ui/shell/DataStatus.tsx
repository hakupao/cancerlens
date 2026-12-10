'use client';

import { useTranslations } from 'next-intl';
import { usePathname } from '../../i18n/navigation';
import { Panel } from '../components/Panel';
import { useRwd } from '../data/rwd-state';
import { useData } from '../data/store';
import { sectionOf } from './pages';

/** Shown on every page when the data could not be generated: what happened and what to do. The
 * data of the page's section: the trial's, or on the cohort's pages the cohort's. */
export function DataStatus() {
  const t = useTranslations('data');
  const rwd = sectionOf(usePathname()) === 'rwd';
  const trial = useData((s) => s);
  const cohort = useRwd((s) => s);
  const { status, error, detail } = rwd ? cohort : trial;
  if (status !== 'error') return null;
  return (
    <div role="alert" data-testid="data-error">
      <Panel title={t('errorTitle')}>
        <p className="cl-panel__cap">
          {error === 'unsupported' ? t('errorUnsupported') : t('errorFailed')} {t('errorHint')}
        </p>
        <p style={{ marginTop: 'var(--cl-space-4)' }}>
          <button type="button" className="cl-button" onClick={() => location.reload()}>
            {t('reload')}
          </button>
        </p>
        {detail ? (
          <details className="cl-panel__cap">
            <summary>{t('details')}</summary>
            <code className="cl-hash">{detail}</code>
          </details>
        ) : null}
      </Panel>
    </div>
  );
}
