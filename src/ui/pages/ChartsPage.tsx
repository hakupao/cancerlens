'use client';

/**
 * The Charts page, default state: the current group by arm and best overall response (with a
 * form switch), an age histogram and enrolment by month: the three basic forms of an
 * aggregation (categories, number bins, date periods).
 */
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { AggForm, Orientation } from '../charts/build/aggregate';
import { ViewTile } from '../views/ViewTile';
import { PageHead } from './PageHead';
import { AGE_BINS, ARM_BY_BOR, ENROLMENT } from './requests';
import type { Body } from '../views/registry';

/** The bin width of the first dimension of a request, or null. */
function binWidth(b: Body): number | null {
  const d = Array.isArray(b['by']) ? (b['by'] as { bins?: { width?: unknown } }[])[0] : undefined;
  return typeof d?.bins?.width === 'number' ? d.bins.width : null;
}

const FORMS: AggForm[] = ['grouped', 'stacked', 'stacked100', 'pie'];

export function ChartsPage() {
  const t = useTranslations('views');
  const tc = useTranslations('chart');
  const [form, setForm] = useState<AggForm>('grouped');
  const [orientation, setOrientation] = useState<Orientation>('v');
  const controls = (
    <>
      <div className="cl-seg" role="group" aria-label={tc('formLabel')} data-testid="form-switch">
        {FORMS.map((f) => (
          <button key={f} type="button" aria-pressed={form === f} onClick={() => setForm(f)}>
            {tc(`forms.${f}`)}
          </button>
        ))}
      </div>
      <div className="cl-seg" role="group" aria-label={tc('orientationLabel')}>
        {(['v', 'h'] as const).map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={orientation === o}
            disabled={form === 'pie'}
            onClick={() => setOrientation(o)}
          >
            {tc(`orientation.${o}`)}
          </button>
        ))}
      </div>
    </>
  );
  return (
    <>
      <PageHead pageKey="charts" />
      <div className="cl-stack">
        <ViewTile
          id="charts-arm-bor"
          page="charts"
          kind="aggregate"
          dest="charts"
          title={t('armBor.title')}
          caption={t('armBor.caption')}
          method={t('armBor.method')}
          original={ARM_BY_BOR}
          draw={{ form, orientation }}
          controls={controls}
          height={340}
          reserve={{ wide: 385, mid: 410, narrow: 435 }}
        />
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
            height={280}
          />
        </div>
      </div>
    </>
  );
}
