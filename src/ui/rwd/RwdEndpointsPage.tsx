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
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { DataTable } from '../charts/DataTable';
import { joinList } from '../charts/build/common';
import { EChart } from '../charts/EChart';
import { RiskTable } from '../charts/RiskTable';
import type { Ctx } from '../charts/build/types';
import { makeFormat, type Locale } from '../charts/format';
import { KM_HEIGHT } from '../charts/layout';
import { makeLabels } from '../charts/labels';
import { textWidth } from '../charts/measure';
import { readPalette } from '../charts/tokens';
import { useMode } from '../charts/useMode';
import { useNarrow } from '../charts/useNarrow';
import type { ECharts } from '../charts/runtime';
import { Panel } from '../components/Panel';
import { ScrollBox } from '../components/ScrollBox';
import { termEntries } from '../components/Term';
import { startRwdGroup } from '../data/rwd-group';
import type { RwdHashes } from '../data/rwd-protocol';
import { useRwdSelection } from '../data/rwd-select';
import { startRwd } from '../data/rwd-start';
import { useRwd } from '../data/rwd-state';
import { PageHead } from '../pages/PageHead';
import { DataTile, type DataTileState } from '../views/DataTile';
import type { Reserve } from '../views/reserve';
import { KM_MIN_AT_RISK } from '../../engine/analysis/rwd-overview.ts';
import {
  endpoints,
  SPLIT_FIELDS,
  SPLIT_MAX_LEVELS,
  splitChoices,
  type CauseKey,
  type RwdEndpoints,
} from '../../engine/analysis/rwd-endpoints.ts';
import {
  CIF_HEIGHT,
  cifView,
  hrTable,
  kmEndpointView,
  levelName,
  type EndpointKind,
} from './endpointsBuild';
import { GroupLine } from './GroupLine';
import { cancerName, type RwdT, type RwdView } from './overviewBuild';

/** Reserved heights of the tiles' main parts, loading and drawn in the default state (not
 * split; measured on the drawn views in the three languages at the bounds of each width). */
export const ENDPOINTS_RESERVE = {
  km: { wide: 490, mid: 470, tablet: 470, stack: 490, narrow: 534 },
  cif: {
    wide: CIF_HEIGHT + 122,
    mid: CIF_HEIGHT + 122,
    tablet: CIF_HEIGHT + 142,
    stack: CIF_HEIGHT + 142,
    narrow: CIF_HEIGHT + 226,
  },
} satisfies Record<string, Reserve>;

/** The variables each view reads (ⓘ and the Inspector); the split field is added when chosen. */
const FIELDS = {
  rwos: ['ADTTE.PARAMCD', 'ADTTE.AVAL', 'ADTTE.CNSR'],
  rwttnt: ['ADTTE.PARAMCD', 'ADTTE.AVAL', 'ADTTE.CNSR'],
  cif: ['ADTTE.PARAMCD', 'ADTTE.AVAL', 'ADTTE.CNSR', 'ADTTE.EVNTDESC'],
};

/** The chart pieces in the language shown: the cohort's field and value names (a missing value
 * "not recorded"), the number format, the theme's palette, and the KM chart's label column as
 * wide as the widest name of the levels drawn. */
function useKit(t: RwdT, names: string[]) {
  const tr = useTranslations('rwd');
  const locale = useLocale() as Locale;
  const tc = useTranslations('chart');
  const mode = useMode();
  const narrow = useNarrow();
  const labels = useMemo(() => {
    const values = tr.raw('values') as Record<string, Record<string, string>>;
    const missing = t('explore.notRecorded');
    return makeLabels(
      {
        fields: tr.raw('fields'),
        values: Object.fromEntries(
          Object.entries(values).map(([k, v]) => [k, { ...v, _missing: missing }]),
        ),
      },
      (k, v) => tc(k, v),
      makeFormat(locale, tc('nr')),
    );
  }, [tr, t, tc, locale]);
  const palette = useMemo(() => (mode ? readPalette() : null), [mode]);
  const key = names.join('\u0000');
  const labelWidth = useMemo(() => {
    if (!palette) return 104;
    const widest = Math.max(
      0,
      ...key.split('\u0000').map((n) => textWidth(n, 14, 400, palette.font)),
    );
    return Math.max(104, Math.ceil(widest + 22 + 8 + 20));
  }, [palette, key]);
  const ctx = useMemo<Ctx | null>(
    () => (palette && mode ? { palette, labels, mode, width: 0, labelWidth, narrow } : null),
    [palette, labels, mode, labelWidth, narrow],
  );
  return { ctx, labels };
}

export function RwdEndpointsPage({ expected }: { expected: RwdHashes }) {
  const tr = useTranslations('rwd');
  const t = tr as unknown as RwdT;
  useEffect(() => {
    startRwdGroup();
    startRwd(expected);
  }, [expected]);
  const status = useRwd((s) => s.status);
  const anl = useRwd((s) => s.anl);
  const selection = useRwdSelection();
  const [by, setBy] = useState<string | null>(null);
  const [cause, setCause] = useState<CauseKey>('nextLine');
  const model = useMemo(
    () => (anl && selection && !selection.failed ? endpoints(anl, selection.subjects, by) : null),
    [anl, selection, by],
  );
  const choices = useMemo(
    () => (anl && selection && !selection.failed ? splitChoices(anl, selection.subjects) : null),
    [anl, selection],
  );
  const failed = status === 'error' || !!selection?.failed;
  // the names of the curves drawn (the KM chart's label column)
  const { ctx: base, labels } = useKit(t, []);
  const levelNames = useMemo(
    () =>
      model && base
        ? model.rwos.curves.map((c) => levelName(model.rwos.by, c.missing ? null : c.key, base))
        : [],
    [model, base],
  );
  const { ctx } = useKit(t, levelNames);
  const terms = useMemo(() => termEntries({ term: tr.raw('term') }), [tr]);
  const population = selection
    ? selection.all
      ? t('population', { n: selection.base })
      : t('populationGroup', { n: selection.count, all: selection.base })
    : null;
  const views = useMemo(
    () =>
      model && ctx
        ? {
            rwos: kmEndpointView(model, 'rwos', t, ctx),
            rwttnt: kmEndpointView(model, 'rwttnt', t, ctx),
            cif: cifView(model, cause, t, ctx),
          }
        : null,
    [model, ctx, t, cause],
  );
  const fieldName = (id: string) => labels.field(id, undefined, 'text');
  const emptyText =
    model?.scope && model.n === 0
      ? t('endpoints.emptyScope', { cancer: cancerName(t, model.scope) })
      : t('endpoints.empty');
  const state = (v: RwdView | null): DataTileState =>
    failed
      ? { state: 'error' }
      : !v || !model
        ? { state: 'loading' }
        : model.n === 0
          ? { state: 'empty', text: emptyText, table: null }
          : { state: 'ready', table: v.table, summary: v.summary, legend: v.legend };
  const split = model?.split.status === 'ok' || model?.split.status === 'one-level' ? by : null;
  const common = {
    page: 'rwdEndpoints' as const,
    level: 2 as const,
    population,
    group: selection?.group,
    terms,
    switchInHead: false,
  };
  const fieldsOf = (list: string[]) => (split ? [...list, split] : list);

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
              view={views?.[k] ?? null}
              state={state(views?.[k] ?? null)}
              ctx={ctx}
              model={model}
              fields={fieldsOf(FIELDS[k])}
              common={common}
            />
          ))}
        </div>
        <>
          <DataTile
            {...common}
            id="rwde-cif"
            title={t('endpoints.cif.title')}
            caption={
              split && model?.split.status === 'ok'
                ? t('endpoints.cif.captionSplit', { field: fieldName(split) })
                : t('endpoints.cif.caption')
            }
            method={t('endpoints.cif.method', { min: KM_MIN_AT_RISK })}
            fields={fieldsOf(FIELDS.cif)}
            rows={model?.cif.n ?? 0}
            reserve={ENDPOINTS_RESERVE.cif}
            controls={
              split && model?.split.status === 'ok' ? (
                <div
                  className="cl-seg"
                  role="group"
                  aria-label={t('endpoints.cif.cause')}
                  data-testid="rwde-cif-cause"
                >
                  {(['nextLine', 'death'] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={c === cause}
                      onClick={() => setCause(c)}
                      data-cause={c}
                    >
                      {t(`endpoints.cif.causes.${c}`)}
                    </button>
                  ))}
                </div>
              ) : null
            }
            view={state(views?.cif ?? null)}
            body={
              views?.cif.option && ctx ? (
                <>
                  <EChart
                    option={views.cif.option}
                    mode={ctx.mode}
                    palette={ctx.palette}
                    height={CIF_HEIGHT}
                    label={views.cif.summary}
                  />
                  <ul className="cl-tile__notes" data-testid="tile-notes">
                    {views.cif.notes?.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                    <li>{t('endpoints.cif.versusKm')}</li>
                    <li data-testid="rwde-gray">
                      {views.cif.gray ?? t('endpoints.cif.grayNone')}
                      {views.cif.confound ? (
                        <span data-testid="rwde-confound"> {views.cif.confound}</span>
                      ) : null}
                    </li>
                  </ul>
                </>
              ) : null
            }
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
  const lines: string[] = [];
  // not split: said from the first paint (it does not wait for the data, so nothing moves)
  if (!by) lines.push(t('endpoints.split.notSplit'));
  if (model && by) {
    const f = fieldName(by);
    if (model.scope) {
      lines.push(
        t('endpoints.split.scope', {
          field: f,
          cancer: cancerName(t, model.scope),
          n: ctx?.labels.fmt.int(model.n) ?? String(model.n),
        }),
      );
      if (model.outOfScope > 0)
        lines.push(
          t('endpoints.split.scopeOut', {
            out: ctx?.labels.fmt.int(model.outOfScope) ?? String(model.outOfScope),
          }),
        );
    }
    if (model.split.status === 'one-level') lines.push(t('endpoints.split.oneLevel', { field: f }));
    if (model.split.status === 'too-many')
      lines.push(
        t('endpoints.split.tooManyNow', {
          field: f,
          n: model.split.levels.length,
          max: SPLIT_MAX_LEVELS,
        }),
      );
    if (model.split.status === 'ok' && ctx)
      lines.push(
        t('endpoints.split.applied', {
          field: f,
          list: joinList(
            model.split.levels.map(
              (l) => `${levelName(by, l.key, ctx)} (${ctx.labels.fmt.int(l.n)})`,
            ),
            ctx,
          ),
        }),
      );
  }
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

/** rwOS or rwTTNT: the KM chart and its numbers at risk (as the overview's). */
function KmTile({
  kind,
  t,
  view,
  state,
  ctx,
  model,
  fields,
  common,
}: {
  kind: EndpointKind;
  t: RwdT;
  view: RwdView | null;
  state: DataTileState;
  ctx: Ctx | null;
  model: RwdEndpoints | null;
  fields: string[];
  common: Omit<
    Parameters<typeof DataTile>[0],
    'id' | 'title' | 'caption' | 'method' | 'fields' | 'rows' | 'body' | 'view'
  >;
}) {
  const [chart, setChart] = useState<ECharts | null>(null);
  const [gen, setGen] = useState(0);
  const narrow = !!ctx?.narrow;
  const minWidth = narrow ? 300 : ctx ? Math.max(480, ctx.labelWidth * 2 + 300) : 480;
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const node = box.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e!.contentRect.width)));
    ro.observe(node);
    return () => ro.disconnect();
  }, [view]);
  const option = useMemo(
    () => (view?.option && width > 0 ? { ...view.option } : null),
    [view, width],
  );
  const id = `rwde-${kind}`;
  const km = model?.[kind];
  return (
    <DataTile
      {...common}
      id={id}
      title={t(`endpoints.${kind}.title`)}
      caption={t(`endpoints.${kind}.caption`)}
      method={t(`endpoints.${kind}.method`, { min: KM_MIN_AT_RISK })}
      fields={fields}
      rows={km ? km.curves.reduce((s, c) => s + c.n, 0) : 0}
      reserve={ENDPOINTS_RESERVE.km}
      view={state}
      body={
        view?.option && ctx && km ? (
          <ScrollBox className="cl-tile__scroll" labelledBy={`${id}-title`}>
            <div style={{ minWidth }} ref={box}>
              <div className="cl-tile__plot">
                {option ? (
                  <EChart
                    option={option}
                    mode={ctx.mode}
                    palette={ctx.palette}
                    height={KM_HEIGHT}
                    label={view.summary}
                    onDrawn={(c) => {
                      setChart(c);
                      setGen((g) => g + 1);
                    }}
                  />
                ) : null}
              </div>
              <RiskTable result={km} ctx={ctx} chart={chart} gen={gen} />
              {view.notes?.length ? (
                <ul className="cl-tile__notes" data-testid="tile-notes">
                  {view.notes.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          </ScrollBox>
        ) : null
      }
    />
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
