'use client';

/**
 * The Analysis page in seven sections, each with its heading:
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
 * - Safety: one switch for treatment-related events over the adverse event table and the
 *   butterfly plot (aggregate requests on ADAE, `requests.ts` `aeBody`). Both run with the current
 *   group's conditions in the safety population (patients who received study treatment, by the
 *   treatment received), whatever the group's own population.
 * - Further analyses (exploratory, `analysis/CompetingSection.tsx`): competing risks and the
 *   ORV-BM1 cut-point, drawn from the data in the browser for the current group.
 * - Tumour genomics (descriptive, `analysis/GenomicsSection.tsx`): the OncoPrint of the ORV-Seq9
 *   panel and the lollipop plot of one gene, drawn from ADGF in the browser for the current group.
 * - Data maturity (`analysis/ReplaySection.tsx`): the published data cut back to seven earlier
 *   cut-offs, the curves and the comparison of the arms at each, for the current group.
 *
 * The state is in the address (`analysis/address.ts`), read on the client under Suspense: the
 * exported page has no address, so a placeholder is shown and the default view is never drawn
 * before the one asked for.
 *
 * The charts the dashboard can keep (`builder/dashboard.ts` `ANALYSIS_VIEWS`) have "Add to
 * dashboard" in their title bars, as on the Charts page: the KM curves, the comparison of the
 * arms, the forest plot, best overall response, the response bar, subsequent therapy, the
 * butterfly plot, competing risks, the cut-point, the OncoPrint and the lollipop plot. A state
 * the dashboard does not keep (DoR, curves by another field or of a subgroup, treatment-related
 * events, every term) leaves the button visible, unavailable, with the reason.
 */
import { NextIntlClientProvider, useLocale, useMessages, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  canonicalizeRequest,
  run,
  type AggregateResult,
  type FlowResult,
} from '../../engine/aggregate/index.ts';
import type { Group } from '../../engine/query/index.ts';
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
  type Subgroup,
} from '../analysis/address';
import { AeTable } from '../analysis/AeTable';
import { AnalysisToc } from '../analysis/AnalysisToc';
import { CompetingSection } from '../analysis/CompetingSection';
import { GenomicsSection } from '../analysis/GenomicsSection';
import { ReplaySection } from '../analysis/ReplaySection';
import { ResponseCharts } from '../analysis/ResponseCharts';
import { plainMessages, storedPlain, storePlain } from '../analysis/plain';
import { Consort } from '../analysis/Consort';
import { CONSORT_FLOW, CONSORT_RELATED, STUDY } from '../analysis/consortModel';
import { Crosshair, XHAIR_SLOT } from '../analysis/Crosshair';
import { ForestRows } from '../analysis/ForestRows';
import { OrrTable } from '../analysis/OrrTable';
import { subgroupGroup } from '../analysis/subgroup';
import { Table1View } from '../analysis/Table1View';
import { aeChoice, type AeExtra } from '../charts/build/ae';
import { KM_HEIGHT } from '../charts/layout';
import { useChartKit } from '../charts/useChartKit';
import { useNarrow } from '../charts/useNarrow';
import { FieldPicker } from '../components/FieldPicker';
import { useGroup } from '../data/group';
import { useData } from '../data/store';
import { Held } from '../data/hold';
import { fieldSections, pickField } from '../explore/fields.ts';
import { compose, useViews, type Body, type ViewDef } from '../views/registry';
import { reserveStyle, ViewTile } from '../views/ViewTile';
import type { TileSpec } from '../builder/dashboard';
import { AddView } from '../builder/AddToDashboard';
import { useDashboardSync } from '../builder/store';
import {
  COMPETING_RESERVE,
  GENOMICS_RESERVE,
  REPLAY_RESERVE,
  RESERVE,
  RESPONSE_RESERVE,
} from '../analysis/reserve';
import { GroupNotice, useCustomGroup } from '../group/GroupNotice';
import { PageHead } from './PageHead';
import {
  aeBody,
  aeMapBody,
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

const ANNOUNCE_MS = 600;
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

/**
 * Step 56b: when the data arrives while the page is open (its first arrival in the page load), the
 * sections are drawn one task after another (`Held` keeps a section as it is while the data loads
 * until its turn), so no single task draws the whole page. With the data already there when the
 * page mounts (back on it by a link, or from another page), every section is drawn at once.
 */
const TURNS = 9;
function useTurn(on: boolean): number {
  const [turn, setTurn] = useState(() => (useData.getState().prepared === null ? 0 : TURNS));
  useEffect(() => {
    if (!on || turn >= TURNS) return;
    // a timer, not an animation frame: a hidden tab draws no frames
    const id = setTimeout(() => setTurn((n) => n + 1), 0);
    return () => clearTimeout(id);
  }, [on, turn]);
  return turn;
}

export function AnalysisPage() {
  useDashboardSync(false);
  return (
    <>
      <PageHead pageKey="analysis" />
      <GroupNotice />
      <AnalysisToc />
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
      {[
        RESERVE.flow,
        RESERVE.aetable,
        RESERVE.aebutterfly,
        COMPETING_RESERVE.cif,
        COMPETING_RESERVE.cutpoint,
        GENOMICS_RESERVE.oncoprint,
        GENOMICS_RESERVE.lollipop,
        REPLAY_RESERVE,
      ].map((r, i) => (
        <section key={`w${i}`} className="cl-panel cl-tile">
          <div className="cl-tile__main cl-tile__main--reserve" style={reserveStyle(r)}>
            <div className="cl-tile__skeleton" aria-hidden="true" />
          </div>
        </section>
      ))}
    </div>
  );
}

function AnalysisFromAddress() {
  const params = useSearchParams();
  const query = params.toString();
  const plain = params.get('plain') === '1';
  // an address without `plain` takes the reader's remembered choice (no new history entry)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('plain') === null && storedPlain() === true) {
      q.set('plain', '1');
      window.history.replaceState(null, '', `${window.location.pathname}?${q.toString()}`);
    }
  }, []);
  const locale = useLocale();
  const messages = useMessages() as Record<string, unknown>;
  const shown = useMemo(() => (plain ? plainMessages(messages) : messages), [plain, messages]);
  return (
    <NextIntlClientProvider locale={locale} messages={shown as never}>
      <Analysis query={query} />
    </NextIntlClientProvider>
  );
}

function Analysis({ query }: { query: string }) {
  const t = useTranslations('views');
  const tc = useTranslations('chart');
  const ta = useTranslations('analysis');
  const tpl = useTranslations('plain');
  const tco = useTranslations('competing');
  const tgn = useTranslations('genomics');
  const trp = useTranslations('replay');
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

  // an address with an anchor (a tile's link from the overview): that tile or section in view,
  // under the sticky shell, once the page's blocks are there (they keep their reserved heights)
  useEffect(() => {
    const raw = window.location.hash.slice(1);
    if (!raw) return;
    // a malformed escape (a lone `%`, or `100%`) is not an error: its raw text matches no anchor
    let id = raw;
    try {
      id = decodeURIComponent(raw);
    } catch {
      id = raw;
    }
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(id);
      if (!el) return;
      const shell = document.querySelector<HTMLElement>('.cl-shell')?.offsetHeight ?? 0;
      // and the contents strip held under it
      const toc = document.querySelector<HTMLElement>('.cl-toc')?.offsetHeight ?? 0;
      const top = el.getBoundingClientRect().top + window.scrollY - shell - toc - 12;
      window.scrollTo({ top: Math.max(0, Math.round(top)) });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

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
  // a group the reader chose: the readouts say their results are exploratory (D56 ②)
  const custom = useCustomGroup();
  const tn = useTranslations('groupNotice');
  const exploratory = custom ? (
    <p className="cl-deck__exploratory" data-testid="tile-exploratory">
      {tn('exploratory')}
    </p>
  ) : null;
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
  // the safety section: the current group's conditions in the safety population
  const safetyGroup = useMemo<Group>(() => ({ ...current, population: 'SAF' }) as Group, [current]);
  const safetyScope = useMemo<ViewDef['scope']>(
    () => ({ group: safetyGroup, kind: 'safety' }),
    [safetyGroup],
  );
  const aeTable = useMemo(() => aeBody('term', false, state.aeRel), [state.aeRel]);
  const aeFurther = useMemo(
    () => ({
      termG3: aeBody('term', true, state.aeRel),
      group: aeBody('group', false, state.aeRel),
      groupG3: aeBody('group', true, state.aeRel),
      any: aeBody('any', false, state.aeRel),
      anyG3: aeBody('any', true, state.aeRel),
      map: aeMapBody(state.aeRel),
    }),
    [state.aeRel],
  );
  const aeRelated = useMemo(() => Object.values(aeFurther), [aeFurther]);
  const aeBfly = useMemo(() => aeBody('term', state.aeG3, state.aeRel), [state.aeG3, state.aeRel]);
  const aeBflyRelated = useMemo(() => (state.aeG3 ? [aeTable] : undefined), [state.aeG3, aeTable]);
  const prepared = useData((s) => s.prepared);
  const turn = useTurn(prepared !== null);
  /** A section waits for its turn once the data is there (`useTurn`). */
  const held = (k: number) => prepared !== null && turn < k;
  const safetyHeld = held(5);
  // below 600 px the AE table shows one grade at a time (the butterfly plot's grade switch)
  const narrow = useNarrow();
  const aeRuns = useMemo(() => {
    if (!prepared || safetyHeld) return null;
    const one = (b: Body) => {
      const r = run(prepared, compose(b, safetyGroup));
      return r.ok && r.type === 'aggregate' ? (r as AggregateResult) : null;
    };
    const extra: Partial<AeExtra> = {};
    for (const [k, b] of Object.entries(aeFurther)) {
      const r = one(b);
      if (!r) return null;
      extra[k as keyof AeExtra] = r;
    }
    return { extra: extra as AeExtra, terms: one(aeTable) };
  }, [prepared, safetyHeld, safetyGroup, aeFurther, aeTable]);
  const aeDraw = useMemo(
    () => ({ ae: aeRuns ? { body: aeTable, extra: aeRuns.extra } : null }),
    [aeRuns, aeTable],
  );
  /** The butterfly plot's terms (any grade, most frequent first; by default the common ones). */
  const aeTerms = useMemo(() => (aeRuns?.terms ? aeChoice(aeRuns.terms) : null), [aeRuns]);
  const bflyTerms = useMemo(
    () =>
      aeTerms
        ? {
            keys: state.aeAll ? aeTerms.all : aeTerms.common,
            of: aeTerms.all.length,
            every: state.aeAll,
          }
        : null,
    [aeTerms, state.aeAll],
  );
  const bflyDraw = useMemo(() => ({ terms: bflyTerms }), [bflyTerms]);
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
    setOriginal('analysis-aetable', aeTable);
    setOriginal('analysis-aebutterfly', aeBfly);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyOf(km), keyOf(tte), keyOf(forest), keyOf(resp), keyOf(aeTable), keyOf(aeBfly)]);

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
    (['PFS', 'OS', 'DOR'] as string[]).includes(pname(b)) ? ta(`ep.${pname(b)}`) : pname(b);
  /** The response texts follow the request's own parameter (confirmed or not). */
  const respKey = (b: Body) => (b['param'] === 'CBOR' ? 'cbor' : 'bor');
  const strat = (b: Body) => tc(b['stratified'] === true ? 'stratified' : 'unstratified');
  const byOther = (b: Body) => typeof b['by'] === 'string' && b['by'] !== ARM;
  /** The safety texts follow the request's own filters: treatment-related, grade 3 or higher. */
  const aeWhere = (b: Body) => JSON.stringify(b['where'] ?? null);
  const aeRelOf = (b: Body) => aeWhere(b).includes('"ADAE.AEREL"');
  const aeG3Of = (b: Body) => aeWhere(b).includes('"ADAE.ATOXGRN"');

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
          {ta(`ep.${p}`)}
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

  // ---------- add to dashboard ----------
  const tb = useTranslations('builder');
  const kept = ep === 'DOR' ? 'PFS' : ep;
  const whyDor = ep === 'DOR' ? tb('whyView.dor') : null;
  const whyKm =
    whyDor ?? (sub ? tb('whyView.subgroup') : kmBy !== ARM ? tb('whyView.byArm') : null);
  const whyBfly = state.aeRel ? tb('whyView.related') : state.aeAll ? tb('whyView.allTerms') : null;
  const add = (id: string, spec: TileSpec, why: string | null = null) => (
    <AddView id={id} spec={spec} why={why} />
  );

  /** The "how to read" line of a tile, in plain language only. */
  const howTo = (tile: string) => (state.plain ? tpl(`read.${tile}`) : undefined);

  /** The safety section's grade switch (the butterfly plot's; the AE table's too below 600 px). */
  const gradeSeg = (testId: string) => (
    <div className="cl-seg" role="group" aria-label={ta('ae.grade')} data-testid={testId}>
      {([false, true] as const).map((g3) => (
        <button
          key={String(g3)}
          type="button"
          aria-pressed={state.aeG3 === g3}
          onClick={() => {
            if (g3 === state.aeG3) return;
            announce(ta(g3 ? 'ae.nowG3' : 'ae.nowAnyGrade'));
            update({ aeG3: g3 });
          }}
        >
          {ta(g3 ? 'ae.grade3' : 'ae.anyGrade')}
        </button>
      ))}
    </div>
  );

  return (
    <div
      className="cl-stack cl-analysis"
      // the line on a box that scrolls only once chosen (globals.css, Step 59 U2)
      style={{ '--cl-scroll-hint': JSON.stringify(ta('scrollHint')) } as CSSProperties}
    >
      <p className="cl-sr-only" aria-live="polite" data-testid="analysis-live">
        {live}
      </p>
      <div className="cl-section__bar cl-plainbar">
        <label className="cl-check">
          <input
            type="checkbox"
            checked={state.plain}
            onChange={(e) => {
              storePlain(e.target.checked);
              announce(tpl(e.target.checked ? 'ui.nowOn' : 'ui.nowOff'));
              // switched off here: no `plain=0` needed, the remembered choice is now off too
              update({ plain: e.target.checked, plainOff: false });
            }}
            data-testid="plain-switch"
          />
          {tpl('ui.switch')}
        </label>
        <span className="cl-section__hint">{tpl('ui.hint')}</span>
      </div>
      <section className="cl-section" aria-labelledby="analysis-population">
        <h2 className="cl-section__title" id="analysis-population">
          {ta('sections.population')}
        </h2>
        <ViewTile
          id="analysis-consort"
          howTo={howTo('consort')}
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
          howTo={howTo('table1')}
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
        <Held.Provider value={held(1)}>
          <div className="cl-deck">
            <ViewTile
              id="analysis-km"
              howTo={howTo('km')}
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
              actions={add('analysis-km', { view: 'km', params: { ep: kept } }, whyKm)}
              switchInHead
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
            <div className="cl-deck__col">
              <ViewTile
                id="analysis-tte"
                howTo={howTo('tte')}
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
                actions={add(
                  'analysis-tte',
                  { view: 'tte', params: { ep: kept } },
                  whyDor ?? (sub ? tb('whyView.subgroup') : null),
                )}
                switchInHead
                height={300}
                reserve={RESERVE.tte}
              />
              {exploratory}
            </div>
          </div>
        </Held.Provider>
        <Held.Provider value={held(2)}>
          <div className="cl-deck">
            <ViewTile
              id="analysis-forest"
              howTo={howTo('forest')}
              page="analysis"
              kind="forest"
              dest="analysis"
              level={3}
              title={(b) => t('forest.title', { param: epName(b) })}
              caption={(b) =>
                tc('twoSentences', {
                  a: tc('twoSentences', {
                    a: t(`forest.caption.${epKey(b) === 'other' ? 'pfs' : epKey(b)}`),
                    // what the other rows are, beside the stratified comparison of a subgroup made
                    // the current group (U2; the page's own: the dashboard's forest tile has no
                    // curves and no rows that pick a subgroup)
                    b: tc('twoSentences', {
                      a: t('forest.unstratified', { param: epName(b) }),
                      b: t('forest.subgroupRows'),
                    }),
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
              actions={add('analysis-forest', { view: 'forest', params: { ep: kept } }, whyDor)}
              switchInHead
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
              howTo={howTo('response')}
              page="analysis"
              kind="response"
              dest="analysis"
              level={3}
              title={t('response.title')}
              caption={t('response.caption')}
              method={t('response.method')}
              original={RESPONSE}
              actions={add('analysis-response', { view: 'response', params: {} })}
              switchInHead
              height={140}
              reserve={RESERVE.response}
            />
          </div>
        </Held.Provider>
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
        <Held.Provider value={held(3)}>
          <div className="cl-deck">
            <div className="cl-deck__col">
              <ViewTile
                id="analysis-orr"
                howTo={howTo('orr')}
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
              {exploratory}
            </div>
            <ViewTile
              id="analysis-borbar"
              howTo={howTo('borbar')}
              page="analysis"
              kind="borbar"
              dest="analysis"
              level={3}
              title={(b) => ta(`borbar.title.${respKey(b)}`)}
              caption={ta('borbar.caption')}
              method={(b) => ta(`orr.method.${respKey(b)}`)}
              original={resp}
              actions={add('analysis-borbar', { view: 'borbar', params: { cbor: state.cbor } })}
              switchInHead
              height={140}
              reserve={RESERVE.borbar}
            />
          </div>
        </Held.Provider>
        <Held.Provider value={held(6)}>
          <ResponseCharts
            param={state.cbor ? 'CBOR' : 'BOR'}
            subj={state.subj}
            onSelect={(u, step) => update({ subj: u }, step)}
            announce={announce}
            howTo={howTo}
          />
        </Held.Provider>
        <Held.Provider value={held(4)}>
          <ViewTile
            id="analysis-flow"
            howTo={howTo('flow')}
            page="analysis"
            kind="flow"
            dest="analysis"
            level={3}
            title={t('flow.title')}
            caption={t('flow.caption')}
            method={t('flow.method')}
            original={SUBSEQUENT}
            actions={add('analysis-flow', { view: 'flow', params: {} })}
            switchInHead
            height={420}
            reserve={RESERVE.flow}
          />
        </Held.Provider>
      </section>
      <section className="cl-section" aria-labelledby="analysis-safety">
        <h2 className="cl-section__title" id="analysis-safety">
          {ta('sections.safety')}
        </h2>
        <div className="cl-section__bar">
          <label className="cl-check">
            <input
              type="checkbox"
              checked={state.aeRel}
              onChange={(e) => {
                announce(ta(e.target.checked ? 'ae.nowRelated' : 'ae.nowAll'));
                update({ aeRel: e.target.checked });
              }}
              data-testid="ae-related"
            />
            {ta('ae.related')}
          </label>
          <span className="cl-section__hint">{ta('ae.relatedHint')}</span>
        </div>
        <Held.Provider value={held(5)}>
          <ViewTile
            id="analysis-aetable"
            howTo={howTo('aetable')}
            page="analysis"
            kind="aetable"
            dest="analysis"
            level={3}
            title={(b) => ta(aeRelOf(b) ? 'ae.table.titleRelated' : 'ae.table.title')}
            caption={ta('ae.table.caption')}
            method={(b) =>
              tc('twoSentences', {
                a: ta('ae.table.method'),
                b: ta(aeRelOf(b) ? 'ae.relatedMethod' : 'ae.allMethod'),
              })
            }
            original={aeTable}
            scope={safetyScope}
            related={aeRelated}
            draw={aeDraw}
            viewAs={{ chart: ta('table1.viewTable'), table: ta('table1.viewData') }}
            reserve={RESERVE.aetable}
            controls={narrow ? gradeSeg('ae-table-grade') : undefined}
            render={(r, ctx, body) =>
              r.type === 'aggregate' && aeRuns && keyOf(body) === keyOf(aeTable) ? (
                <AeTable
                  result={r as AggregateResult}
                  extra={aeRuns.extra}
                  ctx={ctx}
                  caption={ta(aeRelOf(body) ? 'ae.table.titleRelated' : 'ae.table.title')}
                  grades={narrow ? (state.aeG3 ? 'g3' : 'all') : 'both'}
                />
              ) : null
            }
          />
          <ViewTile
            id="analysis-aebutterfly"
            howTo={howTo('aebutterfly')}
            page="analysis"
            kind="aebutterfly"
            dest="analysis"
            level={3}
            title={(b) => ta(`ae.bfly.title.${aeRelOf(b) ? 'rel' : 'all'}${aeG3Of(b) ? 'G3' : ''}`)}
            caption={ta('ae.bfly.caption')}
            method={(b) =>
              tc('twoSentences', {
                a: ta('ae.bfly.method'),
                b: ta(aeRelOf(b) ? 'ae.relatedMethod' : 'ae.allMethod'),
              })
            }
            original={aeBfly}
            scope={safetyScope}
            related={aeBflyRelated}
            draw={bflyDraw}
            actions={add(
              'analysis-aebutterfly',
              { view: 'aebutterfly', params: { g3: state.aeG3 } },
              whyBfly,
            )}
            switchInHead
            // the default rows only: "treatment-related" (fewer rows) or "every term" (more) draws
            // the plot at its own height (the further analyses below it move with it)
            reserve={state.aeRel || state.aeAll ? undefined : RESERVE.aebutterfly}
            controls={
              <>
                {gradeSeg('ae-grade')}
                <label className="cl-check">
                  <input
                    type="checkbox"
                    checked={state.aeAll}
                    onChange={(e) => update({ aeAll: e.target.checked })}
                    data-testid="ae-all-terms"
                  />
                  {ta('ae.bfly.allTerms')}
                </label>
              </>
            }
          />
        </Held.Provider>
      </section>
      <section className="cl-section" aria-labelledby="analysis-further">
        <h2 className="cl-section__title" id="analysis-further">
          {tco('section.title')}
        </h2>
        <p className="cl-section__hint">{tco('section.hint')}</p>
        <Held.Provider value={held(7)}>
          <CompetingSection
            cif={state.cif}
            cut={state.cut}
            onCif={(c) => update({ cif: c })}
            onCut={(p) => update({ cut: p }, true)}
            howTo={howTo}
            actions={{
              cif: add('analysis-cif', { view: 'cif', params: { cif: state.cif } }),
              cutpoint: add('analysis-cutpoint', {
                view: 'cutpoint',
                params: { cut: state.cut },
              }),
            }}
          />
        </Held.Provider>
      </section>
      <section className="cl-section" aria-labelledby="analysis-genomics">
        <h2 className="cl-section__title" id="analysis-genomics">
          {tgn('section.title')}
        </h2>
        <p className="cl-section__hint">{tgn('section.hint')}</p>
        <Held.Provider value={held(8)}>
          <GenomicsSection
            gene={state.gene}
            onGene={(g) => update({ gene: g })}
            howTo={howTo}
            actions={{
              oncoprint: add('analysis-oncoprint', { view: 'oncoprint', params: {} }),
              lollipop: add('analysis-lollipop', {
                view: 'lollipop',
                params: { gene: state.gene },
              }),
            }}
          />
        </Held.Provider>
      </section>
      <section className="cl-section" aria-labelledby="analysis-maturity">
        <h2 className="cl-section__title" id="analysis-maturity">
          {trp('section.title')}
        </h2>
        <p className="cl-section__hint">{trp('section.hint')}</p>
        <Held.Provider value={held(9)}>
          <ReplaySection
            ep={state.rep}
            cutoff={state.rcut}
            onEp={(e) => update({ rep: e })}
            onCutoff={(c) => update({ rcut: c }, true)}
            announce={announce}
            howTo={howTo}
          />
        </Held.Provider>
      </section>
    </div>
  );
}
