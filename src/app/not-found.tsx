import { routing } from '@/i18n/routing';

// Becomes out/404.html. Own <html> because the root layout is a pass-through; language is
// unknown here, so it links to every locale.
export default function NotFound() {
  return (
    <html lang={routing.defaultLocale}>
      <body>
        <h1>404</h1>
        <p>
          {routing.locales.map((l) => (
            <a key={l} href={`/${l}/`} style={{ marginRight: '1rem' }}>
              {l}
            </a>
          ))}
        </p>
      </body>
    </html>
  );
}
