import { defineRouting } from 'next-intl/routing';

export const routing = defineRouting({
  locales: ['en', 'ja', 'zh'],
  defaultLocale: 'en',
  // Static export has no server, so every URL carries its locale: /en, /ja, /zh.
  localePrefix: 'always',
});

export type Locale = (typeof routing.locales)[number];

/** BCP 47 tag for <html lang>. URLs keep `/zh`; the content is Simplified Chinese. */
export const htmlLang: Record<Locale, string> = { en: 'en', ja: 'ja', zh: 'zh-Hans' };
