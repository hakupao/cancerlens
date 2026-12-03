import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { pageMessages, type ScopedPage } from '@/i18n/scopes';

/** A page's own dictionary provider: the shared namespaces plus the ones only this page uses
 * (D49, `src/i18n/scopes.ts`). */
export async function Scoped({ page, children }: { page: ScopedPage; children: ReactNode }) {
  const messages = (await getMessages()) as Record<string, unknown>;
  return (
    <NextIntlClientProvider messages={pageMessages(messages, page) as never}>
      {children}
    </NextIntlClientProvider>
  );
}
