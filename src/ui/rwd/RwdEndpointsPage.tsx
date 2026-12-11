'use client';

/**
 * The cohort's real-world endpoints (`/{lang}/rwd/endpoints/`, Step 44d; design §5.1, §5.2): a
 * note that nothing here is adjusted, a control that splits every curve by one baseline field,
 * real-world overall survival and time to next treatment (Kaplan–Meier), the cumulative incidence
 * of the next line against death before it, the hazard ratio when the field has exactly two
 * levels, two notes on reading the curves (deaths never recorded; why survival is not compared by
 * the number of lines) and the endpoints' definitions. Every number is computed in the browser
 * from the cohort's analysis datasets (`engine/analysis/rwd-endpoints.ts`) for the cohort's
 * current group.
 *
 * Every tile keeps its height from the first paint in the default state (not split); a split the
 * reader chooses may make a tile taller (more curves in the numbers at risk).
 */
import { useTranslations } from 'next-intl';
import { useEffect, useId, useMemo, useState } from 'react';
import { DataTable } from '../charts/DataTable';
import type { Ctx } from '../charts/build/types';
import { Panel } from '../components/Panel';
import { ScrollBox } from '../components/ScrollBox';
import { termEntries } from '../components/Term';
import { startRwdGroup } from '../data/rwd-group';
import type { RwdHashes } from '../data/rwd-protocol';
import { useRwdSelection } from '../data/rwd-select';
import { startRwd } from '../data/rwd-start';
import { useDashboardSync } from '../builder/store';
import { useRwd } from '../data/rwd-state';
import { PageHead } from '../pages/PageHead';
import { AddCohortView } from '../builder/AddToDashboard';
import type { RwdSplit } from '../builder/dashboard';
import {
  SPLIT_FIELDS,
  SPLIT_MAX_LEVELS,
  splitChoices,
  type CauseKey,
  type RwdEndpoints,
} from '../../engine/analysis/rwd-endpoints.ts';
import { hrTable, levelName } from './endpointsBuild';
import { GroupLine } from './GroupLine';
import { endpointsOf } from './models';
import { type RwdT } from './overviewBuild';
import { CifTile, KmTile, splitLines, useEndpointsKit, useLevelNames } from './endpointsTiles';

export function RwdEndpointsPage({ expected }: { expected: RwdHashes }) {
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
  const selection = useRwdSelection();
  const [by, setBy] = useState<string | null>(null);
  const [cause, setCause] = useState<CauseKey>('nextLine');
  const model = useMemo(
    () => (anl && selection && !selection.failed ? endpointsOf(anl, selection, by) : null),
    [anl, selection, by],
  );
  const choices = useMemo(
    () => (anl && selection && !selection.failed ? splitChoices(anl, selection.subjects) : null),
    [anl, selection],
  );
  const failed = status === 'error' || !!selection?.failed;
  // the names of the curves drawn (the KM chart's label column)
  const { ctx: base, labels } = useEndpointsKit(t, []);
  const levelNames = useLevelNames(model, base);
  const { ctx } = useEndpointsKit(t, levelNames);
  const terms = useMemo(() => termEntries({ term: tr.raw('term') }), [tr]);
  const population = selection
    ? selection.all
      ? t('population', { n: selection.base })
      : t('populationGroup', { n: selection.count, all: selection.base })
    : null;
  const fieldName = (id: string) => labels.field(id, undefined, 'text');
  const common = {
    page: 'rwdEndpoints' as const,
    level: 2 as const,
    population,
    group: selection?.group,
    cohort: true,
    terms,
  };
  // the split as the reader chose it (`by` of a stored tile); the event only when split
  const split = (by ?? null) as RwdSplit | null;

  return (
    <>
      <PageHead pageKey="rwdEndpoints" />
      <div className="cl-rwd cl-rwde">
        <aside
          className="cl-rwd-banner"
          aria-labelledby="rwde-banner-title"
          data-testid="rwde-banner"
        >
          <span className="cl-rwd-banner__hatch" aria-hidden="true" />
          <div>
            <h2 className="cl-rwd-banner__title" id="rwde-banner-title">
              {t('endpoints.banner.title')}
            </h2>
            <p className="cl-rwd-banner__text">{t('endpoints.banner.text')}</p>
          </div>
        </aside>
        <GroupLine selection={selection} link />
        <SplitBar
          t={t}
          by={by}
          setBy={setBy}
          choices={choices}
          model={model}
          fieldName={fieldName}
          ctx={ctx}
        />
        <div className="cl-rwd__pair">
          {(['rwos', 'rwttnt'] as const).map((k) => (
            <KmTile
              key={k}
              kind={k}
              t={t}
              ctx={ctx}
              model={model}
              failed={failed}
              common={{
                ...common,
                actions: (
                  <AddCohortView
                    spec={{ dataset: 'rwd', view: 'rwKm', params: { ep: k, by: split } }}
                  />
                ),
              }}
            />
          ))}
        </div>
        <>
          <CifTile
            t={t}
            ctx={ctx}
            model={model}
            failed={failed}
            cause={cause}
            setCause={setCause}
            common={{
              ...common,
              actions: (
                <AddCohortView
                  spec={{
                    dataset: 'rwd',
                    view: 'rwCif',
                    params: { by: split, cause: split ? cause : 'nextLine' },
                  }}
                />
              ),
            }}
          />
          <HrPanel t={t} model={model} fieldName={fieldName} ctx={ctx} failed={failed} />
        </>
        <section className="cl-rwde__notes" aria-label={t('endpoints.notes.label')}>
          {(['deaths', 'lines'] as const).map((k) => (
            <div key={k} className="cl-rwde__note" data-testid={`rwde-note-${k}`}>
              <h2 className="cl-rwde__note-title">{t(`endpoints.notes.${k}.title`)}</h2>
              <p className="cl-rwde__note-text">{t(`endpoints.notes.${k}.text`)}</p>
            </div>
          ))}
        </section>
        <Definitions t={t} />
      </div>
    </>
  );
}

/** The split control: no split, or one baseline field; a field with more than SPLIT_MAX_LEVELS
 * levels in the group cannot be chosen. Under it, what the split does to the group (a marker's
 * cancer, one level, too many levels). */
function SplitBar({
  t,
  by,
  setBy,
  choices,
  model,
  fieldName,
  ctx,
}: {
  t: RwdT;
  by: string | null;
  setBy: (v: string | null) => void;
  choices: ReturnType<typeof splitChoices> | null;
  model: RwdEndpoints | null;
  fieldName: (id: string) => string;
  ctx: Ctx | null;
}) {
  const uid = useId();
  const levels = new Map(choices?.map((c) => [c.id, c.levels]));
  const lines = splitLines(t, by, model, fieldName, ctx);
  return (
    <div className="cl-panel cl-rwde__split" data-testid="rwde-split">
      <div className="cl-rwde__split-row">
        <label htmlFor={`${uid}-by`} className="cl-rwde__split-label">
          {t('endpoints.split.label')}
        </label>
        <select
          id={`${uid}-by`}
          className="cl-xin"
          value={by ?? ''}
          disabled={!choices}
          onChange={(e) => setBy(e.target.value || null)}
          aria-describedby={`${uid}-hint`}
          data-testid="rwde-split-select"
        >
          <option value="">{t('endpoints.split.none')}</option>
          {SPLIT_FIELDS.map((f) => {
            const n = levels.get(f.id) ?? 0;
            const tooMany = n > SPLIT_MAX_LEVELS;
            return (
              <option key={f.id} value={f.id} disabled={tooMany && f.id !== by}>
                {tooMany
                  ? t('endpoints.split.tooMany', { name: fieldName(f.id), n })
                  : fieldName(f.id)}
              </option>
            );
          })}
        </select>
      </div>
      <p className="cl-xnote" id={`${uid}-hint`}>
        {t('endpoints.split.hint', { max: SPLIT_MAX_LEVELS })}
      </p>
      <p className="cl-rwde__split-status" role="status" data-testid="rwde-split-status">
        {lines.join(' ')}
      </p>
    </div>
  );
}

/** The hazard ratio of the second level against the first, for both endpoints: only when the
 * curves are split into exactly two levels; otherwise a sentence says when it is shown. */
function HrPanel({
  t,
  model,
  fieldName,
  ctx,
  failed,
}: {
  t: RwdT;
  model: RwdEndpoints | null;
  fieldName: (id: string) => string;
  ctx: Ctx | null;
  failed: boolean;
}) {
  const table = model && ctx ? hrTable(model, t, ctx) : null;
  const hr = model?.hr;
  const by = model?.split.field ?? null;
  const ref = hr && ctx && by ? levelName(by, hr.reference.key, ctx) : '';
  const other = hr && ctx && by ? levelName(by, hr.other.key, ctx) : '';
  return (
    <div className="cl-rwde__hr" data-testid="rwde-hr-panel">
      <Panel
        id="rwde-hr"
        title={t('endpoints.hr.title')}
        caption={
          hr && by ? t('endpoints.hr.caption', { other, ref, field: fieldName(by) }) : undefined
        }
      >
        {table && hr ? (
          <div data-testid="rwde-hr">
            <p className="cl-rwde__warn" data-testid="rwde-hr-warning">
              <strong>{t('endpoints.hr.warning')}</strong>
            </p>
            <DataTable table={table} caption={t('endpoints.hr.title')} testId="rwde-hr-table" />
            <p className="cl-xnote">{t('endpoints.hr.method', { other, ref })}</p>
          </div>
        ) : (
          // not shown: one line saying when it is (or why not, with a level "not recorded")
          <p className="cl-xnote" data-testid="rwde-hr-none">
            {failed
              ? '–'
              : model?.hrMissingLevel && by
                ? t('endpoints.hr.missingLevel', { field: fieldName(by) })
                : t('endpoints.hr.none')}
          </p>
        )}
      </Panel>
    </div>
  );
}

/** The three endpoints' definitions: where the clock starts, what stops it, where a patient
 * without the event is censored. */
function Definitions({ t }: { t: RwdT }) {
  const rows = ['rwos', 'rwttnt', 'rwttd'] as const;
  return (
    <div className="cl-rwde__defs" data-testid="rwde-defs">
      <Panel id="rwde-defs" title={t('endpoints.defs.title')} caption={t('endpoints.defs.caption')}>
        <ScrollBox className="cl-table-wrap" labelledBy="rwde-defs-title">
          <table className="cl-table cl-rwde__defs-table">
            <caption className="cl-sr-only">{t('endpoints.defs.title')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('endpoints.defs.endpoint')}</th>
                <th scope="col">{t('endpoints.defs.start')}</th>
                <th scope="col">{t('endpoints.defs.event')}</th>
                <th scope="col">{t('endpoints.defs.censor')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((k) => (
                <tr key={k} data-row={k}>
                  <th scope="row">{t(`endpoints.defs.${k}.name`)}</th>
                  <td>{t(`endpoints.defs.${k}.start`)}</td>
                  <td>{t(`endpoints.defs.${k}.event`)}</td>
                  <td>{t(`endpoints.defs.${k}.censor`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollBox>
        <p className="cl-xnote">{t('endpoints.defs.rwttdNote')}</p>
      </Panel>
    </div>
  );
}
