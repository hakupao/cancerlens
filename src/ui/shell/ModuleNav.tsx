'use client';

import { useTranslations } from 'next-intl';
import { Link, usePathname } from '../../i18n/navigation';
import { PAGES, pageOf } from './pages';

/** The seven modules as a horizontal tab row; the current one carries aria-current="page". */
export function ModuleNav() {
  const t = useTranslations();
  const current = pageOf(usePathname());
  return (
    <nav className="cl-modules" aria-label={t('shell.navLabel')}>
      <div className="cl-modules__row">
        {PAGES.map((p) => (
          <Link
            key={p.key}
            href={p.path}
            aria-current={p.key === current ? 'page' : undefined}
            // the data and explore pages' code is large and only needed there: not fetched ahead
            prefetch={p.key === 'data' || p.key === 'explore' ? false : undefined}
          >
            {t(`pages.${p.key}`)}
          </Link>
        ))}
      </div>
    </nav>
  );
}
