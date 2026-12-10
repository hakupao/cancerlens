import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { PAGE_MESSAGES, pickMessages, type ScopedPage } from '@/i18n/scopes';

/** A page's own dictionary provider: the parts of the dictionary the page reads (D49,
 * `src/i18n/scopes.ts`). */
export async function Scoped({ page, children }: { page: ScopedPage; children: ReactNode }) {
  const messages = (await getMessages()) as Record<string, unknown>;
  return (
    <NextIntlClientProvider messages={pickMessages(messages, PAGE_MESSAGES[page]) as never}>
      {children}
    </NextIntlClientProvider>
  );
}
