import { setRequestLocale } from 'next-intl/server';
import { Scoped } from '../scoped';
import { ChartsPage } from '@/ui/pages/ChartsPage';
import { pageMetadata } from '../metadata';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return pageMetadata((await params).locale, 'charts');
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <Scoped page="charts">
      <ChartsPage />
    </Scoped>
  );
}
