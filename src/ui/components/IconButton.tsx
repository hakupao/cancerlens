import { forwardRef, type ButtonHTMLAttributes } from 'react';

/** A 28 × 28 icon button. `label` is its accessible name (and native hint). */
export const IconButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { label: string }
>(function IconButton({ label, children, ...rest }, ref) {
  return (
    <button ref={ref} type="button" className="cl-icon-btn" aria-label={label} {...rest}>
      {children}
    </button>
  );
});
