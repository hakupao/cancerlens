import { routing } from '@/i18n/routing';

const target = `/${routing.defaultLocale}/`;

// Minimal root page. With JavaScript it jumps to the default language; without JavaScript the
// three links are the way in. Language detection (saved choice, navigator.languages) comes in
// Step 12. Renders its own <html> because the root layout is a pass-through (see app/layout.tsx).
export default function RootPage() {
  return (
    <html lang={routing.defaultLocale}>
      <head>
        <title>CancerLens</title>
      </head>
      <body>
        <p>
          {routing.locales.map((l) => (
            <a key={l} href={`/${l}/`} style={{ marginRight: '1rem' }}>
              {l}
            </a>
          ))}
        </p>
        <script
          dangerouslySetInnerHTML={{ __html: `location.replace(${JSON.stringify(target)})` }}
        />
      </body>
    </html>
  );
}
