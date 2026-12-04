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
  side = 'bottom',
}: {
  label: ReactNode;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  side?: 'top' | 'bottom';
}) {
  return (
    <T.Root open={open} onOpenChange={onOpenChange}>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content className="cl-tooltip" side={side} align="start" sideOffset={6}>
          {label}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}

export const TooltipProvider = T.Provider;
