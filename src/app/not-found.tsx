import { htmlLang, routing } from '@/i18n/routing';
import { THEME_BOOT_SCRIPT } from '@/ui';
import en from '@/i18n/en.json';
import ja from '@/i18n/ja.json';
import zh from '@/i18n/zh.json';
import './globals.css';

const DICTS = { en, ja, zh } as const;

// Becomes out/404.html, served by a static host for any unknown path. The language is unknown
// here, so the message is given in all three and links to every overview. Own <html> because
// the root layout is a pass-through.
export default function NotFound() {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <title>404 · CancerLens</title>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body>
        <main className="cl-page">
          {routing.locales.map((l) => (
            <section key={l} lang={htmlLang[l]} className="cl-page-head">
              <h1>{DICTS[l].notFound.title}</h1>
              <p className="cl-lede">{DICTS[l].notFound.body}</p>
            </section>
          ))}
          <nav className="cl-seg" aria-label="Language" style={{ justifySelf: 'start' }}>
            {routing.locales.map((l) => (
              <a key={l} href={`/${l}/`} lang={htmlLang[l]} hrefLang={htmlLang[l]}>
                {DICTS[l].pages.home}
              </a>
            ))}
          </nav>
        </main>
      </body>
    </html>
  );
}
