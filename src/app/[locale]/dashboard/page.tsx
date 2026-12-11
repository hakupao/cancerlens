import { setRequestLocale } from 'next-intl/server';
import { Scoped } from '../scoped';
import { DashboardPage } from '@/ui/pages/DashboardPage';
import { pageMetadata } from '../metadata';
import srcGolden from '../../../../spec/golden/rwd-src.json';
import cdmGolden from '../../../../spec/golden/rwd-cdm.json';
import anlGolden from '../../../../spec/golden/rwd-anl.json';

/** The committed fingerprints of the published cohort, for the cohort's tiles (the browser compares
 * its own with them once a cohort tile starts the cohort's data, F1). */
const EXPECTED = { src: srcGolden.sha256, cdm: cdmGolden.sha256, anl: anlGolden.sha256 };

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return pageMetadata((await params).locale, 'dashboard');
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <Scoped page="dashboard">
      <DashboardPage expected={EXPECTED} />
    </Scoped>
  );
}
