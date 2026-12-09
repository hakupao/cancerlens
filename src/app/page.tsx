import type { Metadata } from 'next';
import { LOCALE_STORAGE_KEY, pickLocale } from '@/i18n/detect';
import { htmlLang, routing } from '@/i18n/routing';
import { SITE_ORIGIN } from '@/i18n/site';
import { THEME_BOOT_SCRIPT } from '@/ui';
import './globals.css';

export const metadata: Metadata = {
  title: 'CancerLens',
  description: 'Cancer data, from raw records to interactive dashboards. Synthetic data only.',
  // the language chooser lists the full hreflang set too (hreflang links must be reciprocal)
  alternates: {
    languages: {
      ...Object.fromEntries(routing.locales.map((l) => [htmlLang[l], `${SITE_ORIGIN}/${l}/`])),
      'x-default': `${SITE_ORIGIN}/`,
    },
  },
};

const NAMES = { en: 'English', ja: '日本語', zh: '中文' } as const;

/** Runs before anything is painted: the saved language, else the browser's, else English. A
 * saved value that is not a language of the site is removed. Query and hash are kept. */
const DETECT = `(function(){var k=${JSON.stringify(
  LOCALE_STORAGE_KEY,
)},s=null;try{s=localStorage.getItem(k);if(s!==null&&s!=='en'&&s!=='ja'&&s!=='zh'){localStorage.removeItem(k);s=null}}catch(e){}var n=navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language];var l=(${pickLocale.toString()})(s,n);location.replace('/'+l+'/'+location.search+location.hash)})();`;

// The only page that redirects. A static export has no server redirect, so an inline script
// picks the language; without JavaScript the three links are the way in. Own <html> because the
// root layout is a pass-through (see app/layout.tsx).
export default function RootPage() {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: DETECT }} />
      </head>
      <body>
        <main className="cl-page">
          <div className="cl-page-head">
            <h1>CancerLens</h1>
            <p className="cl-lede">Cancer data, from raw records to interactive dashboards.</p>
          </div>
          <nav className="cl-seg" aria-label="Language" style={{ justifySelf: 'start' }}>
            {routing.locales.map((l) => (
              <a key={l} href={`/${l}/`} lang={htmlLang[l]} hrefLang={htmlLang[l]}>
                {NAMES[l]}
              </a>
            ))}
          </nav>
        </main>
      </body>
    </html>
  );
}
