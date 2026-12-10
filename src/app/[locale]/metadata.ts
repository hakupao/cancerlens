import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { htmlLang, routing } from '@/i18n/routing';
import { SITE_ORIGIN } from '@/i18n/site';
import { ALL_PAGES, type PageKey } from '@/ui';

/** Title and language alternates (hreflang, x-default = the root page that picks a language). */
export async function pageMetadata(locale: string, key: PageKey): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: 'pages' });
  const path = ALL_PAGES.find((p) => p.key === key)!.path;
  const href = (l: string) => `${SITE_ORIGIN}/${l}${path === '/' ? '/' : `${path}/`}`;
  return {
    title: `${t(key)} · CancerLens`,
    alternates: {
      languages: {
        ...Object.fromEntries(routing.locales.map((l) => [htmlLang[l], href(l)])),
        'x-default': `${SITE_ORIGIN}/`,
      },
    },
  };
}
