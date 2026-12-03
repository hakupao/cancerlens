'use client';

import { useTranslations } from 'next-intl';
import { Link, useRouter } from '../../i18n/navigation';
import { DestIcon } from './icons';
import { PAGES, type PageKey } from '../shell/pages';

/** A tile's destination link (ViewTile's, and the overview's before its chart code is there): the page's
 * name and an arrow; the page's code is fetched on the reader's intent only. */
export function DestLink({ dest, href }: { dest: PageKey; href: string }) {
  const t = useTranslations('chart');
  const tp = useTranslations('pages');
  const router = useRouter();
  const path = PAGES.find((p) => p.key === dest)!.path;
  return (
    <Link
      className="cl-dest"
      href={href}
      title={t('opensIn', { page: tp(dest) })}
      prefetch={false}
      onPointerEnter={() => router.prefetch(path)}
      onFocus={() => router.prefetch(path)}
      data-testid="tile-dest"
    >
      {tp(dest)}
      <DestIcon />
    </Link>
  );
}
