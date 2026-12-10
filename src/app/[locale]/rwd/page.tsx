import { setRequestLocale } from 'next-intl/server';
import { Scoped } from '../scoped';
import { RwdOverviewPage } from '@/ui/rwd/RwdOverviewPage';
import { pageMetadata } from '../metadata';
import srcGolden from '../../../../spec/golden/rwd-src.json';
import cdmGolden from '../../../../spec/golden/rwd-cdm.json';
import anlGolden from '../../../../spec/golden/rwd-anl.json';

/** The committed fingerprints of the published cohort; the browser compares its own with them
 * (only on the cohort's pages, F1). */
const EXPECTED = { src: srcGolden.sha256, cdm: cdmGolden.sha256, anl: anlGolden.sha256 };

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return pageMetadata((await params).locale, 'rwd');
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <Scoped page="rwd">
      <RwdOverviewPage expected={EXPECTED} />
    </Scoped>
  );
}
