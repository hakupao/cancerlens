/** Stroke icons on a 16-unit grid; colour comes from CSS (currentColor or a class). */
export const InspectorIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M5 2.5H3.5v11H5M11 2.5h1.5v11H11" />
    <path d="M6.5 8h3" />
  </svg>
);
export const ArrowIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M3 8h9M9 4.5 12.5 8 9 11.5" />
  </svg>
);
export const CloseIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M4 4l8 8M12 4l-8 8" />
  </svg>
);
export const ToolsIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
  </svg>
);
/** A filled square with a tick (ok) or a cross (not ok); fill set by the caller's class. */
export const StatusMark = ({ ok, className }: { ok: boolean; className?: string }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <rect width="16" height="16" rx="2" className={className} />
    {ok ? (
      <path d="M4.5 8.2 7 10.6l4.6-5" className="cl-conformance__tick" />
    ) : (
      <path d="M5 5l6 6M11 5l-6 6" className="cl-conformance__tick" />
    )}
  </svg>
);
export const InfoIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="6" />
    <path d="M8 7.2v4M8 4.9v.2" />
  </svg>
);
/** The "opens in" arrow of a panel's destination link. */
export const DestIcon = () => (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    <path d="M3.5 8.5 8.5 3.5M4.5 3.5h4v4" />
  </svg>
);
