'use client';

/**
 * The Analysis page, default state: the primary endpoint PFS as Kaplan-Meier curves (with a
 * switch to OS) beside the stratified comparison, the subgroup forest plot, best overall
 * response, and subsequent therapy at the end.
 */
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { useViews, type Body } from '../views/registry';
import { ViewTile } from '../views/ViewTile';
import { PageHead } from './PageHead';
import { FOREST, kmRequest, RESPONSE, SUBSEQUENT, tteRequest, type Endpoint } from './requests';

export function AnalysisPage() {
  const t = useTranslations('views');
  const tc = useTranslations('chart');
  const [param, setParam] = useState<Endpoint>('PFS');
  const [band, setBand] = useState(false);
  const kmBody = useMemo(() => kmRequest(param), [param]);
  const tteBody = useMemo(() => tteRequest(param), [param]);
  const [allLevels, setAllLevels] = useState(false);
  const setOriginal = useViews((s) => s.setOriginal);
  const choose = (p: Endpoint) => {
    setParam(p);
    setOriginal('analysis-km', kmRequest(p));
    setOriginal('analysis-tte', tteRequest(p));
  };
  /** The texts follow the request's own endpoint (an edit may change it). */
  const ep = (b: Body) => (b['param'] === 'PFS' ? 'pfs' : b['param'] === 'OS' ? 'os' : 'other');
  const pname = (b: Body) => String(b['param'] ?? '');
  const strat = (b: Body) => tc(b['stratified'] === true ? 'stratified' : 'unstratified');
  const endpoint = (
    <div className="cl-seg" role="group" aria-label={tc('endpoint')} data-testid="endpoint">
      {(['PFS', 'OS'] as const).map((p) => (
        <button
          key={p}
          type="button"
          aria-pressed={param === p}
          title={t(`km.${p === 'PFS' ? 'pfs' : 'os'}.title`)}
          onClick={() => choose(p)}
        >
          {p}
        </button>
      ))}
    </div>
  );
  return (
    <>
      <PageHead pageKey="analysis" />
      <div className="cl-stack">
        <div className="cl-deck">
          <ViewTile
            id="analysis-km"
            page="analysis"
            kind="km"
            dest="analysis"
            title={(b) => t(`km.${ep(b)}.title`, { param: pname(b) })}
            caption={(b) => t(`km.${ep(b)}.caption`, { param: pname(b) })}
            method={(b) => t(`km.${ep(b)}.method`, { param: pname(b) })}
            original={kmBody}
            draw={{ band }}
            height={360}
            reserve={{ wide: 490, mid: 490, narrow: 490 }}
            controls={
              <>
                {endpoint}
                <label className="cl-check">
                  <input
                    type="checkbox"
                    checked={band}
                    onChange={(e) => setBand(e.target.checked)}
                  />
                  {tc('km.band')}
                </label>
              </>
            }
          />
          <ViewTile
            id="analysis-tte"
            page="analysis"
            kind="tte"
            dest="analysis"
            title={(b) => t(`tte.${ep(b)}.title`, { param: pname(b) })}
            caption={(b) => t(`tte.${ep(b)}.caption`, { param: pname(b) })}
            method={(b) =>
              tc('twoSentences', { a: t(`tte.${ep(b)}.method`, { param: pname(b) }), b: strat(b) })
            }
            original={tteBody}
            height={300}
            reserve={{ wide: 407, mid: 364, narrow: 476 }}
          />
        </div>
        <div className="cl-deck">
          <ViewTile
            id="analysis-forest"
            page="analysis"
            kind="forest"
            dest="analysis"
            title={(b) => t('forest.title', { param: pname(b) })}
            caption={(b) =>
              tc('twoSentences', {
                a: t('forest.caption'),
                b: t('forest.unstratified', { param: pname(b) }),
              })
            }
            method={(b) =>
              t('forest.method', {
                n: Array.isArray(b['subgroups']) ? b['subgroups'].length : 0,
                param: pname(b),
              })
            }
            original={FOREST}
            draw={{ hideEmpty: !allLevels }}
            reserve={{ wide: 1140, mid: 1119, narrow: 1119 }}
            controls={
              <label className="cl-check">
                <input
                  type="checkbox"
                  checked={allLevels}
                  onChange={(e) => setAllLevels(e.target.checked)}
                />
                {tc('forest.showEmpty')}
              </label>
            }
          />
          <ViewTile
            id="analysis-response"
            page="analysis"
            kind="response"
            dest="analysis"
            title={t('response.title')}
            caption={t('response.caption')}
            method={t('response.method')}
            original={RESPONSE}
            height={140}
            reserve={{ wide: 746, mid: 658, narrow: 771 }}
          />
        </div>
        <ViewTile
          id="analysis-flow"
          page="analysis"
          kind="flow"
          dest="analysis"
          title={t('flow.title')}
          caption={t('flow.caption')}
          method={t('flow.method')}
          original={SUBSEQUENT}
          height={420}
        />
      </div>
    </>
  );
}
