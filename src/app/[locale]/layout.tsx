import type { Metadata } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { preload } from 'react-dom';
import { htmlLang, routing } from '@/i18n/routing';
import { pickMessages, SHELL_MESSAGES } from '@/i18n/scopes';
import { GROUP_BOOT_SCRIPT, Shell, THEME_BOOT_SCRIPT } from '@/ui';
import { RULES } from '@/pipeline/conformance';
import { RWD_RULES } from '@/pipeline/rwd/conformance';
import cdashGolden from '../../../spec/golden/cdash.json';
import sdtmGolden from '../../../spec/golden/sdtm.json';
import adamGolden from '../../../spec/golden/adam.json';
import '../globals.css';

export const metadata: Metadata = {
  title: 'CancerLens',
  description: 'Cancer data, from raw records to interactive dashboards. Synthetic data only.',
};

/** The committed fingerprints of the published dataset; the browser compares its own with them. */
const EXPECTED = { cdash: cdashGolden.sha256, sdtm: sdtmGolden.sha256, adam: adamGolden.sha256 };

/** How many rules each conformance badge counts once they pass: the badge keeps the room of that
 * text while the checks run, so the strip does not move when they finish. */
const RULE_COUNTS = { trial: RULES.length, rwd: RWD_RULES.length };

/** Latin faces used above the fold; every other face loads on demand by unicode-range. */
const PRELOAD = [
  '/fonts/plex-sans/IBMPlexSans-Regular-Latin1.woff2',
  '/fonts/plex-sans/IBMPlexSans-SemiBold-Latin1.woff2',
];

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'common' });
  for (const href of PRELOAD)
    preload(href, { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });

  // data-theme (and data-group for a stored group the reader chose, D59 ①) are written by the
  // inline script before the first paint, so the server HTML and the hydrated <html> differ on
  // purpose.
  return (
    <html lang={htmlLang[locale]} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT + GROUP_BOOT_SCRIPT }} />
      </head>
      <body>
        <noscript>
          <p className="cl-noscript">{t('noscript')}</p>
        </noscript>
        <NextIntlClientProvider
          messages={
            pickMessages((await getMessages()) as Record<string, unknown>, SHELL_MESSAGES) as never
          }
        >
          <Shell expected={EXPECTED} rules={RULE_COUNTS}>
            {children}
          </Shell>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
