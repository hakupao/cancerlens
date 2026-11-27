'use client';

import { useInspector } from '../shell/inspector';
import { useViews, type InspectorTab } from './registry';

/** Open the Inspector on one view (and one tab). Focus returns to `opener` when it closes. */
export function inspectView(id: string, opener: HTMLElement | null, tab?: InspectorTab): void {
  const v = useViews.getState();
  v.select(id);
  if (tab) v.setTab(tab);
  const s = useInspector.getState();
  if (!s.open) s.toggle(opener);
  else s.focusTabs();
}
