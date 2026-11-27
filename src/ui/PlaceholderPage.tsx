'use client';

import { useTranslations } from 'next-intl';
import { Panel } from './components/Panel';
import { Pending } from './components/Skeleton';
import { useData } from './data/store';
import { useGroupCounts } from './data/group';
import { HashPanel } from './HashPanel';
import type { PageKey } from './shell/pages';

/** A page that is not built yet: its title and purpose, and the live size of the current group. */
export function PlaceholderPage({ pageKey }: { pageKey: PageKey }) {
  const t = useTranslations();
  const counts = useGroupCounts();
  const loading = useData((s) => s.status === 'loading');
  return (
    <>
      <div className="cl-page-head">
        <h1>{t(`pages.${pageKey}`)}</h1>
        <p className="cl-lede">{t(`intro.${pageKey}`)}</p>
      </div>
      <div className={pageKey === 'home' ? 'cl-deck' : 'cl-stack'}>
        <Panel id="group" title={t('placeholder.panelTitle')} caption={t('placeholder.note')}>
          <p className="cl-panel__cap">{t('placeholder.panelCaption')}</p>
          <p
            className="cl-figure"
            style={{ margin: 'var(--cl-space-4) 0 var(--cl-space-1)' }}
            data-testid="page-group-count"
            aria-busy={loading || undefined}
          >
            {counts ? (
              t('placeholder.patients', { count: counts.current })
            ) : (
              <Pending width="4ch" />
            )}
          </p>
          <p className="cl-panel__cap">
            {counts ? t('placeholder.ofAll', { all: counts.all }) : <Pending width="12ch" />}
          </p>
        </Panel>
        {pageKey === 'home' ? <HashPanel /> : null}
      </div>
    </>
  );
}
