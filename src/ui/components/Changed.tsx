import { useState, type ReactNode } from 'react';

/**
 * Its content in a span that is underlaid for a moment each time `value` changes after it first
 * had one (D72 M-6): the span is keyed by the number of changes, so it mounts again and its CSS
 * highlight (`.cl-changed`, `--cl-motion-flash`) runs once per change, never on the first load.
 */
export function Changed({ value, children }: { value: unknown; children: ReactNode }) {
  const [seen, setSeen] = useState<{ value: unknown; key: number } | null>(null);
  let key = seen?.key ?? 0;
  if (value !== undefined && value !== null && (seen === null || seen.value !== value)) {
    key = seen === null ? 0 : seen.key + 1;
    setSeen({ value, key });
  }
  return (
    <span key={key} className={key > 0 ? 'cl-changed' : undefined}>
      {children}
    </span>
  );
}
