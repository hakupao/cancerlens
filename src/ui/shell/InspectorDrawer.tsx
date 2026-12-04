'use client';

import { useTranslations } from 'next-intl';
import { lazy, Suspense, useEffect, useRef, type PointerEvent } from 'react';
import { usePathname } from '../../i18n/navigation';
import { IconButton } from '../components/IconButton';
import { CloseIcon } from '../components/icons';
import {
  INSPECTOR_DEFAULT_SHARE,
  INSPECTOR_MAX_SHARE,
  INSPECTOR_MIN,
  useInspector,
} from './inspector';
import { pageOf } from './pages';
import { useViews, viewsOf } from '../views/registry';

/** The drawer's content is loaded when the drawer first opens. */
const InspectorContent = lazy(() =>
  import('../inspector/InspectorContent').then((m) => ({ default: m.InspectorContent })),
);

/** Drawer height in px for a stored value (null = default share), clamped to the limits. */
export function drawerHeight(stored: number | null, viewport: number): number {
  const max = Math.max(INSPECTOR_MIN, viewport * INSPECTOR_MAX_SHARE);
  const want = stored ?? viewport * INSPECTOR_DEFAULT_SHARE;
  return Math.round(Math.min(max, Math.max(INSPECTOR_MIN, want)));
}

/**
 * The Inspector drawer frame: docked at the bottom, full width, no scrim. Its content (request,
 * result, performance, lineage) is filled in by the views; here it only opens, closes and
 * resizes.
 */
export function InspectorDrawer({ height }: { height: number }) {
  const t = useTranslations();
  const open = useInspector((s) => s.open);
  const close = useInspector((s) => s.close);
  const setHeight = useInspector((s) => s.setHeight);
  const page = pageOf(usePathname()) ?? 'home';
  const region = useRef<HTMLElement>(null);
  const hasViews = useViews((s) => viewsOf(s, page).length > 0);

  // With views, focus goes to the active tab (InspectorContent); without, to the drawer.
  useEffect(() => {
    if (open && !hasViews) region.current?.focus();
  }, [open, hasViews]);

  if (!open) return null;

  const onGrip = (e: PointerEvent<HTMLDivElement>) => {
    const grip = e.currentTarget;
    grip.setPointerCapture(e.pointerId);
    const at = (ev: globalThis.PointerEvent) =>
      drawerHeight(window.innerHeight - ev.clientY, window.innerHeight);
    const move = (ev: globalThis.PointerEvent) => setHeight(at(ev));
    const end = (ev: globalThis.PointerEvent) => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', end);
      grip.removeEventListener('pointercancel', end);
      // Stored once, when the drag ends; a cancelled drag keeps the height it reached.
      if (ev.type === 'pointerup') setHeight(at(ev), true);
      else setHeight(useInspector.getState().height ?? at(ev), true);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  };

  return (
    <section
      id="cl-inspector"
      ref={region}
      className="cl-drawer"
      role="region"
      aria-label={t('inspector.label')}
      tabIndex={-1}
      style={{ height }}
      data-testid="inspector"
    >
      <div className="cl-drawer__grip" onPointerDown={onGrip} aria-hidden="true" />
      <div className="cl-drawer__bar">
        <h2 className="cl-drawer__title">
          {t('inspector.label')} · {t(`pages.${page}`)}
        </h2>
        <IconButton label={t('inspector.close')} onClick={close}>
          <CloseIcon />
        </IconButton>
      </div>
      <div className="cl-drawer__body">
        {/* one plain sentence first, for readers who do not need the rest (U6) */}
        <p className="cl-drawer__intro" data-testid="inspector-intro">
          {t('inspector.intro')}
        </p>
        {hasViews ? (
          <Suspense fallback={null}>
            <InspectorContent page={page} />
          </Suspense>
        ) : (
          <p>{t('inspector.empty')}</p>
        )}
      </div>
    </section>
  );
}
