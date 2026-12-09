'use client';

import { useTranslations } from 'next-intl';
import type { PageKey } from '../shell/pages';

/** The page's title and introduction. `listIntro`: below 1024 px (one column, no handles) the
 * introduction of `intro.<page>List` replaces the page's own, chosen by CSS so the first paint
 * already has the right one. */
export function PageHead({ pageKey, listIntro }: { pageKey: PageKey; listIntro?: boolean }) {
  const t = useTranslations();
  return (
    <div className="cl-page-head">
      <h1>{t(`pages.${pageKey}`)}</h1>
      {listIntro ? (
        <p className="cl-lede">
          <span className="cl-lede__wide">{t(`intro.${pageKey}`)}</span>
          <span className="cl-lede__list" data-testid="intro-list">
            {t(`intro.${pageKey}List`)}
          </span>
        </p>
      ) : (
        <p className="cl-lede">{t(`intro.${pageKey}`)}</p>
      )}
    </div>
  );
}
