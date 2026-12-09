'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, usePathname, useRouter } from '../../i18n/navigation';
import { PAGES, pageOf, type PageKey } from './pages';

/** Pages whose code is large and only needed there: not fetched with the page that links to
 * them, only when the reader shows the intent to go (pointer over the link, focus, touch). The
 * overview is one since it computes its key results in the page (Step 19a); the pipeline page
 * since it carries the specifications (Step 19b). That is every module. */
export const ON_INTENT = /^(home|data|explore|charts|analysis|dashboard|pipeline)$/;
/** A navigation still not done after this long is taken as not happening. */
const PENDING_MS = 15_000;

/** The seven modules as a horizontal tab row; the current one carries aria-current="page". A
 * click on another module marks it at once (data-pending) until that page is there. */
export function ModuleNav() {
  const t = useTranslations();
  const current = pageOf(usePathname());
  const router = useRouter();
  const [pending, setPending] = useState<{ key: PageKey; from: PageKey | null } | null>(null);
  // the page changed (to the one asked for, or another): no longer pending
  if (pending && pending.from !== current) setPending(null);
  // a navigation that did not happen (cancelled, the page put away and shown again): not
  // pending either
  useEffect(() => {
    if (!pending) return;
    const drop = () => setPending(null);
    const id = window.setTimeout(drop, PENDING_MS);
    window.addEventListener('pageshow', drop);
    window.addEventListener('popstate', drop);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('pageshow', drop);
      window.removeEventListener('popstate', drop);
    };
  }, [pending]);
  // a row wider than the screen (a phone) shows the current module in its middle, on load and
  // after each navigation: the row scrolls, the page does not (and nothing moves: no animation)
  // (again once the fonts are there, which changes the names' widths, and after a resize or a
  // turn of the phone). The exported HTML shows the row from its start until this runs.
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const centre = () => {
      const el = row.current;
      const on = el?.querySelector<HTMLElement>('[aria-current="page"]');
      if (!el || !on || el.scrollWidth <= el.clientWidth) return;
      el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
    };
    centre();
    let alive = true;
    void document.fonts?.ready.then(() => alive && centre());
    let timer = 0;
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(centre, 150);
    };
    window.addEventListener('resize', later);
    window.addEventListener('orientationchange', later);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      window.removeEventListener('resize', later);
      window.removeEventListener('orientationchange', later);
    };
  }, [current]);
  return (
    <nav className="cl-modules" aria-label={t('shell.navLabel')}>
      <div className="cl-modules__row" ref={row} data-testid="module-row">
        {PAGES.map((p) => {
          const later = ON_INTENT.test(p.key);
          const intent = later ? () => router.prefetch(p.path) : undefined;
          return (
            <Link
              key={p.key}
              href={p.path}
              aria-current={p.key === current ? 'page' : undefined}
              prefetch={later ? false : undefined}
              onPointerEnter={intent}
              onFocus={intent}
              onTouchStart={intent}
              onClick={(e) => {
                // a new tab or window (a modifier, another button) leaves this page where it is
                const elsewhere =
                  e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0;
                if (p.key !== current && !elsewhere && !e.defaultPrevented)
                  setPending({ key: p.key, from: current });
              }}
              data-pending={pending?.key === p.key ? 'true' : undefined}
            >
              {t(`pages.${p.key}`)}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
