'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';

/** The sections in the page's order: the anchor (`#analysis-…`, each section's h2) and the
 * label's key under `analysis` (sections 5–7 have long headings; the strip names them shortly). */
const TOC: readonly (readonly [string, string])[] = [
  ['population', 'sections.population'],
  ['tte', 'sections.tte'],
  ['resp', 'sections.response'],
  ['safety', 'sections.safety'],
  ['further', 'toc.further'],
  ['genomics', 'toc.genomics'],
  ['maturity', 'toc.maturity'],
];

/**
 * The analysis page's contents (Step 59): one link per section heading, held under the shell
 * while the page scrolls. Plain links, in the exported HTML, outside the page's Suspense: they
 * work before the page's code has run (the address takes the anchor; the page scrolls to it once
 * its sections are there, `Analysis` on mount).
 *
 * The section in view is marked by the browser itself (CSS `scroll-target-group` and
 * `:target-current`, no script), and the sections before it fill the strip's rule up to it: how
 * far into the page the reader is. A browser without these marks shows the links unmarked.
 */
export function AnalysisToc() {
  const t = useTranslations('analysis');
  const list = useRef<HTMLOListElement>(null);
  // a narrow strip scrolls sideways: when the page's scroll ends, the marked link is brought to
  // the middle of the strip (the strip only, never the page)
  useEffect(() => {
    const show = () => {
      const ol = list.current;
      if (!ol || ol.scrollWidth <= ol.clientWidth) return;
      let a: HTMLAnchorElement | undefined;
      try {
        a = [...ol.querySelectorAll('a')].find((x) => x.matches(':target-current'));
      } catch {
        return; // a browser without the mark
      }
      if (!a) return;
      const r = a.getBoundingClientRect();
      const box = ol.getBoundingClientRect();
      // clear of the strip's faded right edge (32 px)
      if (r.left < box.left || r.right > box.right - 32)
        ol.scrollTo({ left: ol.scrollLeft + r.left - box.left - (box.width - r.width) / 2 });
    };
    // the mark follows the scroll a frame later: read it the frame after that
    const later = () => requestAnimationFrame(() => requestAnimationFrame(show));
    window.addEventListener('scrollend', later);
    return () => window.removeEventListener('scrollend', later);
  }, []);
  return (
    <nav className="cl-toc" aria-label={t('toc.label')} data-testid="analysis-toc">
      {/* what a link or Tab scrolls to clears the shell and the strip (globals.css: the shell
          only), on this page alone. Not `html:has(.cl-toc)` in the style sheet: matching it
          while the page is drawn put 26 ms on the mobile Lighthouse LCP (measured, Step 59). */}
      <style>{'html{scroll-padding-top:calc(var(--cl-shell-h) + 48px)}'}</style>
      <span className="cl-toc__label" aria-hidden="true">
        {t('toc.label')}
      </span>
      <ol className="cl-toc__list" ref={list}>
        {TOC.map(([id, key]) => (
          <li key={id}>
            <a href={`#analysis-${id}`}>{t(key)}</a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
