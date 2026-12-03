import { setRequestLocale } from 'next-intl/server';
import { Scoped } from '../scoped';
import { AnalysisPage } from '@/ui/pages/AnalysisPage';
import { pageMetadata } from '../metadata';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return pageMetadata((await params).locale, 'analysis');
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <Scoped page="analysis">
      <AnalysisPage />
    </Scoped>
  );
}
