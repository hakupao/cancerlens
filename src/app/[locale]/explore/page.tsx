import { setRequestLocale } from 'next-intl/server';
import { Scoped } from '../scoped';
import { ExplorePage } from '@/ui/explore/ExplorePage';
import { pageMetadata } from '../metadata';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return pageMetadata((await params).locale, 'explore');
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <Scoped page="explore">
      <ExplorePage />
    </Scoped>
  );
}
