'use client';

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/**
 * A box whose content may be wider than it (it scrolls sideways). Only while the content is wider
 * is it a named region with a tab stop, so a keyboard user can reach it and scroll it with the
 * arrow keys (WCAG 2.1.1); a box that fits stays out of the tab order.
 */
export function ScrollBox({
  className,
  labelledBy,
  children,
}: {
  className: string;
  /** Id of the visible title that names the region. */
  labelledBy: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [wider, setWider] = useState(false);
  // after every render (the content's width is set while rendering) and on every resize
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setWider(el.scrollWidth > el.clientWidth);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    for (const c of el.children) ro.observe(c);
    return () => ro.disconnect();
  });
  return (
    <div
      ref={ref}
      className={className}
      {...(wider ? { tabIndex: 0, role: 'region', 'aria-labelledby': labelledBy } : {})}
    >
      {children}
    </div>
  );
}
