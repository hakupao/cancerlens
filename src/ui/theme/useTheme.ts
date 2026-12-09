'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { decideTheme, THEME_STORAGE_KEY, type ThemeChoice } from './decide';

/**
 * The theme choice lives on <html data-theme-choice> (written before the first paint by the
 * inline script) and in localStorage. This hook reads it back and changes it.
 */
const root = () => document.documentElement;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const systemDark = () => !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;

/** The choice last seen on <html>, to put back after a re-render dropped it. */
let lastChoice: ThemeChoice | null = null;

function apply(choice: ThemeChoice) {
  lastChoice = choice;
  const { theme } = decideTheme(null, choice, systemDark());
  root().setAttribute('data-theme', theme);
  root().setAttribute('data-theme-choice', choice);
  notify();
}

/** Counts the switches: only the latest one takes `data-theme-switching` away (a second click
 * during the cross-fade must not end the first one's quiet early, nor the first end the second's). */
let switches = 0;

/**
 * A theme switch changes the whole page at once (D72 M-1): `data-theme-switching` stops every
 * transition while the colours change, so nothing lags a frame behind. Where the browser has view
 * transitions and the reader allows motion, the old and new pages cross-fade (160 ms,
 * `--cl-motion-fast`); otherwise the switch is instant.
 */
function switchTheme(change: () => void) {
  const html = root();
  const mine = ++switches;
  html.setAttribute('data-theme-switching', '');
  const done = () => {
    if (mine === switches) html.removeAttribute('data-theme-switching');
  };
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { finished: Promise<void> };
  };
  if (!still && typeof doc.startViewTransition === 'function') {
    let finished: Promise<void> | null = null;
    try {
      finished = doc.startViewTransition(change).finished;
    } catch {
      // the transition could not start: switch without it
      change();
    } finally {
      // a transition that could not start (or threw) still ends the quiet
      if (finished) finished.then(done, done);
      else requestAnimationFrame(() => requestAnimationFrame(done));
    }
    return;
  }
  change();
  // the new colours are painted without transitions, then transitions work again
  requestAnimationFrame(() => requestAnimationFrame(done));
}

const read = (): ThemeChoice => {
  const c = root().getAttribute('data-theme-choice');
  return c === 'light' || c === 'dark' ? c : 'system';
};

export function useTheme(): { choice: ThemeChoice | null; setChoice: (c: ThemeChoice) => void } {
  const choice = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
    () => null,
  );
  // Follow the system setting while the choice is "system".
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return;
    const onChange = () => {
      if (read() === 'system') apply('system');
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  const setChoice = useCallback((c: ThemeChoice) => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, c);
    } catch {
      // storage unavailable: the choice lasts for this page load
    }
    switchTheme(() => apply(c));
  }, []);
  return { choice, setChoice };
}

/** Put the theme back on <html> if a re-render of the root layout dropped it (a language switch
 * re-renders <html>). Call from a layout effect, so it happens before the next paint. */
export function restoreTheme(): void {
  if (root().hasAttribute('data-theme')) {
    lastChoice = read();
    return;
  }
  if (lastChoice) return apply(lastChoice);
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    stored = null;
  }
  const { choice } = decideTheme(null, stored, systemDark());
  apply(choice);
}
