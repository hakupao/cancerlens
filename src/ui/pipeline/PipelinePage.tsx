'use client';

/**
 * The pipeline page: the three layers as a flow (CDASH collection -> SDTM tabulation -> ADaM
 * analysis), each with its datasets and record counts from the live data, its specification
 * version and its conformance summary. Choosing a layer (a tab; the choice is the address's
 * `layer`, `./address.ts`) shows its specification (`./spec.ts`: the objects the engines run,
 * downloadable as an xlsx workbook) and its conformance results (from the data worker's run, the
 * one behind the strip's badge). Below, the dirty-data demonstration runs in a worker of its own
 * (`./demo.ts`) and changes nothing else on the site.
 */
import { useFormatter, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import {
  Fragment,
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import type { Issue, RuleResult } from '../../pipeline/conformance/index.ts';
import type { Value } from '../../pipeline/sdtm/types.ts';
import { Pending } from '../components/Skeleton';
import { hashOf } from '../../pipeline/hash.ts';
import { ISSUE_CAP, type SpecHashes } from '../data/protocol';
import { useData } from '../data/store';
import { PageHead } from '../pages/PageHead';
import { LAYER_IDS, nextAddress, readLayer, type LayerId } from './address';
import {
  bySeverity,
  findingsOf,
  layerGroups,
  ruleState,
  summarize,
  type Summary,
} from './conformance';
import { INJECT_SEED, runDemo, type DemoResult } from './demo';
import { COLUMNS, searchRows, SPECS, specDatasets } from './spec';
import { workbookName, workbookSheets } from './workbook';
import { RefCell, RefProvider, RefSection } from './RefLinks';
import { RealPanel, StackPanel } from './AboutPanels';
import type { GoldenRecords, RepoFacts } from './repo';
import { ScanPanel } from './ScanPanel';
import { SeedPanel } from './SeedPanel';
import { ScrollBox } from '../components/ScrollBox';

const DATASETS: Record<LayerId, ReturnType<typeof specDatasets>> = {
  cdash: specDatasets('cdash'),
  sdtm: specDatasets('sdtm'),
  adam: specDatasets('adam'),
};

export function PipelinePage({ facts }: { facts: RepoFacts }) {
  return (
    <>
      <PageHead pageKey="pipeline" />
      <div className="cl-stack cl-pipe-page">
        <Suspense
          fallback={<Pipeline layer={null} onLayer={() => {}} records={facts.goldenRecords} />}
        >
          <PipelineFromAddress records={facts.goldenRecords} />
        </Suspense>
        <DemoPanel kinds={facts.pipeline.defectKinds} perKind={facts.pipeline.perKind} />
        <SeedPanel golden={facts.golden} published={facts.pipeline.seed} />
        <ScanPanel scan={facts.scan} />
        <StackPanel facts={facts} />
        <RealPanel facts={facts} />
      </div>
    </>
  );
}

function PipelineFromAddress({ records }: { records: GoldenRecords }) {
  const query = useSearchParams().toString();
  const parsed = readLayer(new URLSearchParams(query));
  // a click shows its layer at once, until the router has read the address it wrote
  const [optimistic, setOptimistic] = useState<{ from: string; layer: LayerId } | null>(null);
  useEffect(() => {
    const drop = () => setOptimistic(null);
    window.addEventListener('popstate', drop);
    return () => window.removeEventListener('popstate', drop);
  }, []);
  if (optimistic && optimistic.from !== query) setOptimistic(null);
  const layer = optimistic?.from === query ? optimistic.layer : parsed;
  // a click is a new history entry; a step with the keys replaces it (Back leaves the page's
  // layers, not each step), as the analysis page's keyboard steps
  const choose = (next: LayerId, replace = false) => {
    const url = nextAddress(window.location.pathname, window.location.search, next);
    if (url === null) return;
    if (replace) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
    setOptimistic({ from: query, layer: next });
  };
  return <Pipeline layer={layer} onLayer={choose} records={records} />;
}

/** The flow and the chosen layer's panel. `layer` is null before the address is read. */
function Pipeline({
  layer,
  onLayer,
  records,
}: {
  layer: LayerId | null;
  onLayer: (l: LayerId, replace?: boolean) => void;
  records: GoldenRecords;
}) {
  const t = useTranslations('pipeline');
  const panelId = 'cl-pipe-layer';
  // focus inside the panel when its content is replaced (Back / Forward to another layer) goes
  // to the chosen layer's tab instead of the page
  const focusInPanel = useRef(false);
  useLayoutEffect(() => {
    if (!layer || !focusInPanel.current) return;
    const a = document.activeElement;
    if (!a || a === document.body) document.getElementById(`cl-pipe-tab-${layer}`)?.focus();
  }, [layer]);
  return (
    <div className="cl-stack cl-pipe">
      <Flow layer={layer} onLayer={onLayer} panelId={panelId} records={records} />
      <section
        id={panelId}
        className="cl-panel cl-pipe__panel"
        role="tabpanel"
        aria-labelledby={layer ? `cl-pipe-tab-${layer}` : undefined}
        aria-busy={layer ? undefined : true}
        data-testid="layer-panel"
        data-layer={layer ?? ''}
        onFocus={() => (focusInPanel.current = true)}
        onBlur={(e) => {
          // focus that went nowhere (its element removed) still counts as inside
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node))
            focusInPanel.current = false;
        }}
      >
        {layer ? (
          <>
            <h2 className="cl-panel__title">{t(`layers.${layer}.title`)}</h2>
            <p className="cl-panel__cap">{t(`layers.${layer}.about`)}</p>
            {/* CDASH cells make no references; the provider stays so the tree does not change */}
            <RefProvider part={layer === 'adam' ? 'adam' : 'sdtm'}>
              <SpecView layer={layer} />
            </RefProvider>
            <ConformanceView layer={layer} />
          </>
        ) : (
          <div className="cl-pipe__reserve" aria-hidden="true" />
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- flow

function Flow({
  layer,
  onLayer,
  panelId,
  records,
}: {
  layer: LayerId | null;
  onLayer: (l: LayerId, replace?: boolean) => void;
  panelId: string;
  /** Record counts of the published seed: the width each count will take (T-3). */
  records: GoldenRecords;
}) {
  const t = useTranslations('pipeline');
  const format = useFormatter();
  const data = useData((s) => s.data);
  const conformance = useData((s) => s.conformance);
  const failed = useData((s) => s.status === 'error');
  // the conformance summary arrives with the checks, after the data (Step 55a)
  const checkFailed = useData((s) => s.status === 'error' || s.verify === 'failed');
  // each table's record count: SDTM and CDASH from the summary sent with ADaM (Step 56b)
  const tables: Record<LayerId, Record<string, number> | null> = {
    cdash: data ? data.summary.records.cdash : null,
    sdtm: data ? data.summary.records.sdtm : null,
    adam: data
      ? Object.fromEntries(Object.entries(data.adam.datasets).map(([k, r]) => [k, r.length]))
      : null,
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    const n = LAYER_IDS.length;
    const to =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? (i + 1) % n
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? (i - 1 + n) % n
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? n - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    const next = LAYER_IDS[to]!;
    onLayer(next, true);
    document.getElementById(`cl-pipe-tab-${next}`)?.focus();
  };
  const version: Record<LayerId, string> = {
    cdash: data
      ? t('flow.generator', { version: data.summary.cdashMeta.generatorVersion })
      : t('flow.forms', { count: SPECS.cdash.forms.length }),
    sdtm: t('flow.spec', { standard: SPECS.sdtm.standard, version: SPECS.sdtm.specVersion }),
    adam: t('flow.spec', { standard: SPECS.adam.standard, version: SPECS.adam.specVersion }),
  };
  return (
    <section className="cl-panel" aria-labelledby="pipe-flow-title">
      <header className="cl-panel__head">
        <h2 className="cl-panel__title" id="pipe-flow-title">
          {t('flow.title')}
        </h2>
      </header>
      <p className="cl-panel__cap">{t('flow.caption')}</p>
      <div className="cl-flow" role="tablist" aria-label={t('flow.label')} data-testid="flow">
        {LAYER_IDS.map((l, i) => {
          const sets = tables[l];
          const groups = conformance ? layerGroups(conformance.rules, l) : null;
          const sum = groups ? summarize(groups.flatMap((g) => g.rules)) : null;
          const on = l === layer;
          const rules =
            l === 'sdtm'
              ? t('flow.mapping', { count: SPECS.sdtm.rules.length })
              : l === 'adam'
                ? t('flow.derivation', { count: SPECS.adam.rules.length })
                : null;
          return (
            <Fragment key={l}>
              {rules ? (
                // drawn between the layers; the tab itself says it to screen readers
                <div className="cl-flow__arrow" aria-hidden="true" data-testid={`flow-arrow-${l}`}>
                  <span className="cl-flow__glyph cl-flow__glyph--h">→</span>
                  <span className="cl-flow__glyph cl-flow__glyph--v">↓</span>
                  <span className="cl-flow__rules">{rules}</span>
                </div>
              ) : null}
              {/* the card: a click anywhere on it chooses the layer (the tab's own click comes
                  here too); only the tab, the layer's name, is a control and a tab stop, so its
                  name is all its text (WCAG 2.5.3) and its role, rules, records and checks are
                  its description. The focus ring and the chosen state are drawn on the card. */}
              <div
                className={`cl-flow__layer${on ? ' is-on' : ''}`}
                onClick={() => onLayer(l)}
                data-layer={l}
              >
                <button
                  type="button"
                  role="tab"
                  id={`cl-pipe-tab-${l}`}
                  aria-selected={on}
                  aria-controls={panelId}
                  tabIndex={on || (layer === null && i === 0) ? 0 : -1}
                  className="cl-flow__tab"
                  onKeyDown={(e) => onKey(e, i)}
                  data-testid={`flow-${l}`}
                  aria-describedby={[
                    `cl-pipe-tab-${l}-role`,
                    rules ? `cl-pipe-tab-${l}-rules` : '',
                    `cl-pipe-tab-${l}-records`,
                    `cl-pipe-tab-${l}-conf`,
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  <span className="cl-flow__name" id={`cl-pipe-tab-${l}-name`}>
                    {t(`layers.${l}.name`)}
                  </span>
                </button>
                <span className="cl-flow__role" id={`cl-pipe-tab-${l}-role`}>
                  {t(`layers.${l}.role`)}
                </span>
                {rules ? (
                  <span className="cl-sr-only" id={`cl-pipe-tab-${l}-rules`}>
                    {rules}
                  </span>
                ) : null}
                <span className="cl-flow__fact" data-testid={`flow-${l}-version`}>
                  {version[l]}
                </span>
                <span
                  className="cl-flow__fact"
                  id={`cl-pipe-tab-${l}-records`}
                  data-testid={`flow-${l}-records`}
                >
                  {sets ? (
                    t('flow.records', {
                      layer: l,
                      datasets: Object.keys(sets).length,
                      records: Object.values(sets).reduce((a, n) => a + n, 0),
                    })
                  ) : (
                    <Pending width="14ch" failed={failed} />
                  )}
                </span>
                <span className="cl-flow__sets">
                  {sets
                    ? Object.entries(sets).map(([k, n]) => (
                        <span key={k} className="cl-flow__set" data-set={k} data-n={n}>
                          <code>{k}</code> {format.number(n)}
                        </span>
                      ))
                    : // the names come from the specification: the row keeps its room while the
                      // counts load (the layers below do not move, T-3); each placeholder is as wide
                      // as the published seed's count, so the row wraps as it will with the data
                      DATASETS[l].map((d) => {
                        const n = records[l][d.id];
                        return (
                          <span key={d.id} className="cl-flow__set">
                            <code>{d.id}</code>{' '}
                            {n === undefined || failed ? (
                              <Pending width="4ch" failed={failed} />
                            ) : (
                              <span className="cl-skeleton" aria-hidden="true">
                                <span className="cl-flow__ghost">{format.number(n)}</span>
                              </span>
                            )}
                          </span>
                        );
                      })}
                </span>
                <span
                  className="cl-flow__conf"
                  id={`cl-pipe-tab-${l}-conf`}
                  data-testid={`flow-${l}-conformance`}
                >
                  {sum ? <SummaryText sum={sum} /> : <Pending width="18ch" failed={checkFailed} />}
                </span>
              </div>
            </Fragment>
          );
        })}
      </div>
      <SpecCheck />
    </section>
  );
}

/** The specifications this page shows, fingerprinted here once (the page's own realm). */
let pageSpecs: SpecHashes | null = null;
export const pageSpecHashes = (): SpecHashes =>
  (pageSpecs ??= { sdtm: hashOf(SPECS.sdtm), adam: hashOf(SPECS.adam) });

/**
 * The page and the data worker run in two realms, each with its own copy of the specification
 * modules: the worker posts the fingerprints of the specifications it ran, and they must equal
 * the fingerprints of the ones shown here. (The CDASH form metadata is not executed by the
 * generator, so there is nothing to compare for it.) Exported for the unit tests.
 */
export function SpecCheck() {
  return <SpecCheckView ran={useData((s) => s.specs)} />;
}

/** The check, from the fingerprints the worker sent (null: not there yet). */
export function SpecCheckView({ ran }: { ran: SpecHashes | null }) {
  const t = useTranslations('pipeline');
  if (!ran) return null;
  const shown = pageSpecHashes();
  if (ran.sdtm === shown.sdtm && ran.adam === shown.adam) return null;
  return (
    <p className="cl-alert" role="alert" data-testid="spec-mismatch">
      {t('flow.specMismatch')}
    </p>
  );
}

function SummaryText({ sum }: { sum: Summary }) {
  const t = useTranslations('pipeline');
  const ok = sum.findings.ERROR === 0 && sum.findings.WARNING === 0;
  return (
    <span className={ok ? 'cl-pipe__ok' : 'cl-pipe__bad'} data-ok={ok}>
      {t('conf.summary', {
        rules: sum.rules,
        errors: sum.findings.ERROR,
        warnings: sum.findings.WARNING,
        info: sum.findings.INFO,
      })}
    </span>
  );
}

// ---------------------------------------------------------------- specification

function SpecView({ layer }: { layer: LayerId }) {
  const t = useTranslations('pipeline');
  const format = useFormatter();
  const sets = DATASETS[layer];
  const [picked, setPicked] = useState<{ layer: LayerId; id: string } | null>(null);
  const [text, setText] = useState('');
  const current = sets.find((d) => picked?.layer === layer && d.id === picked.id) ?? sets[0]!;
  const rows = useMemo(() => searchRows(current.rows, text), [current, text]);
  const cols = COLUMNS[layer];
  // columns with no value anywhere in this dataset are left out (they stay in the workbook)
  const shownCols = cols
    .map((key, j) => ({ key, j }))
    .filter(({ j }) => j === 0 || current.rows.some((r) => r[j] !== ''));
  const tablesId = `cl-pipe-spec-${layer}`;
  const searchId = useId();
  const onKey = (e: KeyboardEvent, i: number) => {
    const n = sets.length;
    const to =
      e.key === 'ArrowRight'
        ? (i + 1) % n
        : e.key === 'ArrowLeft'
          ? (i - 1 + n) % n
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? n - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    const id = sets[to]!.id;
    setPicked({ layer, id });
    document.getElementById(`cl-pipe-ds-${layer}-${id}`)?.focus();
  };
  return (
    <section className="cl-pipe__section" aria-labelledby="pipe-spec-title" data-testid="spec">
      <div className="cl-pipe__bar">
        <h3 className="cl-section__title" id="pipe-spec-title">
          {t(`layers.${layer}.specTitle`)}
        </h3>
        <ExportButton />
      </div>
      <p className="cl-panel__cap">{t(`layers.${layer}.specCaption`)}</p>
      <div className="cl-pipe__tools">
        <label className="cl-pipe__search" htmlFor={searchId}>
          <span>{t('spec.search')}</span>
          <input
            id={searchId}
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('spec.searchHint')}
            autoComplete="off"
            spellCheck={false}
            data-testid="spec-search"
          />
        </label>
      </div>
      <div
        className="cl-dt__tabs"
        role="tablist"
        aria-label={t(`layers.${layer}.datasets`)}
        data-testid="spec-datasets"
      >
        {sets.map((d, i) => {
          const on = d.id === current.id;
          const n = text ? searchRows(d.rows, text).length : d.rows.length;
          return (
            <button
              key={d.id}
              id={`cl-pipe-ds-${layer}-${d.id}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={tablesId}
              tabIndex={on ? 0 : -1}
              className="cl-dt__tab"
              title={d.label}
              onClick={() => setPicked({ layer, id: d.id })}
              onKeyDown={(e) => onKey(e, i)}
              data-dataset={d.id}
              data-count={n}
            >
              <span className="cl-dt__tabname">{d.id}</span>
              <span className="cl-dt__tabcount">{format.number(n)}</span>
            </button>
          );
        })}
      </div>
      <div
        id={tablesId}
        role="tabpanel"
        aria-labelledby={`cl-pipe-ds-${layer}-${current.id}`}
        className="cl-pipe__spec"
      >
        <p className="cl-pipe__what">
          <strong>
            <code>{current.id}</code> <span lang="en">{current.label}</span>
          </strong>
        </p>
        <dl className="cl-pipe__about" data-testid="spec-about">
          {current.about
            .filter(([, v]) => v !== '')
            .map(([k, v]) => (
              <div key={k}>
                <dt>{t(`spec.about.${k}`)}</dt>
                <dd lang="en">{v}</dd>
              </div>
            ))}
        </dl>
        <p className="cl-panel__cap" role="status" data-testid="spec-shown">
          {text
            ? t('spec.matching', { shown: rows.length, all: current.rows.length })
            : t('spec.count', { all: current.rows.length })}
        </p>
        <div
          className="cl-pipe__scroll"
          tabIndex={0}
          aria-label={t('spec.tableLabel', { id: current.id })}
        >
          <table
            className="cl-table cl-pipe__table"
            data-testid="spec-table"
            data-dataset={current.id}
          >
            <thead>
              <tr>
                {shownCols.map(({ key }) => (
                  <th key={key} scope="col" data-col={key}>
                    {t(`spec.col.${key}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody lang="en">
              {rows.map((r) => (
                <tr key={r[0]}>
                  {shownCols.map(({ key, j }) =>
                    j === 0 ? (
                      <th key={key} scope="row">
                        <code>{r[j]}</code>
                      </th>
                    ) : (
                      <td
                        key={key}
                        data-col={key}
                        className={MONO.has(key) ? 'cl-pipe__code' : undefined}
                      >
                        <RefCell
                          column={key}
                          text={r[j]!}
                          variable={`${current.id}.${r[0]}`}
                          idBase={`from-${layer}-${current.id}-${r[0]}-${key}`}
                        />
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 ? (
            <p className="cl-pipe__none" data-testid="spec-none">
              {t('spec.none', { text: text.trim() })}
            </p>
          ) : null}
        </div>
      </div>
      {layer !== 'cdash' ? <RefSection /> : null}
    </section>
  );
}

const MONO = new Set([
  'op',
  'source',
  'params',
  'byForm',
  'byKind',
  'ct',
  'ctWhere',
  'when',
  'rule',
  'type',
  'core',
]);

/** Builds the workbook on demand (the writer is loaded on the click) and saves it. */
function ExportButton() {
  const t = useTranslations('pipeline');
  const format = useFormatter();
  const [state, setState] = useState<
    { s: 'idle' } | { s: 'busy' } | { s: 'done'; bytes: number } | { s: 'failed'; detail: string }
  >({ s: 'idle' });
  const save = async () => {
    if (state.s === 'busy') return;
    setState({ s: 'busy' });
    try {
      const { xlsx, XLSX_TYPE } = await import('./xlsx');
      const bytes = xlsx(workbookSheets());
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: XLSX_TYPE }));
      const a = document.createElement('a');
      a.href = url;
      a.download = workbookName();
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setState({ s: 'done', bytes: bytes.length });
    } catch (e) {
      setState({ s: 'failed', detail: e instanceof Error ? e.message : String(e) });
    }
  };
  return (
    <div className="cl-pipe__export">
      <button
        type="button"
        className="cl-button"
        onClick={save}
        aria-disabled={state.s === 'busy' || undefined}
        data-testid="spec-export"
      >
        {t('spec.download')}
      </button>
      <span className="cl-panel__cap" role="status" data-testid="spec-export-status">
        {state.s === 'busy'
          ? t('spec.downloading')
          : state.s === 'done'
            ? t('spec.downloaded', {
                name: workbookName(),
                kb: format.number(state.bytes / 1024, { maximumFractionDigits: 0 }),
              })
            : state.s === 'failed'
              ? t('spec.downloadFailed', { detail: state.detail })
              : null}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------- conformance

function ConformanceView({ layer }: { layer: LayerId }) {
  const t = useTranslations('pipeline');
  const conformance = useData((s) => s.conformance);
  const failed = useData((s) => s.status === 'error');
  const verify = useData((s) => (s.status === 'ready' ? s.verify : null));
  const groups = conformance ? layerGroups(conformance.rules, layer) : null;
  return (
    <section
      className="cl-pipe__section"
      aria-labelledby="pipe-conf-title"
      data-testid="conformance-view"
    >
      <h3 className="cl-section__title" id="pipe-conf-title">
        {t('conf.title')}
      </h3>
      <p className="cl-panel__cap">{t('conf.caption')}</p>
      {groups && conformance ? (
        groups.map((g) => (
          <RuleGroup
            key={g.layer}
            title={t(`conf.group.${g.layer}`)}
            rules={g.rules}
            issues={conformance.issues}
            testid={`rules-${g.layer}`}
          />
        ))
      ) : failed ? (
        <p className="cl-panel__cap">{t('conf.failed')}</p>
      ) : verify === 'failed' ? (
        <p className="cl-panel__cap" data-testid="conf-check-failed">
          {t('conf.checkFailed')}
        </p>
      ) : verify === 'pending' ? (
        <p className="cl-panel__cap" data-testid="conf-checking">
          {t('conf.checking')}
        </p>
      ) : (
        <p className="cl-panel__cap">
          <Pending width="24ch" />
        </p>
      )}
    </section>
  );
}

/** The rules of one layer by severity, with their findings. Exported for the unit tests. */
export function RuleGroup({
  title,
  rules,
  issues,
  testid,
}: {
  title: string;
  rules: RuleResult[];
  issues: readonly Issue[];
  testid: string;
}) {
  const t = useTranslations('pipeline');
  const uid = useId();
  return (
    <div className="cl-pipe__group" data-testid={testid}>
      <h4 className="cl-pipe__gtitle">
        {title} <SummaryText sum={summarize(rules)} />
      </h4>
      {bySeverity(rules).map((g) => (
        <div key={g.severity} className="cl-pipe__sev" data-severity={g.severity}>
          <h5 className="cl-pipe__stitle" id={`${uid}-${g.severity}`}>
            {t(`conf.severity.${g.severity}`)}{' '}
            <span className="cl-pipe__n">{t('conf.ruleCount', { count: g.rules.length })}</span>
          </h5>
          <ScrollBox className="cl-pipe__scroll" labelledBy={`${uid}-${g.severity}`}>
            <table className="cl-table cl-pipe__rules">
              <thead>
                <tr>
                  <th scope="col">{t('conf.col.rule')}</th>
                  <th scope="col">{t('conf.col.description')}</th>
                  <th scope="col">{t('conf.col.result')}</th>
                </tr>
              </thead>
              {g.rules.map((r) => (
                <RuleRows key={r.id} rule={r} issues={issues} />
              ))}
            </table>
          </ScrollBox>
        </div>
      ))}
    </div>
  );
}

function RuleRows({ rule, issues }: { rule: RuleResult; issues: readonly Issue[] }) {
  const t = useTranslations('pipeline');
  const [open, setOpen] = useState(false);
  const state = ruleState(rule);
  const listId = `cl-pipe-f-${rule.id}`;
  const { shown, more } = findingsOf(issues, rule, ISSUE_CAP);
  return (
    <tbody data-rule={rule.id} data-state={state} data-issues={rule.issues}>
      <tr>
        <th scope="row">
          <code>{rule.id}</code>
        </th>
        <td lang="en">{rule.description}</td>
        <td className="cl-pipe__result">
          {state === 'found' || state === 'crashed' ? (
            <button
              type="button"
              className="cl-linkbtn"
              aria-expanded={open}
              aria-controls={open ? listId : undefined}
              onClick={() => setOpen((o) => !o)}
              data-testid="rule-toggle"
            >
              {state === 'crashed'
                ? t('conf.state.crashed')
                : t('conf.state.found', { count: rule.issues })}
            </button>
          ) : (
            <span className={state === 'passed' ? 'cl-pipe__ok' : 'cl-pipe__muted'}>
              {t(`conf.state.${state}`)}
            </span>
          )}
        </td>
      </tr>
      {open ? (
        <tr className="cl-pipe__findings">
          <td colSpan={3}>
            <ul id={listId} className="cl-pipe__flist" data-testid="findings">
              {shown.map((i, k) => (
                <li key={k} data-testid="finding">
                  <span className="cl-pipe__where">{place(i, t('conf.empty'))}</span>
                  <span lang="en">{i.message}</span>
                </li>
              ))}
            </ul>
            {more > 0 ? (
              <p className="cl-panel__cap" data-testid="findings-more">
                {t('conf.more', { count: more, shown: shown.length })}
              </p>
            ) : null}
          </td>
        </tr>
      ) : null}
    </tbody>
  );
}

const show = (v: Value, empty: string) => (v === null || v === '' ? empty : String(v));

/** Where a finding is: dataset · subject · record key · variable = value (the parts it has). */
function place(i: Issue, empty: string): string {
  const parts = [i.dataset, i.usubjid, i.key].filter((x): x is string => !!x);
  if (i.variable) parts.push(`${i.variable} = ${show(i.value, empty)}`);
  return parts.join(' · ');
}

// ---------------------------------------------------------------- dirty-data demonstration

type DemoState =
  | { s: 'idle' }
  | { s: 'running' }
  | { s: 'done'; result: DemoResult }
  | { s: 'failed'; detail: string };

function DemoPanel({ kinds, perKind }: { kinds: number; perKind: number }) {
  const t = useTranslations('pipeline');
  const live = useData((s) => s.conformance);
  const [state, setState] = useState<DemoState>({ s: 'idle' });
  const [said, setSaid] = useState('');
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);
  const injectRef = useRef<HTMLButtonElement>(null);
  const start = () => {
    if (state.s === 'running') return;
    setState({ s: 'running' });
    setSaid(t('demo.running'));
    const run = runDemo(INJECT_SEED);
    cancel.current = run.cancel;
    run.promise.then(
      (result) => {
        cancel.current = null;
        setState({ s: 'done', result });
        const found = result.detection.reduce((a, d) => a + d.found, 0);
        const places = result.detection.reduce((a, d) => a + d.places, 0);
        setSaid(t('demo.found', { found, places }));
      },
      (e: unknown) => {
        cancel.current = null;
        const detail = e instanceof Error ? e.message : String(e);
        setState({ s: 'failed', detail });
        setSaid(t('demo.failed', { detail }));
      },
    );
  };
  const reset = () => {
    setState({ s: 'idle' });
    setSaid(t('demo.cleared'));
    // the reset button goes away: the focus goes to the inject button
    injectRef.current?.focus();
  };
  return (
    <section
      className="cl-panel cl-pipe__demo"
      aria-labelledby="pipe-demo-title"
      data-testid="demo"
    >
      <header className="cl-panel__head">
        <h2 className="cl-panel__title" id="pipe-demo-title">
          {t('demo.title')}
        </h2>
      </header>
      <p className="cl-panel__cap" data-testid="demo-caption">
        {t('demo.caption', { kinds, perKind })}
      </p>
      <div className="cl-pipe__actions">
        <button
          ref={injectRef}
          type="button"
          className="cl-button"
          onClick={start}
          aria-disabled={state.s === 'running' || undefined}
          data-testid="demo-inject"
        >
          {state.s === 'running' ? t('demo.running') : t('demo.inject')}
        </button>
        {state.s === 'done' || state.s === 'failed' ? (
          <button type="button" className="cl-button" onClick={reset} data-testid="demo-reset">
            {t('demo.reset')}
          </button>
        ) : null}
      </div>
      <p className="cl-sr-only" aria-live="polite" data-testid="demo-live">
        {said}
      </p>
      {state.s === 'failed' ? (
        <p className="cl-alert" data-testid="demo-error">
          {t('demo.failed', { detail: state.detail })}
        </p>
      ) : null}
      {state.s === 'done' ? (
        <DemoResultView
          result={state.result}
          live={live ? { errors: live.errors, warnings: live.warnings } : null}
        />
      ) : null}
    </section>
  );
}

/** The result of one run. Exported for the unit tests. */
export function DemoResultView({
  result,
  live,
}: {
  result: DemoResult;
  live: { errors: number; warnings: number } | null;
}) {
  const t = useTranslations('pipeline');
  const found = result.detection.reduce((a, d) => a + d.found, 0);
  const places = result.detection.reduce((a, d) => a + d.places, 0);
  const empty = t('conf.empty');
  return (
    <div className="cl-pipe__result-block" data-testid="demo-result">
      <p data-testid="demo-summary">
        {t('demo.summary', {
          found,
          places,
          kinds: result.detection.length,
          errors: result.totals.ERROR,
          warnings: result.totals.WARNING,
          info: result.totals.INFO,
        })}
      </p>
      {live ? (
        <p className="cl-panel__cap" data-testid="demo-live-note">
          {t('demo.liveNote', live)}
        </p>
      ) : null}
      <ScrollBox className="cl-pipe__scroll" labelledBy="pipe-demo-title">
        <table className="cl-table cl-pipe__demo-table" data-testid="demo-table">
          <thead>
            <tr>
              <th scope="col">{t('demo.col.kind')}</th>
              <th scope="col">{t('demo.col.layer')}</th>
              <th scope="col">{t('demo.col.where')}</th>
              <th scope="col">{t('demo.col.expected')}</th>
              <th scope="col">{t('demo.col.found')}</th>
              <th scope="col">{t('demo.col.reported')}</th>
            </tr>
          </thead>
          <tbody>
            {result.detection.map((d) => {
              const mine = result.injected.filter((x) => x.kind === d.kind);
              const all = d.found === d.places;
              return (
                <tr key={d.kind} data-kind={d.kind} data-found={d.found} data-places={d.places}>
                  <th scope="row">{t(`demo.kinds.${d.kind}`)}</th>
                  <td>{t(`layers.${LAYER_OF[d.injectedIn]}.name`)}</td>
                  <td className="cl-pipe__code">
                    <ul className="cl-pipe__flist">
                      {mine.map((x, k) => (
                        <li key={k}>
                          {[x.dataset, x.usubjid, x.key].filter(Boolean).join(' · ')} · {x.variable}
                          : {show(x.before, empty)} → {show(x.after, empty)}
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td>
                    <code>{d.expectedRule}</code>
                  </td>
                  <td className={all ? 'cl-nowrap' : 'cl-nowrap cl-pipe__bad'}>
                    {t('demo.foundOf', { found: d.found, places: d.places })}
                  </td>
                  <td>
                    {d.rules.length ? (
                      d.rules.map((r) => (
                        <code key={r} className="cl-pipe__rule">
                          {r}
                        </code>
                      ))
                    ) : (
                      <span className="cl-pipe__bad">{t('demo.none')}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollBox>
      <p className="cl-panel__cap">{t('demo.seedNote', { seed: result.seed })}</p>
    </div>
  );
}

const LAYER_OF: Record<string, LayerId> = { CDASH: 'cdash', SDTM: 'sdtm', ADaM: 'adam' };
