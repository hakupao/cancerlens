'use client';

import { useTranslations } from 'next-intl';
import type { PageKey } from '../shell/pages';

export function PageHead({ pageKey }: { pageKey: PageKey }) {
  const t = useTranslations();
  return (
    <div className="cl-page-head">
      <h1>{t(`pages.${pageKey}`)}</h1>
      <p className="cl-lede">{t(`intro.${pageKey}`)}</p>
    </div>
  );
}
