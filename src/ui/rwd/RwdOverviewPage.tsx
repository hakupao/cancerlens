'use client';

/**
 * The real-world cohort's overview (`/{lang}/rwd/`, Step 44a; design §5.1): a note that the data
 * is observational and synthetic, the cohort in five figures, then rwOS by cancer with its
 * medians, the patients by cancer and by year of advanced diagnosis, and how complete the
 * records are (variables × cancers). Every number is computed in the browser from the cohort's
 * analysis datasets (`overview.ts`), for the cohort's own current group (`data/rwd-group.ts`).
 *
 * Mounting it starts the cohort worker (once per page load, `data/rwd-start.ts`), which also
 * gives the footer the cohort's fingerprints (F1). Every tile keeps its height from the first
 * paint (reserved heights measured on the drawn views), so nothing moves when the data arrives.
 */
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, type ReactNode } from 'react';
import { DataTable } from '../charts/DataTable';
import type { Ctx } from '../charts/build/types';
import { IconButton } from '../components/IconButton';
import { InfoIcon } from '../components/icons';
import { Panel } from '../components/Panel';
import { Tooltip } from '../components/Tooltip';
import { Pending } from '../components/Skeleton';
import { termEntries } from '../components/Term';
import { startRwdGroup } from '../data/rwd-group';
import type { RwdHashes } from '../data/rwd-protocol';
import { useRwdSelection } from '../data/rwd-select';
import { startRwd } from '../data/rwd-start';
import { useDashboardSync } from '../builder/store';
import { useRwd } from '../data/rwd-state';
import { PageHead } from '../pages/PageHead';
import { AddCohortView } from '../builder/AddToDashboard';
import { CANCERS, type RwdOverview } from '../../engine/analysis/rwd-overview.ts';
import { overviewOf } from './models';
import { cancerName, kpis, survivalTable, type RwdT } from './overviewBuild';
import { GroupLine } from './GroupLine';
import { OVERVIEW_VIEW, OverviewTile, useOverviewKit, type OverviewName } from './overviewTiles';

export function RwdOverviewPage({ expected }: { expected: RwdHashes }) {
  const tr = useTranslations('rwd');
  const t = tr as unknown as RwdT;
  useEffect(() => {
    startRwdGroup();
    startRwd(expected);
  }, [expected]);
  // "Add to dashboard" knows what the dashboard has (read only; another tab's change followed)
  useDashboardSync(false);
  const status = useRwd((s) => s.status);
  const anl = useRwd((s) => s.anl);
  // the cohort's current group (built on the cohort's search page); the Inspector shows it
  const selection = useRwdSelection();
  const group = selection?.group;
  const model = useMemo(
    () => (anl && selection && !selection.failed ? overviewOf(anl, selection) : null),
    [anl, selection],
  );
  const { ctx, labels } = useOverviewKit(t);
  const terms = useMemo(() => termEntries({ term: tr.raw('term') }), [tr]);
  // the data failed, or the engine refused the current group (`rwd-select.ts`)
  const failed = status === 'error' || !!selection?.failed;
  const population = selection
    ? selection.all
      ? t('population', { n: selection.base })
      : t('populationGroup', { n: selection.count, all: selection.base })
    : null;
  const common = {
    page: 'rwd' as const,
    level: 2 as const,
    population,
    group,
    cohort: true,
    terms,
  };
  const tile = (name: OverviewName) => (
    <OverviewTile
      name={name}
      t={t}
      model={model}
      ctx={ctx}
      labels={labels}
      failed={failed}
      common={{
        ...common,
        actions: <AddCohortView spec={{ dataset: 'rwd', view: OVERVIEW_VIEW[name], params: {} }} />,
      }}
    />
  );

  return (
    <>
      <PageHead pageKey="rwd" />
      <div className="cl-rwd">
        <Banner t={t} />
        <GroupLine selection={selection} link />
        <Kpis t={t} model={model} labels={labels} failed={failed} />
        <div className="cl-rwd__pair cl-rwd__pair--km">
          {tile('km')}
          <SurvivalPanel t={t} model={model} labels={labels} failed={failed} />
        </div>
        <div className="cl-rwd__pair">
          {tile('composition')}
          {tile('enrolment')}
        </div>
        {tile('completeness')}
      </div>
    </>
  );
}

/** The note at the top: observational, synthetic. */
function Banner({ t }: { t: RwdT }) {
  return (
    <aside className="cl-rwd-banner" aria-labelledby="rwd-banner-title" data-testid="rwd-banner">
      <span className="cl-rwd-banner__hatch" aria-hidden="true" />
      <div>
        <h2 className="cl-rwd-banner__title" id="rwd-banner-title">
          {t('banner.title')}
        </h2>
        <p className="cl-rwd-banner__text">{t('banner.text')}</p>
      </div>
    </aside>
  );
}

/** A share's room while the data is generated: the note's own text with a share of the same
 * width, not shown (so the note wraps as it will and nothing moves when the share arrives). */
const GHOST_PCT = '00.0%';
const ghost = (text: string) => (
  <span className="cl-rwd-kpi__ghost" aria-hidden="true">
    {text}
  </span>
);

/** The cohort in five figures. */
function Kpis({
  t,
  model,
  labels,
  failed,
}: {
  t: RwdT;
  model: RwdOverview | null;
  labels: Ctx['labels'];
  failed: boolean;
}) {
  const k = model ? kpis(model, t, { labels }) : null;
  const card = (
    id: string,
    label: string,
    value: string | undefined,
    note: ReactNode,
    method?: { how: string; text: string },
  ) => (
    <div className="cl-rwd-kpi" data-testid={`rwd-kpi-${id}`}>
      <dt className="cl-rwd-kpi__label">
        {label}
        {method ? (
          <>
            <Tooltip label={method.text}>
              <IconButton
                label={method.how}
                className="cl-icon-btn cl-rwd-kpi__how"
                aria-describedby={`rwd-kpi-${id}-how`}
                data-testid="rwd-kpi-method"
              >
                <InfoIcon />
              </IconButton>
            </Tooltip>
            <span className="cl-sr-only" id={`rwd-kpi-${id}-how`}>
              {method.text}
            </span>
          </>
        ) : null}
      </dt>
      <dd className="cl-rwd-kpi__value" data-testid="rwd-kpi-value">
        {value ?? <Pending width="5ch" failed={failed} />}
      </dd>
      <dd className="cl-rwd-kpi__note">{note}</dd>
    </div>
  );
  return (
    <section className="cl-rwd-kpis" aria-label={t('kpi.label')}>
      <dl className="cl-rwd-kpis__list">
        {card('patients', t('kpi.patients'), k?.patients, t('kpi.patientsNote'))}
        {card('cancers', t('kpi.cancers'), k?.cancers, t('kpi.cancersNote'))}
        {card('followup', t('kpi.followUp'), k?.followUp, t('kpi.followUpNote'), {
          how: t('kpi.followUpHow'),
          text: t('kpi.followUpMethod'),
        })}
        {card(
          'deaths',
          t('kpi.deaths'),
          k?.deaths,
          k
            ? t('kpi.deathsNote', { pct: k.deathsShare })
            : ghost(t('kpi.deathsNote', { pct: GHOST_PCT })),
        )}
        {card(
          'twolines',
          t('kpi.twoLines'),
          k?.twoLines,
          k
            ? t('kpi.twoLinesNote', { pct: k.twoLinesShare })
            : ghost(t('kpi.twoLinesNote', { pct: GHOST_PCT })),
        )}
      </dl>
    </section>
  );
}

/** The medians of rwOS, one row per cancer: a table from the first paint (skeletons in its
 * cells), so it keeps its height. */
function SurvivalPanel({
  t,
  model,
  labels,
  failed,
}: {
  t: RwdT;
  model: RwdOverview | null;
  labels: Ctx['labels'];
  failed: boolean;
}) {
  const table = model
    ? survivalTable(model, t, { labels })
    : {
        columns: [
          { label: t('survival.cancer'), numeric: false },
          { label: t('survival.patients'), numeric: true },
          { label: t('survival.deaths'), numeric: true },
          { label: t('survival.median'), numeric: true },
          { label: t('survival.interval'), numeric: true },
        ],
        rows: CANCERS.map((c) => ({ head: cancerName(t, c), cells: [] })),
      };
  return (
    <div className="cl-rwd-survival" data-testid="rwd-survival">
      <Panel id="rwd-survival" title={t('survival.title')} caption={t('survival.caption')}>
        {model ? (
          <DataTable table={table} caption={t('survival.title')} testId="rwd-survival-table" />
        ) : (
          <div className="cl-table-wrap cl-tile__table">
            <table className="cl-table">
              <thead>
                <tr>
                  {table.columns.map((c, i) => (
                    <th key={i} scope="col" className={c.numeric ? 'cl-num-cell' : undefined}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r) => (
                  <tr key={r.head}>
                    <th scope="row">{r.head}</th>
                    {table.columns.slice(1).map((_, j) => (
                      <td key={j} className="cl-num-cell">
                        <Pending width="4ch" failed={failed} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
