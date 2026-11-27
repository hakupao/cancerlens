/**
 * Which language the root page `/` opens. A static export has no server, so this runs in an
 * inline script on that page (app/page.tsx serializes this very function into it); it must
 * therefore stay self-contained: no imports, no outside names, plain syntax.
 *
 * Order: a language the visitor chose before (saved in localStorage), then the browser's
 * preferred languages in order (`en*`, `ja*`, `zh*`), then English.
 */
export function pickLocale(saved: unknown, languages: readonly unknown[]): 'en' | 'ja' | 'zh' {
  if (saved === 'en' || saved === 'ja' || saved === 'zh') return saved;
  for (let i = 0; i < languages.length; i++) {
    const m = /^(en|ja|zh)(-|_|$)/i.exec(String(languages[i]));
    if (m) return m[1]!.toLowerCase() as 'en' | 'ja' | 'zh';
  }
  return 'en';
}

/** localStorage key of the visitor's language choice (written by the language switch). */
export const LOCALE_STORAGE_KEY = 'cl-lang';
