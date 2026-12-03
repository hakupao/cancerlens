import { setRequestLocale } from 'next-intl/server';
import { Scoped } from '../scoped';
import { PipelinePage } from '@/ui/pipeline/PipelinePage';
import { pageMetadata } from '../metadata';
import { repoFacts } from './facts';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return pageMetadata((await params).locale, 'pipeline');
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <Scoped page="pipeline">
      <PipelinePage facts={repoFacts()} />
    </Scoped>
  );
}
