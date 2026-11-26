import { useTranslations } from 'next-intl';

export type PageKey =
  'home' | 'data' | 'explore' | 'charts' | 'analysis' | 'dashboard' | 'pipeline';

export function PlaceholderPage({ pageKey }: { pageKey: PageKey }) {
  const t = useTranslations();
  return (
    <main className="mx-auto max-w-3xl p-8">
      <p className="mb-2 inline-block rounded border border-current px-2 py-0.5 text-xs">
        {t('common.syntheticData')}
      </p>
      <h1 className="text-3xl font-semibold">{t(`pages.${pageKey}`)}</h1>
      <p className="mt-4 opacity-70">{t('common.placeholder')}</p>
    </main>
  );
}
