'use client';

/**
 * The Charts page: the chart builder (source, dimensions, metric, form; default: the current
 * group by arm and best overall response), then two examples, an age histogram and enrolment by
 * month. Every tile can be added to the dashboard. The builder reads its state from the address
 * on the client only (`useSearchParams` under Suspense): the exported page shows a placeholder,
 * never the default chart first.
 */
import { useTranslations } from 'next-intl';
import { Suspense } from 'react';
import { AddToDashboard } from '../builder/AddToDashboard';
import { BuilderPlaceholder, ChartBuilder } from '../builder/ChartBuilder';
import { useDashboardSync } from '../builder/store';
import { useData } from '../data/store';
import { useViews, type Body } from '../views/registry';
import { ViewTile } from '../views/ViewTile';
import { GroupNotice } from '../group/GroupNotice';
import { PageHead } from './PageHead';
import { AGE_BINS, ENROLMENT } from './requests';

/** The bin width of the first dimension of a request, or null. */
function binWidth(b: Body): number | null {
  const d = Array.isArray(b['by']) ? (b['by'] as { bins?: { width?: unknown } }[])[0] : undefined;
  return typeof d?.bins?.width === 'number' ? d.bins.width : null;
}

/** "Add to dashboard" for a fixed tile: its original request, unless the Inspector edited it. */
function AddFixed({ id, body, form }: { id: string; body: Body; form: 'histogram' | 'line' }) {
  const edited = useViews((s) => s.edits[id] !== undefined);
  const ready = useData((s) => s.prepared !== null);
  return (
    <AddToDashboard
      body={body}
      draw={{ form, orientation: 'v' }}
      block={!ready ? 'loading' : edited ? 'edited' : null}
    />
  );
}

export function ChartsPage() {
  const t = useTranslations('views');
  useDashboardSync(false);
  return (
    <>
      <PageHead pageKey="charts" />
      <GroupNotice />
      <div className="cl-stack">
        <Suspense fallback={<BuilderPlaceholder />}>
          <ChartBuilder />
        </Suspense>
        <div className="cl-pair">
          <ViewTile
            id="charts-age"
            page="charts"
            kind="aggregate"
            dest="charts"
            title={t('age.title')}
            caption={(b) => {
              const w = binWidth(b);
              return w === null ? t('age.captionAny') : t('age.caption', { width: w });
            }}
            method={t('age.method')}
            original={AGE_BINS}
            draw={{ form: 'histogram' }}
            actions={<AddFixed id="charts-age" body={AGE_BINS} form="histogram" />}
            switchInHead
            height={280}
          />
          <ViewTile
            id="charts-enrolment"
            page="charts"
            kind="aggregate"
            dest="charts"
            title={t('enrolment.title')}
            caption={t('enrolment.caption')}
            method={t('enrolment.method')}
            original={ENROLMENT}
            draw={{ form: 'line' }}
            actions={<AddFixed id="charts-enrolment" body={ENROLMENT} form="line" />}
            switchInHead
            height={280}
          />
        </div>
      </div>
    </>
  );
}
