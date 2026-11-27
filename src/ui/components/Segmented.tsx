import type { ReactNode } from 'react';

/** Segmented control frame. Its items are links (aria-current) or toggle buttons (aria-pressed). */
export function Segmented({
  label,
  as = 'div',
  children,
}: {
  label: string;
  as?: 'div' | 'nav';
  children: ReactNode;
}) {
  if (as === 'nav')
    return (
      <nav className="cl-seg" aria-label={label}>
        {children}
      </nav>
    );
  return (
    <div className="cl-seg" role="group" aria-label={label}>
      {children}
    </div>
  );
}
