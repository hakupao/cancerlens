'use client';

/**
 * The Inspector's content: the selected view of the page, with four tabs.
 * - Request: the request JSON, editable; Run (or Ctrl / Cmd + Enter) validates it with the
 *   engine and, if valid, re-runs the view. The group is the site's current group, shown
 *   read-only above the editor; a `group` written in the editor is dropped.
 * - Result: the engine's JSON, long lists folded.
 * - Performance: the stages of the last run and the page's data generation.
 * - Lineage: every field of the request, traced through the specifications.
 * Loaded on demand when the drawer opens.
 */
import { Tabs } from 'radix-ui';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useGroup } from '../data/group';
import { useData } from '../data/store';
import { useInspector } from '../shell/inspector';
import { RWD_PAGES, type PageKey } from '../shell/pages';
import { usedFields } from '../views/fields';
import { useViews, viewsOf, type InspectorTab, type ViewDef } from '../views/registry';
import { checkText, isSlow, MAX_REQUEST_TEXT, SLOW_RUN_MS, totalMs, type Problem } from './check';
import { JsonTree } from './JsonTree';
import { LineageView } from './LineageView';
import { RwdLineage } from './RwdLineage';
import { resultSummary, type Translate } from './summary';

const TABS: InspectorTab[] = ['request', 'result', 'performance', 'lineage'];

export function InspectorContent({ page }: { page: PageKey }) {
  const t = useTranslations('inspector');
  const defs = useViews((s) => s.defs);
  const order = useViews((s) => s.order);
  const selected = useViews((s) => s.selected);
  const select = useViews((s) => s.select);
  const tab = useViews((s) => s.tab);
  const setTab = useViews((s) => s.setTab);
  const focusTick = useInspector((s) => s.focusTick);
  const views = viewsOf({ defs, order }, page);
  const view = views.find((v) => v.id === selected) ?? views[0] ?? null;
  const list = useRef<HTMLDivElement>(null);

  // On open (and when a tile asks for it) focus goes to the active tab.
  useEffect(() => {
    if (!view) return;
    list.current?.querySelector<HTMLElement>('[role="tab"][data-state="active"]')?.focus();
  }, [focusTick, view?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!view) return <p>{t('empty')}</p>;
  if (view.data)
    return (
      <div className="cl-insp">
        <div className="cl-insp__head">
          {views.length > 1 ? (
            <label className="cl-insp__pick">
              <span className="cl-sr-only">{t('view')}</span>
              <select
                value={view.id}
                onChange={(e) => select(e.target.value)}
                data-testid="inspector-view"
              >
                {views.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="cl-insp__name">{view.title}</span>
          )}
        </div>
        <DataPanel
          view={view}
          data={view.data}
          cohort={!!view.data.cohort || RWD_PAGES.some((p) => p.key === page)}
        />
      </div>
    );
  return (
    <Tabs.Root
      className="cl-insp"
      value={tab}
      onValueChange={(v) => setTab(v as InspectorTab)}
      activationMode="automatic"
    >
      <div className="cl-insp__head">
        {views.length > 1 ? (
          <label className="cl-insp__pick">
            <span className="cl-sr-only">{t('view')}</span>
            <select
              value={view.id}
              onChange={(e) => select(e.target.value)}
              data-testid="inspector-view"
            >
              {views.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.title}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="cl-insp__name">{view.title}</span>
        )}
        <Tabs.List className="cl-tabs" aria-label={t('tabs')} ref={list}>
          {TABS.map((k) => (
            <Tabs.Trigger key={k} value={k} className="cl-tab" data-testid={`tab-${k}`}>
              {t(`tab.${k}`)}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <ViewActions view={view} />
      </div>
      <Tabs.Content value="request" className="cl-insp__panel">
        <RequestTab key={view.id} view={view} />
      </Tabs.Content>
      <Tabs.Content value="result" className="cl-insp__panel">
        <ResultTab view={view} />
      </Tabs.Content>
      <Tabs.Content value="performance" className="cl-insp__panel">
        <PerformanceTab view={view} />
      </Tabs.Content>
      <Tabs.Content value="lineage" className="cl-insp__panel">
        <LineageTab view={view} />
      </Tabs.Content>
    </Tabs.Root>
  );
}

/** A view without an engine request: what it is drawn from, read-only. A view of the cohort's
 * pages reads the cohort's analysis datasets: its variables are traced in the cohort's
 * specification, never the trial's. */
function DataPanel({
  view,
  data,
  cohort,
}: {
  view: ViewDef;
  data: NonNullable<ViewDef['data']>;
  cohort: boolean;
}) {
  const t = useTranslations('inspector');
  const group = useGroup((s) => s.group);
  return (
    <div className="cl-insp__panel" data-testid="inspector-data" data-view={view.id}>
      <p>{t(cohort ? 'dataView.rwdText' : 'dataView.text')}</p>
      <div className="cl-req__group">
        <div className="cl-req__label">{t('dataView.group')}</div>
        <pre className="cl-code cl-code--ro" data-testid="request-group" aria-readonly="true">
          {`"group": ${JSON.stringify(data.group ?? group, null, 2)}`}
        </pre>
      </div>
      <p>
        {t('dataView.fields')}{' '}
        {data.fields.map((f, i) => (
          <span key={f}>
            {i ? ', ' : ''}
            <code>{f}</code>
          </span>
        ))}
      </p>
      <p data-testid="inspector-data-rows">{t('dataView.rows', { n: data.rows })}</p>
      {cohort ? <RwdLineage fields={data.fields} /> : null}
    </div>
  );
}

function ViewActions({ view }: { view: ViewDef }) {
  const t = useTranslations('inspector');
  const run = useViews((s) => s.runs[view.id]);
  const [copied, setCopied] = useState(false);
  const json = () => JSON.stringify(run?.request ?? view.original, null, 2);
  return (
    <div className="cl-insp__actions">
      <button
        type="button"
        className="cl-textbtn"
        onClick={() => {
          void navigator.clipboard?.writeText(json()).then(
            () => setCopied(true),
            () => setCopied(false),
          );
        }}
      >
        {copied ? t('copied') : t('copy')}
      </button>
      <button
        type="button"
        className="cl-textbtn"
        onClick={() => {
          const blob = new Blob(
            [
              JSON.stringify(
                { request: run?.request ?? null, result: run?.result ?? null },
                null,
                2,
              ),
            ],
            { type: 'application/json' },
          );
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `${view.id}.json`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 0);
        }}
      >
        {t('download')}
      </button>
    </div>
  );
}

function RequestTab({ view }: { view: ViewDef }) {
  const t = useTranslations('inspector');
  const current = useGroup((s) => s.group);
  // a view that runs with its own group (the whole study, a subgroup) shows and checks that one
  const group = view.scope?.group ?? current;
  const edited = useViews((s) => s.edits[view.id]);
  const run = useViews((s) => s.runs[view.id]);
  const editor = useRef<HTMLTextAreaElement>(null);
  // errors that only the run can find (too many buckets, ...): shown under the editor too
  const runErrors = edited !== undefined && run && !run.result.ok ? run.result.errors : null;
  const edit = useViews((s) => s.edit);
  const restore = useViews((s) => s.restore);
  const body = edited ?? view.original;
  const pretty = JSON.stringify(body, null, 2);
  const [text, setText] = useState(pretty);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [dropped, setDropped] = useState(false);
  // The request changed elsewhere (restore, a page control): show it.
  const shown = useRef(pretty);
  useEffect(() => {
    if (shown.current !== pretty) {
      shown.current = pretty;
      setText(pretty);
      setProblem(null);
    }
  }, [pretty]);

  const runText = () => {
    const r = checkText(text, group);
    if (!r.ok) {
      setProblem(r.problem);
      return;
    }
    setProblem(null);
    setDropped(r.hadGroup);
    shown.current = JSON.stringify(r.body, null, 2);
    setText(shown.current);
    edit(view.id, r.body);
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      runText();
    }
  };
  const errId = `${view.id}-request-errors`;
  return (
    <div className="cl-req">
      <div className="cl-req__group">
        <div className="cl-req__label">
          {t(view.scope ? `groupScope.${view.scope.kind}` : 'groupReadOnly')}
        </div>
        <pre className="cl-code cl-code--ro" data-testid="request-group" aria-readonly="true">
          {`"group": ${JSON.stringify(group, null, 2)}`}
        </pre>
      </div>
      <div className="cl-req__edit">
        <label className="cl-req__label" htmlFor={`${view.id}-request`}>
          {t('requestLabel')}
        </label>
        <textarea
          ref={editor}
          id={`${view.id}-request`}
          className="cl-code cl-code--edit"
          value={text}
          spellCheck={false}
          onChange={(e) => {
            // A paste longer than the limit is refused at once and never laid out in the editor.
            const v = e.target.value;
            if (v.length > MAX_REQUEST_TEXT) setProblem({ kind: 'tooLarge', size: v.length });
            else setText(v);
          }}
          onKeyDown={onKey}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? errId : undefined}
          data-testid="request-editor"
        />
        {problem ? (
          <div className="cl-req__errors" id={errId} role="alert" data-testid="request-errors">
            <p>
              ⚠{' '}
              {t(`problem.${problem.kind}`, {
                size: problem.kind === 'tooLarge' ? problem.size : 0,
              })}
            </p>
            {problem.kind === 'engine' ? (
              <ul className="cl-errors">
                {problem.errors.slice(0, 50).map((e, i) => (
                  <li key={i} data-testid="request-error">
                    <code>{e.code}</code> <code>{e.path || '·'}</code> <span>{e.message}</span>
                  </li>
                ))}
              </ul>
            ) : problem.kind === 'parse' ? (
              <p>
                <code>{problem.message.slice(0, 300)}</code>
              </p>
            ) : null}
          </div>
        ) : null}
        {!problem && runErrors ? (
          <div className="cl-req__errors" role="alert" data-testid="run-errors">
            <p>⚠ {t('problem.run')}</p>
            <ul className="cl-errors">
              {runErrors.slice(0, 50).map((e, i) => (
                <li key={i}>
                  <code>{e.code}</code> <code>{e.path || '·'}</code> <span>{e.message}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {dropped && !problem ? <p className="cl-req__note">{t('groupDropped')}</p> : null}
        {view.related?.length ? (
          <div className="cl-req__related" data-testid="request-related">
            <div className="cl-req__label">{t('related', { n: view.related.length })}</div>
            {view.related.map((b, i) => (
              <pre key={i} className="cl-code cl-code--ro" aria-readonly="true">
                {JSON.stringify(b)}
              </pre>
            ))}
          </div>
        ) : null}
        <div className="cl-req__buttons">
          <button type="button" className="cl-button" onClick={runText} data-testid="request-run">
            {t('run')} <kbd>{t('runKey')}</kbd>
          </button>
          <button
            type="button"
            className="cl-textbtn"
            disabled={edited === undefined}
            onClick={() => {
              setDropped(false);
              restore(view.id);
              // the button turns disabled: keep the focus in the editor
              editor.current?.focus();
            }}
            data-testid="request-restore"
          >
            {t('restore')}
          </button>
          {edited !== undefined ? <span className="cl-modified">{t('modified')}</span> : null}
        </div>
      </div>
    </div>
  );
}

function ResultTab({ view }: { view: ViewDef }) {
  const t = useTranslations('inspector');
  const ts = useTranslations('inspector.summary');
  const pops = useTranslations('chart.populations');
  const format = useFormatter();
  const run = useViews((s) => s.runs[view.id]);
  if (!run) return <p>{t('noRun')}</p>;
  const r = run.result;
  return (
    <div className="cl-res">
      <p className="cl-res__key" data-testid="result-key">
        {r.ok
          ? resultSummary(
              r,
              ts as unknown as Translate,
              (p) => pops(p),
              (n) => format.number(n),
            )
          : t('resultErrors', { n: r.errors.length })}
        {r.ok && 'status' in r ? (
          <>
            {' · '}
            <code>status: {String((r as { status: string }).status)}</code>
          </>
        ) : null}
      </p>
      <JsonTree value={r} />
    </div>
  );
}

const ms = (x: number | null) => (x === null ? '–' : x.toFixed(1));

function PerformanceTab({ view }: { view: ViewDef }) {
  const t = useTranslations('inspector');
  const run = useViews((s) => s.runs[view.id]);
  const data = useData((s) => s.timing);
  if (!run) return <p>{t('noRun')}</p>;
  const tm = run.timing;
  const total = totalMs(tm);
  const slow = isSlow(tm);
  const r = run.result;
  const units =
    r.ok && r.type === 'aggregate' && typeof r.total.value === 'number' ? r.total.value : null;
  return (
    <div className="cl-perf">
      {slow ? (
        <p className="cl-perf__slow" data-testid="perf-slow">
          ⚠ {t('slow', { ms: SLOW_RUN_MS })}
        </p>
      ) : null}
      <table className="cl-table cl-perf__table" data-testid="perf-table">
        <thead>
          <tr>
            <th scope="col">{t('stage')}</th>
            <th scope="col" className="cl-num-cell">
              ms
            </th>
          </tr>
        </thead>
        <tbody>
          {(
            [
              ['validate', tm.validate],
              ['compute', tm.compute],
              ['convert', tm.convert],
              ['draw', tm.draw],
              ['total', total],
            ] as const
          ).map(([k, v]) => (
            <tr key={k} data-stage={k}>
              <th scope="row">{t(`stages.${k}`)}</th>
              <td className="cl-num-cell">{ms(v)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row">{t('groupSize')}</th>
            <td className="cl-num-cell">{r.ok ? r.group.count : '–'}</td>
          </tr>
          <tr>
            <th scope="row">{t('units')}</th>
            <td className="cl-num-cell">{units ?? '–'}</td>
          </tr>
        </tbody>
      </table>
      {data ? (
        <table className="cl-table cl-perf__table">
          <thead>
            <tr>
              <th scope="col">{t('dataStage')}</th>
              <th scope="col" className="cl-num-cell">
                ms
              </th>
            </tr>
          </thead>
          <tbody>
            {(
              [
                ['pipeline', data.pipeline],
                ['conformance', data.conformance],
                ['hash', data.hash],
                ['prepare', data.prepare],
                ['dataTotal', data.total],
              ] as const
            ).map(([k, v]) => (
              <tr key={k}>
                <th scope="row">{t(`stages.${k}`)}</th>
                <td className="cl-num-cell">{ms(v)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}

function LineageTab({ view }: { view: ViewDef }) {
  const run = useViews((s) => s.runs[view.id]);
  const request = run?.request ?? view.original;
  const param = typeof request['param'] === 'string' ? request['param'] : undefined;
  return <LineageView fields={usedFields(request)} param={param} />;
}
