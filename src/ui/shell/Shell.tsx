'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname } from '../../i18n/navigation';
import { PUBLISHED_SEED } from '../../pipeline/published.ts';
import { TooltipProvider } from '../components/Tooltip';
import { restoreGroupMark, startGroup, useGroup } from '../data/group';
import type { Hashes } from '../data/protocol';
import { startData } from '../data/store';
import { restoreTheme } from '../theme/useTheme';
import { DataStatus } from './DataStatus';
import { drawerHeight, InspectorDrawer } from './InspectorDrawer';
import { useInspector } from './inspector';
import { ModuleNav } from './ModuleNav';
import { Strip } from './Strip';

/** True while the visitor is typing: in a form field, an editable element, or a custom widget
 * that takes text (role textbox / combobox / searchbox). */
export const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ||
    el.closest(
      '[contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="searchbox"]',
    ) !== null);

/** Opens the inspector with `I` and closes it with `I` or Escape; ignored while typing. */
function useInspectorKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || typing(e.target)) return;
      const s = useInspector.getState();
      if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        s.toggle(document.activeElement instanceof HTMLElement ? document.activeElement : null);
      } else if (e.key === 'Escape' && s.open) {
        s.close();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Whether a page of this load has been shown already: the first one does not fade in. */
let shownOnce = false;

/**
 * After a navigation or a language switch (not on the first load), the page's content fades in
 * for 120 ms (D72 M-7): `data-entering` on <main> until its animation ends. A chart drawn during
 * the fade fades with the page, not on its own (CSS). Nothing under reduced motion.
 */
function useEnterFade(key: string) {
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = main.current;
    if (!el) return;
    if (!shownOnce) {
      shownOnce = true;
      return;
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const end = () => el.removeAttribute('data-entering');
    // its own animation only (those of the content bubble up too)
    const onEnd = (e: AnimationEvent) => {
      if (e.target === el) end();
    };
    el.setAttribute('data-entering', '');
    el.addEventListener('animationend', onEnd);
    const id = window.setTimeout(end, 1000);
    return () => {
      window.clearTimeout(id);
      el.removeEventListener('animationend', onEnd);
      end();
    };
  }, [key]);
  return main;
}

/** The viewport height, for the drawer size (0 before mount). */
function useViewportHeight() {
  const [h, setH] = useState(0);
  useEffect(() => {
    const on = () => setH(window.innerHeight);
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return h;
}

/**
 * The frame of every page: skip link, tool strip, module navigation, the page, the footer and
 * the inspector drawer. Mounting it starts the data worker and reads the stored group, once per
 * page load (both are module-level singletons, so a page or language switch reuses them).
 */
export function Shell({ expected, children }: { expected: Hashes; children: ReactNode }) {
  const t = useTranslations('common');
  useEffect(() => {
    startGroup();
    startData(expected);
    // A small console API for the current group (also used by the end-to-end tests).
    const { setGroup, resetGroup } = useGroup.getState();
    (window as unknown as { cancerlens?: unknown }).cancerlens = {
      group: {
        get: () => useGroup.getState().group,
        set: setGroup,
        reset: resetGroup,
      },
    };
  }, [expected]);
  const locale = useLocale();
  const pathname = usePathname();
  const mainRef = useEnterFade(`${locale}:${pathname}`);
  useLayoutEffect(restoreTheme, [locale]);
  useLayoutEffect(restoreGroupMark, [locale]);
  useInspectorKeys();
  const open = useInspector((s) => s.open);
  const stored = useInspector((s) => s.height);
  const viewport = useViewportHeight();
  const drawer = open && viewport > 0 ? drawerHeight(stored, viewport) : 0;

  return (
    <TooltipProvider delayDuration={300}>
      <a className="cl-skip" href="#main">
        {t('skipToContent')}
      </a>
      <header className="cl-shell">
        <Strip />
        <ModuleNav />
      </header>
      <main
        id="main"
        ref={mainRef}
        tabIndex={-1}
        className="cl-page"
        style={drawer ? { paddingBottom: drawer + 32 } : undefined}
      >
        <DataStatus />
        {children}
        <footer className="cl-foot">
          <span className="cl-hatch" aria-hidden="true" />
          <span>{t('footer', { seed: PUBLISHED_SEED })}</span>
          <span className="cl-foot-by">
            {t('builtBy', { name: 'Bojiang Zhang' })}
            {' · '}
            <a href="https://github.com/hakupao/cancerlens" rel="noopener">
              {t('sourceLink')}
            </a>
          </span>
        </footer>
      </main>
      {drawer ? <InspectorDrawer height={drawer} /> : null}
    </TooltipProvider>
  );
}
