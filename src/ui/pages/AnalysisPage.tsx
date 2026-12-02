'use client';

/**
 * The Analysis page in three sections, each with its heading:
 *
 * - Population: the CONSORT diagram (always the whole study) and the baseline table of the
 *   current group, its tests hidden unless switched on.
 * - Time to event: Kaplan-Meier curves (endpoint PFS / OS / DoR, curves by any subject-level
 *   category, a crosshair) beside the comparison of the arms, and the subgroup forest plot, whose
 *   rows show a subgroup on the curves and the comparison. Best overall response sits beside the
 *   forest plot, as before.
 * - Response and subsequent therapy: one switch for confirmed responses (BOR / CBOR) over the
 *   objective response rate table and the stacked response bar (one `response` request, the
 *   one of the best-response tile with the switch's parameter), then subsequent therapy.
 *
 * The state is in the address (`analysis/address.ts`), read on the client under Suspense: the
 * exported page has no address, so a placeholder is shown and the default view is never drawn
 * before the one asked for.
 */
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { canonicalizeRequest, type FlowResult } from '../../engine/aggregate/index.ts';
import type {
  ForestResult,
  KmResult,
  ResponseResult,
  Table1Result,
} from '../../engine/analysis/index.ts';
import {
  isGrouping,
  PARAM_KEYS,
  readState,
  writeState,
  type AnalysisState,
  type Endpoint,
  type Subgroup,
} from '../analysis/address';
import { Consort } from '../analysis/Consort';
import { CONSORT_FLOW, CONSORT_RELATED, STUDY } from '../analysis/consortModel';
import { Crosshair, XHAIR_SLOT } from '../analysis/Crosshair';
import { ForestRows } from '../analysis/ForestRows';
import { OrrTable } from '../analysis/OrrTable';
import { RESPONSE_RESERVE, ResponseCharts } from '../analysis/ResponseCharts';
import { subgroupGroup } from '../analysis/subgroup';
import { Table1View } from '../analysis/Table1View';
import { KM_HEIGHT } from '../charts/layout';
import { useChartKit } from '../charts/useChartKit';
import { FieldPicker } from '../components/FieldPicker';
import { useGroup } from '../data/group';
import { fieldSections, pickField } from '../explore/fields.ts';
import { compose, useViews, type Body, type ViewDef } from '../views/registry';
import { reserveStyle, ViewTile, type Reserve } from '../views/ViewTile';
import { PageHead } from './PageHead';
import {
  ARM,
  forestBody,
  kmBody,
  RESPONSE,
  responseBody,
  SUBSEQUENT,
  TABLE1,
  tteBody,
} from './requests';

const STUDY_SCOPE: ViewDef['scope'] = { group: STUDY, kind: 'study' };

/** Reserved heights (ViewTile `reserve`): per layout width, the tallest drawn default view in
 * the three languages, measured at the bounds of each width (375 / 599, 600 / 768 / 1023,
 * 1024 / 1279, 1280 / 1440) with Table 1's tests off and on and the response section unconfirmed
 * and confirmed. The placeholder before the address
 * is read uses the same heights. */
const RESERVE = {
  consort: { wide: 1120, mid: 1120, tablet: 1392, narrow: 2579 },
  table1: { wide: 2735, mid: 2735, tablet: 2735, narrow: 2757 },
  km: { wide: 490, mid: 490, narrow: 516 },
  tte: { wide: 407, mid: 364, narrow: 476 },
  forest: { wide: 1140, mid: 1119, narrow: 1119 },
  response: { wide: 746, mid: 633, tablet: 658, narrow: 771 },
  orr: { wide: 328, mid: 328, tablet: 350, narrow: 520 },
  borbar: { wide: 295, mid: 245, tablet: 270, narrow: 320 },
  flow: { wide: 432, mid: 432, narrow: 960 },
} satisfies Record<string, Reserve>;
const ANNOUNCE_MS = 600;
const EP_LABEL: Record<Endpoint, string> = { PFS: 'PFS', OS: 'OS', DOR: 'DoR' };
/** The canonical form of the CONSORT trunk: only this request is drawn as the diagram (an edit
 * that changes anything, even `missing`, is shown as its table). */
const consortKey = (b: Body) => {
  const k = canonicalizeRequest(compose(b, STUDY));
  return k.ok ? k.key : null;
};
const CONSORT_KEY = consortKey(CONSORT_FLOW);

/** The fields the curves can be drawn by: subject-level categories, ordinals and flags. */
const GROUPINGS = fieldSections(null)
  .map((s) => ({ ...s, fields: s.fields.filter((f) => isGrouping(f.id)) }))
  .filter((s) => s.fields.length > 0);

/** Write a state into the address (a new history entry), keeping other parameters. */
function navigate(s: AnalysisState, replace = false): boolean {
  const q = new URLSearchParams(window.location.search);
  for (const k of PARAM_KEYS) q.delete(k);
  for (const [k, v] of new URLSearchParams(writeState(s))) q.append(k, v);
  const str = q.toString();
  const url = `${window.location.pathname}${str ? `?${str}` : ''}`;
  if (`${window.location.pathname}${window.location.search}` === url) return false;
  // a keyboard step through patients replaces the entry: Back leaves the charts, not each step
  if (replace) window.history.replaceState(null, '', url);
  else window.history.pushState(null, '', url);
  return true;
}

export function AnalysisPage() {
  return (
    <>
      <PageHead pageKey="analysis" />
      <Suspense fallback={<AnalysisPlaceholder />}>
        <AnalysisFromAddress />
      </Suspense>
    </>
  );
}

/** Before the address is read: the page's blocks as empty panels with the tiles' reserved
 * heights at the reader's width, nothing drawn. */
function AnalysisPlaceholder() {
  return (
    <div className="cl-stack" aria-busy="true" data-testid="analysis-pending">
      {[
        RESERVE.consort,
        RESERVE.table1,
        RESERVE.km,
        RESERVE.forest,
        RESERVE.orr,
        RESPONSE_RESERVE.waterfall,
        RESPONSE_RESERVE.spider,
        RESPONSE_RESERVE.swimmer,
      ].map((r, i) => (
        <section key={i} className="cl-panel cl-tile">
          <div className="cl-tile__main cl-tile__main--reserve" style={reserveStyle(r)}>
            <div className="cl-tile__skeleton" aria-hidden="true" />
          </div>
        </section>
      ))}
      <section className="cl-panel cl-tile">
        <div className="cl-tile__main cl-tile__main--reserve" style={reserveStyle(RESERVE.flow)}>
          <div className="cl-tile__skeleton" aria-hidden="true" />
        </div>
      </section>
    </div>
  );
}

function AnalysisFromAddress() {
  const params = useSearchParams();
  return <Analysis query={params.toString()} />;
}

function Analysis({ query }: { query: string }) {
  const t = useTranslations('views');
  const tc = useTranslations('chart');
  const ta = useTranslations('analysis');
  const L = useChartKit().labels;
  /** A field as the page names it (D35: the dictionary's name, never its code). */
  const fieldName = useCallback((id: string) => L.field(id, undefined, 'text'), [L]);
  const parsed = useMemo(() => readState(new URLSearchParams(query)), [query]);
  // a change shows at once, until the router has read the address it wrote (as the builder)
  const [optimistic, setOptimistic] = useState<{ from: string; state: AnalysisState } | null>(null);
  useEffect(() => {
    const drop = () => setOptimistic(null);
    window.addEventListener('popstate', drop);
    return () => window.removeEventListener('popstate', drop);
  }, []);
  if (optimistic && optimistic.from !== query) setOptimistic(null);
  const state = optimistic && optimistic.from === query ? optimistic.state : parsed;
  const update = (patch: Partial<AnalysisState>, replace = false) => {
    const next = { ...readState(new URLSearchParams(window.location.search)), ...patch };
    if (navigate(next, replace)) setOptimistic({ from: query, state: next });
  };

  // ---------- read out ----------
  const [live, setLive] = useState('');
  const say = useRef<string | null>(null);
  const [sayRev, setSayRev] = useState(0);
  useEffect(() => {
    if (say.current === null) return;
    const id = window.setTimeout(() => {
      const s = say.current!;
      say.current = null;
      setLive((last) => (last === s ? `${s}​` : s));
    }, ANNOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [sayRev]);
  const announce = (s: string) => {
    say.current = s;
    setSayRev((r) => r + 1);
  };

  // ---------- the subgroup ----------
  const current = useGroup((s) => s.group);
  const subResult = useMemo(
    () => (state.sub ? subgroupGroup(current, state.sub) : null),
    [current, state.sub],
  );
  const sub: Subgroup | null = subResult?.ok ? state.sub : null;
  const subScope = useMemo<ViewDef['scope']>(
    () => (subResult?.ok ? { group: subResult.group, kind: 'subgroup' } : null),
    [subResult],
  );
  const subText = sub
    ? ta('subgroup.text', {
        field: L.field(sub.field, undefined, 'text'),
        value: L.value(sub.field, sub.key),
      })
    : null;
  const pick = (s: Subgroup | null) => {
    if (s && state.km !== ARM) announce(ta('subgroup.armsAgain'));
    else if (s)
      announce(
        ta('subgroup.chosen', {
          sub: ta('subgroup.text', {
            field: L.field(s.field, undefined, 'text'),
            value: L.value(s.field, s.key),
          }),
        }),
      );
    else announce(ta('subgroup.cleared'));
    update({ sub: s, km: ARM });
  };
  const clearSub = () => {
    const was = state.sub;
    pick(null);
    // the tag's × goes away: the focus goes to the forest row of that subgroup
    requestAnimationFrame(() => {
      const rows = document.querySelectorAll<HTMLElement>(
        '[data-view=analysis-forest] [data-testid=forest-row]',
      );
      const hit = [...(rows ?? [])].find(
        (r) =>
          was &&
          r.dataset['field'] === was.field &&
          r.dataset['key'] === (was.key === null ? '' : String(was.key)),
      );
      (hit ?? rows[0])?.focus();
    });
  };

  // ---------- requests ----------
  const ep = state.ep;
  const kmBy = sub ? ARM : state.km;
  const km = useMemo(() => kmBody(ep, kmBy), [ep, kmBy]);
  const tte = useMemo(() => tteBody(ep, !sub), [ep, sub]);
  const forest = useMemo(() => forestBody(ep), [ep]);
  const resp = useMemo(() => responseBody(state.cbor ? 'CBOR' : 'BOR'), [state.cbor]);
  const setOriginal = useViews((s) => s.setOriginal);
  const keyOf = (b: Body) => JSON.stringify(b);
  const firstRun = useRef(true);
  useLayoutEffect(() => {
    // the registry keeps the first original; a later control replaces it (and any edit)
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    setOriginal('analysis-km', km);
    setOriginal('analysis-tte', tte);
    setOriginal('analysis-forest', forest);
    setOriginal('analysis-orr', resp);
    setOriginal('analysis-borbar', resp);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyOf(km), keyOf(tte), keyOf(forest), keyOf(resp)]);

  const [band, setBand] = useState(false);
  const [allLevels, setAllLevels] = useState(false);
  const [mark, setMark] = useState<number | null>(null);
  const onMark = useCallback((x: number | null) => setMark(x), []);
  const kmRun = useViews((s) => s.runs['analysis-km']);
  const noRecord =
    ep === 'DOR' && kmRun?.result.ok && kmRun.result.type === 'km'
      ? (kmRun.result as KmResult).excluded.noRecord
      : null;

  /** The texts follow the request's own endpoint (an edit may change it). */
  const epKey = (b: Body) =>
    b['param'] === 'PFS'
      ? 'pfs'
      : b['param'] === 'OS'
        ? 'os'
        : b['param'] === 'DOR'
          ? 'dor'
          : 'other';
  const pname = (b: Body) => String(b['param'] ?? '');
  /** The endpoint as the page writes it (DoR, not the parameter's code DOR). */
  const epName = (b: Body) =>
    Object.hasOwn(EP_LABEL, pname(b)) ? EP_LABEL[pname(b) as Endpoint] : pname(b);
  /** The response texts follow the request's own parameter (confirmed or not). */
  const respKey = (b: Body) => (b['param'] === 'CBOR' ? 'cbor' : 'bor');
  const strat = (b: Body) => tc(b['stratified'] === true ? 'stratified' : 'unstratified');
  const byOther = (b: Body) => typeof b['by'] === 'string' && b['by'] !== ARM;

  const endpoint = (
    <div className="cl-seg" role="group" aria-label={tc('endpoint')} data-testid="endpoint">
      {(['PFS', 'OS', 'DOR'] as const).map((p) => (
        <button
          key={p}
          type="button"
          aria-pressed={ep === p}
          title={t(`km.${p === 'PFS' ? 'pfs' : p === 'OS' ? 'os' : 'dor'}.title`)}
          onClick={() => {
            if (p !== ep) update({ ep: p });
          }}
        >
          {EP_LABEL[p]}
        </button>
      ))}
    </div>
  );
  const grouping = (
    <div className="cl-kmby" data-testid="km-by">
      <span className="cl-kmby__label" aria-hidden="true">
        {ta('km.groupBy')}
      </span>
      <FieldPicker
        field={pickField(kmBy)}
        sections={GROUPINGS}
        label={ta('km.groupBy')}
        nameOf={fieldName}
        onPick={(id) => {
          if (id === kmBy && !sub) return;
          announce(ta('km.groupedBy', { field: L.field(id, undefined, 'text') }));
          update({ km: id, sub: null });
        }}
      />
    </div>
  );

  return (
    <div className="cl-stack">
      <p className="cl-sr-only" aria-live="polite" data-testid="analysis-live">
        {live}
      </p>
      <section className="cl-section" aria-labelledby="analysis-population">
        <h2 className="cl-section__title" id="analysis-population">
          {ta('sections.population')}
        </h2>
        <ViewTile
          id="analysis-consort"
          page="analysis"
          kind="consort"
          dest="analysis"
          level={3}
          title={ta('consort.title')}
          caption={ta('consort.caption')}
          method={ta('consort.method')}
          original={CONSORT_FLOW}
          scope={STUDY_SCOPE}
          related={CONSORT_RELATED}
          reserve={RESERVE.consort}
          render={(r, ctx, body) =>
            r.type === 'flow' && consortKey(body) === CONSORT_KEY ? (
              <Consort result={r as FlowResult} ctx={ctx} />
            ) : null
          }
        />
        <ViewTile
          id="analysis-table1"
          page="analysis"
          kind="table1"
          dest="analysis"
          level={3}
          title={ta('table1.title')}
          caption={ta('table1.caption')}
          method={ta('table1.method')}
          original={TABLE1}
          draw={{ tests: state.tests }}
          viewAs={{ chart: ta('table1.viewTable'), table: ta('table1.viewData') }}
          reserve={RESERVE.table1}
          controls={
            <label className="cl-check">
              <input
                type="checkbox"
                checked={state.tests}
                onChange={(e) => update({ tests: e.target.checked })}
                data-testid="t1-tests"
              />
              {ta('table1.showTests')}
            </label>
          }
          render={(r, ctx) =>
            r.type === 'table1' ? (
              <Table1View
                result={r as Table1Result}
                ctx={ctx}
                caption={ta('table1.title')}
                tests={state.tests}
              />
            ) : null
          }
        />
      </section>
      <section className="cl-section" aria-labelledby="analysis-tte">
        <h2 className="cl-section__title" id="analysis-tte">
          {ta('sections.tte')}
        </h2>
        <div className="cl-deck">
          <ViewTile
            id="analysis-km"
            page="analysis"
            kind="km"
            dest="analysis"
            level={3}
            title={(b) => t(`km.${epKey(b)}.title`, { param: pname(b) })}
            caption={(b) =>
              byOther(b)
                ? ta('km.byCaption', {
                    field: L.field(String(b['by']), undefined, 'text'),
                    param: epName(b),
                  })
                : t(`km.${epKey(b)}.caption`, { param: pname(b) })
            }
            method={(b) =>
              byOther(b)
                ? ta('km.byMethod', { field: L.field(String(b['by']), undefined, 'text') })
                : t(`km.${epKey(b)}.method`, { param: pname(b) })
            }
            original={km}
            scope={subScope}
            draw={{ band }}
            height={KM_HEIGHT}
            reserve={RESERVE.km}
            limitText={ta('km.tooMany')}
            riskMark={mark}
            after={
              // the reading on a narrow screen, in the page's flow under the risk table
              // (Crosshair.tsx); before a time is chosen, one line says how
              <div className="cl-xhair__area" data-testid="xhair-area">
                <p className="cl-xhair__prompt">{ta('crosshair.prompt')}</p>
                <div id={XHAIR_SLOT} />
              </div>
            }
            overlay={({ result, ctx, chart, gen }) =>
              result.type === 'km' ? (
                <Crosshair
                  result={result as KmResult}
                  ctx={ctx}
                  chart={chart}
                  gen={gen}
                  onMark={onMark}
                />
              ) : null
            }
            under={
              <>
                {sub ? (
                  <div className="cl-subtag" data-testid="km-subgroup">
                    <span>{ta('subgroup.tag', { sub: subText! })}</span>
                    <button
                      type="button"
                      className="cl-icon-btn cl-subtag__x"
                      aria-label={ta('subgroup.remove', { sub: subText! })}
                      onClick={clearSub}
                      data-testid="km-subgroup-x"
                    >
                      ×
                    </button>
                  </div>
                ) : null}
                {state.sub && subResult && !subResult.ok ? (
                  <p className="cl-tile__note" role="alert" data-testid="km-subgroup-error">
                    {ta('subgroup.tooComplex')}
                  </p>
                ) : null}
                {noRecord !== null ? (
                  <p className="cl-tile__note" data-testid="km-dor-note">
                    {ta('km.dorNote', { n: L.fmt.int(noRecord) })}
                  </p>
                ) : null}
              </>
            }
            controls={
              <>
                {endpoint}
                {grouping}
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
            level={3}
            title={(b) => t(`tte.${epKey(b)}.title`, { param: pname(b) })}
            caption={(b) =>
              sub && subText
                ? ta('tte.subCaption', { sub: subText })
                : state.km !== ARM
                  ? tc('twoSentences', {
                      a: t(`tte.${epKey(b)}.caption`, { param: pname(b) }),
                      b: ta('tte.armsNote'),
                    })
                  : t(`tte.${epKey(b)}.caption`, { param: pname(b) })
            }
            method={(b) =>
              tc('twoSentences', {
                a: t(`tte.${epKey(b)}.method`, { param: pname(b) }),
                b: strat(b),
              })
            }
            original={tte}
            scope={subScope}
            height={300}
            reserve={RESERVE.tte}
          />
        </div>
        <div className="cl-deck">
          <ViewTile
            id="analysis-forest"
            page="analysis"
            kind="forest"
            dest="analysis"
            level={3}
            title={(b) => t('forest.title', { param: epName(b) })}
            caption={(b) =>
              tc('twoSentences', {
                a: tc('twoSentences', {
                  a: t(`forest.caption.${epKey(b) === 'other' ? 'pfs' : epKey(b)}`),
                  b: t('forest.unstratified', { param: epName(b) }),
                }),
                b: ta('forest.linkHint'),
              })
            }
            method={(b) =>
              t('forest.method', {
                n: Array.isArray(b['subgroups']) ? b['subgroups'].length : 0,
                param: pname(b),
              })
            }
            original={forest}
            draw={{ hideEmpty: !allLevels }}
            reserve={RESERVE.forest}
            overlay={({ result, ctx, chart, gen }) =>
              result.type === 'forest' ? (
                <ForestRows
                  result={result as ForestResult}
                  ctx={ctx}
                  chart={chart}
                  gen={gen}
                  hideEmpty={!allLevels}
                  selected={sub}
                  onPick={pick}
                />
              ) : null
            }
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
            level={3}
            title={t('response.title')}
            caption={t('response.caption')}
            method={t('response.method')}
            original={RESPONSE}
            height={140}
            reserve={RESERVE.response}
          />
        </div>
      </section>
      <section className="cl-section" aria-labelledby="analysis-resp">
        <h2 className="cl-section__title" id="analysis-resp">
          {ta('sections.response')}
        </h2>
        <div className="cl-section__bar">
          <label className="cl-check">
            <input
              type="checkbox"
              checked={state.cbor}
              onChange={(e) => {
                announce(ta(e.target.checked ? 'orr.nowConfirmed' : 'orr.nowUnconfirmed'));
                update({ cbor: e.target.checked });
              }}
              data-testid="resp-confirmed"
            />
            {ta('orr.confirmed')}
          </label>
          <span className="cl-section__hint">{ta('orr.confirmedHint')}</span>
        </div>
        <div className="cl-deck">
          <ViewTile
            id="analysis-orr"
            page="analysis"
            kind="orr"
            dest="analysis"
            level={3}
            title={(b) => ta(`orr.title.${respKey(b)}`)}
            caption={ta('orr.caption')}
            method={(b) => ta(`orr.method.${respKey(b)}`)}
            original={resp}
            viewAs={{ chart: ta('table1.viewTable'), table: ta('table1.viewData') }}
            reserve={RESERVE.orr}
            render={(r, ctx, body) =>
              r.type === 'response' ? (
                <OrrTable
                  result={r as ResponseResult}
                  ctx={ctx}
                  caption={ta(`orr.title.${respKey(body)}`)}
                />
              ) : null
            }
          />
          <ViewTile
            id="analysis-borbar"
            page="analysis"
            kind="borbar"
            dest="analysis"
            level={3}
            title={(b) => ta(`borbar.title.${respKey(b)}`)}
            caption={ta('borbar.caption')}
            method={(b) => ta(`orr.method.${respKey(b)}`)}
            original={resp}
            height={140}
            reserve={RESERVE.borbar}
          />
        </div>
        <ResponseCharts
          param={state.cbor ? 'CBOR' : 'BOR'}
          subj={state.subj}
          onSelect={(u, step) => update({ subj: u }, step)}
          announce={announce}
        />
        <ViewTile
          id="analysis-flow"
          page="analysis"
          kind="flow"
          dest="analysis"
          level={3}
          title={t('flow.title')}
          caption={t('flow.caption')}
          method={t('flow.method')}
          original={SUBSEQUENT}
          height={420}
          reserve={RESERVE.flow}
        />
      </section>
    </div>
  );
}
