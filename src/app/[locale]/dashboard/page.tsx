import { setRequestLocale } from 'next-intl/server';
import { PlaceholderPage } from '@/ui';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <PlaceholderPage pageKey="dashboard" />;
}
