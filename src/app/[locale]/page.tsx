import { setRequestLocale } from 'next-intl/server';
import { Scoped } from './scoped';
import { HomePage } from '@/ui/home/HomePage';
import { pageMetadata } from './metadata';
import { RwdEntry } from './rwd-entry';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return pageMetadata((await params).locale, 'home');
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <Scoped page="home">
      <HomePage entry={<RwdEntry />} />
    </Scoped>
  );
}
