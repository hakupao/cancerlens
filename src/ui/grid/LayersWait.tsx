'use client';

/**
 * What the data page shows in place of an SDTM or CDASH table, or of the subject panel's case
 * report, while those layers are on their way (Step 56b: they come on request, after ADaM): a
 * block of the grid's height, or the failure with a button to ask again (or to reload the page,
 * once the worker has ended and asking again cannot work).
 */
import { useTranslations } from 'next-intl';
import { requestLayers, useData } from '../data/store';
import { Failed, Loading } from '../timeline/load';

export function LayersWait({ failed, testId }: { failed: boolean; testId: string }) {
  const t = useTranslations('explore.count');
  const gone = useData((s) => s.layers.status === 'gone');
  return failed ? (
    <Failed
      onRetry={requestLayers}
      timedOut={gone}
      testId={`${testId}-failed`}
      message={t('failed')}
    />
  ) : (
    <Loading className="cl-tl cl-tl--loading" testId={`${testId}-loading`} text={t('loading')} />
  );
}
