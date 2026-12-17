'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { PUBLISHED_SEED } from '../../pipeline/published.ts';
import { Panel } from '../components/Panel';
import { ScrollBox } from '../components/ScrollBox';
import { Pending } from '../components/Skeleton';
import { StatusMark } from '../components/icons';
import { LAYERS } from '../data/protocol';
import { useData, type DataState } from '../data/store';

/** The three layer fingerprints computed in this browser, against the committed values. */
export function HashPanel() {
  const checks = useData((s) => s.checks);
  const timing = useData((s) => s.timing);
  const failed = useData((s) => s.status === 'error' || s.verify === 'failed');
  const shown = useData((s) => s.status === 'ready');
  return <HashView checks={checks} timing={timing} failed={failed} shown={shown} />;
}

/** The panel itself, from the data it shows (tested on its own). */
export function HashView({
  checks,
  timing,
  failed,
  shown = false,
}: {
  checks: DataState['checks'];
  timing: DataState['timing'];
  failed: boolean;
  /** The data is on screen and its fingerprints are being computed (Step 55a). */
  shown?: boolean;
}) {
  const t = useTranslations('hashes');
  const format = useFormatter();
  const allMatch = checks?.every((c) => c.match) ?? false;
  return (
    <Panel
      id="hashes"
      title={t('title')}
      caption={t.rich('caption', {
        seed: PUBLISHED_SEED,
        nw: (chunks) => <span className="cl-nowrap">{chunks}</span>,
      })}
    >
      {/* below 384 px the table (at least 320 px) scrolls sideways in its box, then a tab stop */}
      <ScrollBox className="cl-table-wrap" labelledBy="hashes-title">
        <table className="cl-table cl-table--hashes" data-testid="hashes">
          <thead>
            <tr>
              <th scope="col">{t('layer')}</th>
              <th scope="col">{t('computed')}</th>
              <th scope="col">{t('status')}</th>
            </tr>
          </thead>
          <tbody>
            {LAYERS.map((layer) => {
              const c = checks?.find((x) => x.layer === layer);
              return (
                <tr key={layer} data-layer={layer}>
                  <th scope="row">{t(layer)}</th>
                  <td>
                    {c ? (
                      <code
                        className="cl-hash"
                        data-testid={`hash-${layer}`}
                        title={`${t('expected')}: ${c.expected}`}
                      >
                        {c.actual}
                      </code>
                    ) : (
                      <Pending width="20ch" failed={failed} />
                    )}
                  </td>
                  <td>
                    {c ? (
                      <span
                        className={`cl-status ${c.match ? 'cl-status--good' : 'cl-status--bad'}`}
                        data-testid={`hash-status-${layer}`}
                        data-match={c.match}
                      >
                        <StatusMark ok={c.match} />
                        {c.match ? t('reproduced') : t('mismatch')}
                      </span>
                    ) : shown && !failed ? (
                      <span data-testid={`hash-checking-${layer}`}>{t('checking')}</span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollBox>
      {checks && !allMatch ? (
        <p className="cl-alert" role="alert" data-testid="hash-mismatch">
          {t('mismatchNote')}
        </p>
      ) : null}
      {/* the line is there before the timing, so the panel keeps its height when it arrives */}
      <p className="cl-panel__cap" style={{ marginTop: 'var(--cl-space-3)' }}>
        {timing ? (
          t('timing', {
            seconds: format.number(timing.total / 1000, {
              maximumFractionDigits: 1,
              minimumFractionDigits: 1,
            }),
          })
        ) : (
          <Pending width="12ch" failed={failed} />
        )}
      </p>
    </Panel>
  );
}
