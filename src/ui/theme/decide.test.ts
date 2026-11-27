import { describe, expect, it } from 'vitest';
import { decideTheme, THEME_BOOT_SCRIPT } from './decide';

describe('decideTheme: ?theme= > remembered choice > system setting', () => {
  it('follows the system when nothing is chosen', () => {
    expect(decideTheme(null, null, true)).toEqual({ choice: 'system', theme: 'dark' });
    expect(decideTheme(null, null, false)).toEqual({ choice: 'system', theme: 'light' });
  });
  it('a remembered choice wins over the system', () => {
    expect(decideTheme(null, 'light', true)).toEqual({ choice: 'light', theme: 'light' });
    expect(decideTheme(null, 'dark', false)).toEqual({ choice: 'dark', theme: 'dark' });
    expect(decideTheme(null, 'system', true)).toEqual({ choice: 'system', theme: 'dark' });
  });
  it('the query wins over everything', () => {
    expect(decideTheme('dark', 'light', false)).toEqual({ choice: 'dark', theme: 'dark' });
    expect(decideTheme('light', 'dark', true)).toEqual({ choice: 'light', theme: 'light' });
  });
  it('ignores values that are not a choice', () => {
    expect(decideTheme('neon', 'sepia', true)).toEqual({ choice: 'system', theme: 'dark' });
    expect(decideTheme('', 'DARK', false)).toEqual({ choice: 'system', theme: 'light' });
    expect(decideTheme(undefined, 1, false).theme).toBe('light');
  });
});

describe('the inline script is this very function', () => {
  it('embeds decideTheme and writes both attributes on <html>', () => {
    expect(THEME_BOOT_SCRIPT).toContain(decideTheme.toString());
    expect(THEME_BOOT_SCRIPT).toContain("setAttribute('data-theme'");
    expect(THEME_BOOT_SCRIPT).toContain('"cl-theme"');
  });
  it('runs on its own: stored dark, system light -> dark', () => {
    const attrs: Record<string, string> = {};
    const env = {
      document: { documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) } },
      localStorage: { getItem: () => 'dark' },
      location: { search: '' },
      window: { matchMedia: () => ({ matches: false }) },
      matchMedia: () => ({ matches: false }),
      URLSearchParams,
    };
    new Function(...Object.keys(env), THEME_BOOT_SCRIPT)(...Object.values(env));
    expect(attrs).toEqual({ 'data-theme': 'dark', 'data-theme-choice': 'dark' });
  });
});
