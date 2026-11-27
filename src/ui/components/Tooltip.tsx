'use client';

import { Tooltip as T } from 'radix-ui';
import type { ReactNode } from 'react';

/** A hover / focus hint. `children` must be one focusable element (it becomes the trigger).
 * Pass `open` / `onOpenChange` to control it. */
export function Tooltip({
  label,
  children,
  open,
  onOpenChange,
}: {
  label: ReactNode;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <T.Root open={open} onOpenChange={onOpenChange}>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content className="cl-tooltip" side="bottom" align="start" sideOffset={6}>
          {label}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}

export const TooltipProvider = T.Provider;
