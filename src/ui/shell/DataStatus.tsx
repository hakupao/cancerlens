'use client';

import { useTranslations } from 'next-intl';
import { Panel } from '../components/Panel';
import { useData } from '../data/store';

/** Shown on every page when the data could not be generated: what happened and what to do. */
export function DataStatus() {
  const t = useTranslations('data');
  const status = useData((s) => s.status);
  const error = useData((s) => s.error);
  const detail = useData((s) => s.detail);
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
