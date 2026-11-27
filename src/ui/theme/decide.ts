export type ThemeChoice = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

/** localStorage key of the visitor's theme choice. */
export const THEME_STORAGE_KEY = 'cl-theme';

/**
 * The theme of the first frame. Priority: `?theme=` in the URL, then the remembered choice, then
 * the system setting. The layout serializes this very function into an inline script in <head>,
 * so it must stay self-contained: no imports, no outside names, plain syntax.
 */
export function decideTheme(
  query: unknown,
  stored: unknown,
  systemDark: boolean,
): { choice: ThemeChoice; theme: Theme } {
  const valid = (v: unknown) => v === 'system' || v === 'light' || v === 'dark';
  const choice = (valid(query) ? query : valid(stored) ? stored : 'system') as ThemeChoice;
  return { choice, theme: choice === 'system' ? (systemDark ? 'dark' : 'light') : choice };
}

/** The inline script: reads the inputs, runs `decideTheme` and writes the result on <html>
 * before anything is painted. Any failure leaves the light default. */
export const THEME_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,s=null;try{s=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)})}catch(e){}var q=new URLSearchParams(location.search).get('theme');var r=(${decideTheme.toString()})(q,s,!!(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches));d.setAttribute('data-theme',r.theme);d.setAttribute('data-theme-choice',r.choice)}catch(e){}})();`;
