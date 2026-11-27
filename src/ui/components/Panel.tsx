import type { ReactNode } from 'react';

/** A panel: title, optional caption, content. Flush on the page (no border, no shadow). */
export function Panel({
  title,
  caption,
  children,
  id,
}: {
  title: ReactNode;
  caption?: ReactNode;
  children?: ReactNode;
  id?: string;
}) {
  const headingId = id ? `${id}-title` : undefined;
  return (
    <section className="cl-panel" aria-labelledby={headingId}>
      <header className="cl-panel__head">
        <h2 className="cl-panel__title" id={headingId}>
          {title}
        </h2>
      </header>
      {caption ? <p className="cl-panel__cap">{caption}</p> : null}
      {children}
    </section>
  );
}
