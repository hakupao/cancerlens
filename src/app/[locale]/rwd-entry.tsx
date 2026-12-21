import { getLocale, getTranslations } from 'next-intl/server';
import { DestIcon } from '@/ui/components/icons';

/** The overview's way to the site's other study, the OSKELAN-RW cohort (Step 58): rendered on
 * the server, so it is in the exported HTML and adds no code to the page. Its edge carries the
 * colours of the cohort's four cancers, as its charts draw them. The whole card follows the
 * link (stretched over it); the link's name is the cohort's. Not prefetched: the cohort's code
 * is fetched on its own pages only. */
export async function RwdEntry() {
  const t = await getTranslations('home.rwdEntry');
  const locale = await getLocale();
  return (
    <aside className="cl-entry" aria-labelledby="cl-entry-title" data-testid="rwd-entry-card">
      <span className="cl-entry__edge" aria-hidden="true" />
      <div className="cl-entry__body">
        <a
          href={`/${locale}/rwd/`}
          className="cl-entry__link"
          id="cl-entry-title"
          data-testid="rwd-entry"
        >
          {t('title')}
          <DestIcon />
        </a>
        <p className="cl-entry__text">{t('text')}</p>
      </div>
    </aside>
  );
}
