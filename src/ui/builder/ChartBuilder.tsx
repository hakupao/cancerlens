'use client';

/**
 * The chart builder: the first tile of the Charts page. Its state is the address (`config.ts`):
 * every control writes it (a new history entry, so Back and Forward step through the charts),
 * and the page reads it back, so a reload or a copied link shows the same chart. The tile is a
 * `ViewTile` (view `charts-arm-bor`); the builder only hands it requests that run, so the tile
 * never shows the engine's own error text:
 * - a request that the data cannot count (too many bins, periods or cells) is shown at the
 *   control that causes it, and the tile keeps the last chart that could be drawn (or, when
 *   there is none, a sentence);
 * - a form that cannot draw the request is not offered (`formsFor`), with the reason; when
 *   another control makes the current form unavailable, the first available one is taken and
 *   that is read out.
 * A change of the chart is read out 600 ms after the controls stop changing.
 */
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { run } from '../../engine/aggregate/index.ts';
import { FieldPicker } from '../components/FieldPicker';
import { useGroup } from '../data/group';
import { useData } from '../data/store';
import { fieldSections, pickField, type FieldSection } from '../explore/fields.ts';
import { ErrorLine } from '../explore/Inputs';
import { compose, stripGroup, useViews, type Body } from '../views/registry';
import { ViewTile } from '../views/ViewTile';
import { AddToDashboard, type AddBlock } from './AddToDashboard';
import {
  binsFit,
  chartKey,
  decimal,
  DECIMAL,
  dimFields,
  DEFAULT_CONFIG,
  extentOf,
  factsOf,
  formsFor,
  INTERVALS,
  metricKind,
  metricsFor,
  niceWidth,
  normalizeDraw,
  orientable,
  PARAM_KEYS,
  readParams,
  runProblem,
  SOURCES,
  summaryFields,
  toBody,
  withWidths,
  writeParams,
  type AggForm,
  type Config,
  type Control,
  type Dim,
  type Draw,
  type MetricKind,
  type Source,
  widthFits,
} from './config.ts';
import { chartAnnounce, chartCaption, chartMethod, chartTitle, unitName } from './texts.ts';
import { useChartKit } from '../charts/useChartKit';

export const BUILDER_ID = 'charts-arm-bor';
const RESERVE = { wide: 385, mid: 410, narrow: 435 };
const ANNOUNCE_MS = 600;

type Spec = Pick<Config, 'source' | 'd1' | 'd2' | 'metric'>;

/** Write a configuration into the address, keeping parameters that are not the builder's. */
function navigate(c: Config, mode: 'push' | 'replace'): boolean {
  const q = new URLSearchParams(window.location.search);
  for (const k of PARAM_KEYS) q.delete(k);
  const own = new URLSearchParams(writeParams(c));
  for (const [k, v] of own) q.append(k, v);
  const s = q.toString();
  const url = `${window.location.pathname}${s ? `?${s}` : ''}`;
  if (`${window.location.pathname}${window.location.search}` === url) return false;
  if (mode === 'push') window.history.pushState(null, '', url);
  else window.history.replaceState(null, '', url);
  return true;
}

/** The placeholder before the address is read (the exported page has none): no default chart
 * is drawn first, and nothing is read out. */
export function BuilderPlaceholder() {
  return (
    <section className="cl-panel cl-tile" aria-busy="true" data-testid="builder-pending">
      <div className="cl-build__pending" />
      <div
        className="cl-tile__main cl-tile__main--reserve"
        style={
          {
            '--reserve-wide': `${RESERVE.wide}px`,
            '--reserve-mid': `${RESERVE.mid}px`,
            '--reserve-narrow': `${RESERVE.narrow}px`,
          } as React.CSSProperties
        }
      >
        <div className="cl-tile__skeleton" aria-hidden="true" />
      </div>
    </section>
  );
}

export function ChartBuilder() {
  const params = useSearchParams();
  return <Builder query={params.toString()} />;
}

function Builder({ query }: { query: string }) {
  const t = useTranslations('builder');
  const tc = useTranslations('chart');
  const names = useChartKit().labels.field;
  // a field as the lists name it: in the reader's language, as the chart does (U1); the list's
  // second line keeps the data page's label and the variable
  const nameOf = useCallback((id: string) => names(id, undefined, 'text'), [names]);
  const prepared = useData((s) => s.prepared);
  const group = useGroup((s) => s.group);
  const edited = useViews((s) => s.edits[BUILDER_ID] !== undefined);
  const restore = useViews((s) => s.restore);
  const uid = useId();

  const parsed = useMemo(() => readParams(new URLSearchParams(query)), [query]);
  // a change shows at once (a checkbox must not spring back), until the address it wrote is
  // read; any other change of the address (Back) wins
  const [optimistic, setOptimistic] = useState<{ from: string; config: Config } | null>(null);
  useEffect(() => {
    // Back or Forward before the router has read the change: the address wins at once
    const drop = () => setOptimistic(null);
    window.addEventListener('popstate', drop);
    return () => window.removeEventListener('popstate', drop);
  }, []);
  // the router has read an address since the change (the change itself, or a link back to the
  // page): the address wins from now on
  if (optimistic && optimistic.from !== query) setOptimistic(null);
  const config = optimistic && optimistic.from === query ? optimistic.config : parsed;
  const widthOf = useMemo(() => {
    if (!prepared) return null;
    const cache = new Map<string, number>();
    return (f: string) => {
      if (!cache.has(f)) cache.set(f, niceWidth(extentOf(prepared, f)));
      return cache.get(f)!;
    };
  }, [prepared]);
  const resolved = useMemo(() => withWidths(config, widthOf ?? (() => 1)), [config, widthOf]);
  const body = useMemo(() => toBody(resolved), [resolved]);
  const draw: Draw = useMemo(
    () => ({ form: config.form, orientation: config.orientation }),
    [config.form, config.orientation],
  );
  const key = useMemo(() => chartKey(body), [body]);

  // the request runs before the tile gets it: a run-time limit is shown at its control
  const check = useMemo(
    () => (prepared ? run(prepared, compose(body, group)) : null),
    [prepared, body, group],
  );
  const problem = check && !check.ok ? runProblem(check.errors, resolved) : null;
  const [lastGood, setLastGood] = useState<{ body: Body; draw: Draw; key: string } | null>(null);
  if (prepared && check?.ok && lastGood?.key !== `${key}|${draw.form}|${draw.orientation}`)
    setLastGood({ body, draw, key: `${key}|${draw.form}|${draw.orientation}` });
  const fallback = useMemo(
    () =>
      problem && lastGood && prepared && run(prepared, compose(lastGood.body, group)).ok
        ? lastGood
        : null,
    [problem, lastGood, prepared, group],
  );
  const shown = problem ? fallback : { body, draw };

  // a stale Inspector edit of this view (from an earlier visit) never overrides the address
  useLayoutEffect(() => restore(BUILDER_ID), [restore]);
  const shownKey = shown ? chartKey(shown.body) : '';
  useLayoutEffect(() => {
    if (shown) useViews.getState().setOriginal(BUILDER_ID, shown.body);
    // the request's canonical form is what matters, not the object
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownKey]);

  // ---------- read out ----------
  const [live, setLive] = useState('');
  // every change counts, also one that leaves the sentence as it was (direction, missing)
  const [rev, setRev] = useState(0);
  const changed = useRef(false);
  const fellBack = useRef<string | null>(null);
  const n = check?.ok ? check.group.count : null;
  const formName = (f: AggForm) => tc(`forms.${f}`);
  const sentence = problem
    ? t(`errors.${problem.key}`)
    : n !== null
      ? chartAnnounce(body, draw.form, n, t, formName, names)
      : null;
  useEffect(() => {
    if (!changed.current || sentence === null) return;
    const id = window.setTimeout(() => {
      changed.current = false;
      const pre = fellBack.current;
      fellBack.current = null;
      const text = pre ? t('twoSentences', { a: pre, b: sentence }) : sentence;
      // the same words as the last time still change the region (a zero-width space, every
      // other time), so a change of direction alone is read out too
      setLive((last) => (last === text ? `${text}\u200b` : text));
    }, ANNOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [sentence, rev, t]);

  // ---------- focus ----------
  const rootRef = useRef<HTMLDivElement>(null);
  /** Focus a control of the builder by selector (inside the controls). */
  const focusIn = (sel: string) => rootRef.current?.querySelector<HTMLElement>(sel)?.focus();
  /** The focused control before a change, to find it again when the tile and the note panel
   * swap (the controls are mounted anew there). */
  const lastFocus = useRef<string | null>(null);
  const rememberFocus = () => {
    const a = document.activeElement;
    const root = rootRef.current;
    if (!(a instanceof HTMLElement) || !root?.contains(a)) return void (lastFocus.current = null);
    const dim = a.closest<HTMLElement>('[data-testid^="builder-d"]')?.dataset['testid'];
    const own = a.dataset['testid'];
    lastFocus.current = own
      ? `${dim && dim !== own ? `[data-testid="${dim}"] ` : ''}[data-testid="${own}"]`
      : null;
  };
  useLayoutEffect(() => {
    const sel = lastFocus.current;
    if (!sel) return;
    const a = document.activeElement;
    if (a && a !== document.body && a.isConnected) return;
    lastFocus.current = null;
    focusIn(sel);
  });

  // ---------- changes ----------
  const widthSession = useRef(false);
  /** The configuration as it is now in the address: a handler never builds on a render that
   * an earlier change has not reached yet. */
  const latest = (): Config => readParams(new URLSearchParams(window.location.search));
  const apply = (next: Spec, want?: Draw, mode: 'push' | 'replace' = 'push') => {
    const now = latest();
    const asked = want ?? { form: now.form, orientation: now.orientation };
    const d = normalizeDraw(toBody(withWidths(next, widthOf ?? (() => 1))), asked);
    if (d.form !== asked.form)
      fellBack.current = t('fallback', { from: formName(asked.form), to: formName(d.form) });
    changed.current = true;
    // any control replaces an Inspector edit (as setOriginal does)
    restore(BUILDER_ID);
    rememberFocus();
    setRev((r) => r + 1);
    if (navigate({ ...next, ...d }, mode))
      setOptimistic({ from: query, config: { ...next, ...d } });
  };
  const specOf = (c: Config): Spec => ({
    source: c.source,
    d1: c.d1,
    d2: c.d2,
    metric: c.metric,
  });
  const spec = specOf(config);
  // a newly picked field shows its missing bucket
  const pick = (field: string): Dim => {
    const kind = factsOf(field)?.kind;
    return {
      field,
      missing: true,
      ...(kind === 'number' ? { width: widthOf?.(field) } : {}),
      ...(kind === 'date' ? { interval: 'month' as const } : {}),
    };
  };
  const setSource = (source: Source) => {
    const s = specOf(latest());
    const allowed = new Set(dimFields(source));
    const dims = [s.d1, s.d2].filter((d): d is Dim => !!d && allowed.has(d.field));
    const mk = metricKind(s.metric);
    const sums = summaryFields(source);
    const metric =
      mk === 'records' && source !== 'ADSL'
        ? s.metric
        : mk === 'summary' && sums.length
          ? {
              summary: sums.includes((s.metric as { summary: string }).summary)
                ? (s.metric as { summary: string }).summary
                : sums[0]!,
            }
          : ({ count: 'subjects' } as const);
    let d1 = dims[0] ?? null;
    if (!d1 && !('summary' in metric)) d1 = { ...DEFAULT_CONFIG.d1!, missing: true };
    apply({ source, d1, d2: dims[1] ?? null, metric });
  };
  const setMetric = (mk: MetricKind) => {
    const s = specOf(latest());
    const metric =
      mk === 'summary'
        ? { summary: summaryFields(s.source)[0]! }
        : ({ count: mk } as { count: 'subjects' | 'records' });
    const d1 = s.d1 ?? (mk === 'summary' ? null : { ...DEFAULT_CONFIG.d1!, missing: true });
    apply({ ...s, d1, metric });
  };
  /** Set a dimension (a new one, none, or a change of the one in the address). */
  const setDim = (
    n: 1 | 2,
    d: Dim | null | ((now: Dim) => Dim),
    mode: 'push' | 'replace' = 'push',
  ) => {
    const s = specOf(latest());
    const cur = n === 1 ? s.d1 : s.d2;
    const next = typeof d === 'function' ? (cur ? d(cur) : null) : d;
    if (typeof d === 'function' && !cur) return;
    if (n === 1) apply(next ? { ...s, d1: next } : { ...s, d1: s.d2, d2: null }, undefined, mode);
    else apply({ ...s, d2: next }, undefined, mode);
  };
  const swap = () => {
    const s = specOf(latest());
    apply({ ...s, d1: s.d2, d2: s.d1 });
  };
  const setSummary = (field: string) => apply({ ...specOf(latest()), metric: { summary: field } });
  const setDraw = (p: Partial<Draw>) => {
    const now = latest();
    apply(specOf(now), { form: now.form, orientation: now.orientation, ...p });
  };

  // ---------- controls ----------
  const errId = (c: Control) => (problem?.control === c ? `${uid}-err-${c}` : undefined);
  const errLine = (c: Control) =>
    problem?.control === c ? (
      <ErrorLine id={`${uid}-err-${c}`} text={t(`errors.${problem.key}`)} slot={c} />
    ) : null;
  const sectionsFor = (not: string | null): FieldSection[] => {
    const base = fieldSections(null);
    const own =
      spec.source === 'ADSL'
        ? []
        : [{ id: spec.source, fields: fieldSections(spec.source)[0]!.fields }];
    return [...own, ...base]
      .map((s) => ({ ...s, fields: s.fields.filter((f) => f.id !== not) }))
      .filter((s) => s.fields.length);
  };
  const summary = 'summary' in spec.metric;

  /** The width of dimension n fits this group but not the whole data (cannot be kept). */
  const unsaved = (n: 1 | 2) => {
    const d = n === 1 ? resolved.d1 : resolved.d2;
    return (
      !!prepared &&
      !problem &&
      !!d &&
      d.width !== undefined &&
      factsOf(d.field)?.kind === 'number' &&
      !widthFits(prepared, d.field, d.width)
    );
  };
  const dimControl = (n: 1 | 2) => {
    const d = n === 1 ? spec.d1 : spec.d2;
    const f = d ? pickField(d.field) : null;
    const kind = d ? factsOf(d.field)?.kind : null;
    const label = t(n === 1 ? 'd1' : 'd2');
    const labelId = `${uid}-d${n}`;
    const removable = n === 2 ? !!d : summary && !!d;
    return (
      <div className="cl-build__ctl" data-testid={`builder-d${n}`}>
        <span className="cl-build__label" id={labelId}>
          {label}
        </span>
        <FieldPicker
          field={f}
          sections={sectionsFor(n === 2 ? (spec.d1?.field ?? null) : (spec.d2?.field ?? null))}
          onPick={(id) => setDim(n, pick(id))}
          label={label}
          errId={errId(`d${n}`)}
          nameOf={nameOf}
        />
        {errLine(`d${n}`)}
        {!d && n === 2 ? <p className="cl-xnote">{t('none')}</p> : null}
        {!d && n === 1 ? <p className="cl-xnote">{t('noneD1')}</p> : null}
        {d ? (
          <div className="cl-build__opts">
            {kind === 'number' ? (
              <WidthBox
                key={`${n}:${d.field}`}
                value={(n === 1 ? resolved.d1 : resolved.d2)?.width ?? null}
                unit={f?.unit ?? null}
                errId={errId(`d${n}w`)}
                noteId={unsaved(n) ? `${uid}-note-d${n}w` : undefined}
                onFocus={() => (widthSession.current = false)}
                onBlur={() => (widthSession.current = false)}
                onCommit={(w) => {
                  const mode = widthSession.current ? 'replace' : 'push';
                  widthSession.current = true;
                  setDim(n, (x) => ({ ...x, width: w }), mode);
                }}
              />
            ) : null}
            {kind === 'date' ? (
              <label className="cl-build__opt">
                <span>{t('interval')}</span>
                <select
                  className="cl-xin cl-xin--auto"
                  value={d.interval ?? 'month'}
                  onChange={(e) =>
                    setDim(n, (x) => ({ ...x, interval: e.target.value as Dim['interval'] }))
                  }
                  {...(errId(`d${n}i`)
                    ? { 'aria-invalid': true, 'aria-describedby': errId(`d${n}i`) }
                    : {})}
                  data-testid={`builder-d${n}-interval`}
                >
                  {INTERVALS.map((i) => (
                    <option key={i} value={i}>
                      {t(`intervals.${i}`)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {!factsOf(d.field)?.noMissing ? (
              <label className="cl-check">
                <input
                  type="checkbox"
                  checked={d.missing}
                  onChange={(e) => {
                    const missing = e.target.checked;
                    setDim(n, (x) => ({ ...x, missing }));
                  }}
                  data-testid={`builder-d${n}-missing`}
                />
                {t('missing')}
              </label>
            ) : null}
            {n === 2 ? (
              <button type="button" className="cl-textbtn" onClick={swap} aria-label={t('swap')}>
                {t('swapShort')}
              </button>
            ) : null}
            {removable ? (
              <button
                type="button"
                className="cl-textbtn"
                onClick={() => {
                  // the button goes with the dimension: the focus stays on its picker
                  focusIn(`[data-testid="builder-d${n}"] [data-testid="x-field"]`);
                  setDim(n, null);
                }}
                data-testid={`builder-d${n}-clear`}
              >
                {n === 2 ? t('clearD2') : t('clearD1')}
              </button>
            ) : null}
          </div>
        ) : null}
        {errLine(`d${n}w`)}
        {unsaved(n) ? (
          <p className="cl-xnote" id={`${uid}-note-d${n}w`} data-testid="builder-width-note">
            {t('widthNotKept')}
          </p>
        ) : null}
        {errLine(`d${n}i`)}
      </div>
    );
  };

  const states = formsFor(body);
  const formSwitch = (
    <FormSwitch
      states={states}
      draw={draw}
      onForm={(form) => setDraw({ form })}
      onOrientation={(o) => setDraw({ orientation: o })}
    />
  );

  const controls: ReactNode = (
    <>
      <div
        className="cl-build"
        data-testid="builder"
        role="group"
        aria-label={t('controls')}
        ref={rootRef}
      >
        {edited ? (
          <p className="cl-build__edited" data-testid="builder-edited">
            {t('edited')}{' '}
            <button
              type="button"
              className="cl-textbtn"
              onClick={() => {
                // the line goes away: the focus goes to the first control
                focusIn('[data-testid="builder-source"]');
                restore(BUILDER_ID);
              }}
              data-testid="builder-restore"
            >
              {t('restore')}
            </button>
          </p>
        ) : null}
        <div className="cl-build__ctl">
          <label className="cl-build__label" htmlFor={`${uid}-src`}>
            {t('source')}
          </label>
          <select
            id={`${uid}-src`}
            className="cl-xin"
            value={spec.source}
            onChange={(e) => setSource(e.target.value as Source)}
            data-testid="builder-source"
          >
            {SOURCES.map((s) => (
              <option key={s} value={s}>
                {t(`sources.${s}`)}
              </option>
            ))}
          </select>
        </div>
        {dimControl(1)}
        {dimControl(2)}
        <div className="cl-build__ctl">
          <label className="cl-build__label" htmlFor={`${uid}-m`}>
            {t('metric')}
          </label>
          <select
            id={`${uid}-m`}
            className="cl-xin"
            value={metricKind(spec.metric)}
            onChange={(e) => setMetric(e.target.value as MetricKind)}
            data-testid="builder-metric"
          >
            {metricsFor(spec.source).map((m) => (
              <option key={m} value={m}>
                {t(`metrics.${m}`)}
              </option>
            ))}
          </select>
          {summary ? (
            <label className="cl-build__opt cl-build__opt--block">
              <span>{t('summaryField')}</span>
              <select
                className="cl-xin"
                value={(spec.metric as { summary: string }).summary}
                onChange={(e) => setSummary(e.target.value)}
                data-testid="builder-summary"
              >
                {summaryFields(spec.source).map((id) => {
                  const f = pickField(id);
                  return (
                    <option key={id} value={id}>
                      {f ? `${nameOf(id)} (${f.variable})` : id}
                    </option>
                  );
                })}
              </select>
            </label>
          ) : null}
        </div>
      </div>
      {formSwitch}
    </>
  );

  // a width that fits this group but not the whole data: drawn here, not kept on the dashboard
  const tooFine = !!prepared && !problem && !binsFit(prepared, body);
  const block: AddBlock = !prepared
    ? 'loading'
    : edited
      ? 'edited'
      : problem
        ? 'error'
        : tooFine
          ? 'tooFine'
          : null;
  const busy = useBusy(shown?.body ?? null);
  const texts = {
    title: (b: Body) => chartTitle(b, t, names),
    caption: (b: Body) => chartCaption(b, t, names),
    method: (b: Body) => chartMethod(b, t),
  };
  return (
    <div className="cl-build-wrap" aria-busy={busy || undefined} data-busy={busy || undefined}>
      {shown || !prepared ? (
        <ViewTile
          id={BUILDER_ID}
          page="charts"
          kind="aggregate"
          dest="charts"
          title={texts.title}
          caption={texts.caption}
          method={texts.method}
          original={(shown ?? { body }).body}
          draw={(shown ?? { draw }).draw}
          controls={controls}
          actions={<AddToDashboard spec={{ view: 'chart', body, draw }} block={block} />}
          switchInHead
          height={340}
          reserve={RESERVE}
        />
      ) : (
        <section
          className="cl-panel cl-tile"
          aria-labelledby={`${uid}-note-title`}
          data-testid="builder-note"
        >
          <header className="cl-panel__head">
            <h2 className="cl-panel__title" id={`${uid}-note-title`}>
              {chartTitle(body, t, names)}
            </h2>
          </header>
          <p className="cl-panel__cap">{chartCaption(body, t, names)}</p>
          <div className="cl-tile__bar">{controls}</div>
          <p className="cl-tile__note" data-testid="builder-cannot">
            {t('cannotDraw')}
          </p>
        </section>
      )}
      <p className="cl-sr-only" aria-live="polite" data-testid="builder-live">
        {live}
      </p>
      {busy ? <span className="cl-sr-only">{t('busy')}</span> : null}
    </div>
  );
}

/** True from a change of the request until the tile has run it (and drawn it, when it is drawn). */
function useBusy(body: Body | null): boolean {
  const run = useViews((s) => s.runs[BUILDER_ID]);
  const want = body ? chartKey(body) : '';
  if (!body || !run) return false;
  const ran = chartKey(stripGroup(run.request).body);
  return ran !== want || run.timing.convert === null;
}

/** The bin width box: what is typed is kept; a number above 0 is passed on at once, anything
 * else is marked with what to type. */
function WidthBox({
  value,
  unit,
  errId,
  noteId,
  onCommit,
  onFocus,
  onBlur,
}: {
  value: number | null;
  unit: string | null;
  errId: string | undefined;
  /** A note under the box (a width the dashboard cannot keep). */
  noteId?: string;
  onCommit: (w: number) => void;
  onFocus: () => void;
  onBlur: () => void;
}) {
  const t = useTranslations('builder');
  const id = useId();
  const [text, setText] = useState(value === null ? '' : decimal(value));
  const [seen, setSeen] = useState(value);
  // the width changed from elsewhere (Back, a link): show it, unless it is what is typed
  if (value !== seen) {
    setSeen(value);
    if (Number(text) !== value) setText(value === null ? '' : decimal(value));
  }
  const bad =
    text.trim() !== '' && !DECIMAL.test(text.trim())
      ? true
      : text.trim() === '' || !(Number(text) > 0);
  const own = bad ? `${id}-err` : undefined;
  const describedBy = [own, errId, noteId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="cl-build__opt cl-build__opt--width">
      <label htmlFor={id}>{unit ? t('widthUnit', { unit: unitName(unit, t) }) : t('width')}</label>
      <input
        id={id}
        className="cl-xin cl-xin--num"
        inputMode="decimal"
        value={text}
        onFocus={onFocus}
        onBlur={onBlur}
        onChange={(e) => {
          const v = e.target.value;
          setText(v);
          const s = v.trim();
          if (DECIMAL.test(s) && Number(s) > 0) onCommit(Number(s));
        }}
        aria-invalid={bad || !!errId || undefined}
        aria-describedby={describedBy}
        data-testid="builder-width"
      />
      {bad ? <ErrorLine id={`${id}-err`} text={t('errors.width')} slot="width" /> : null}
    </div>
  );
}

function FormSwitch({
  states,
  draw,
  onForm,
  onOrientation,
}: {
  states: ReturnType<typeof formsFor>;
  draw: Draw;
  onForm: (f: AggForm) => void;
  onOrientation: (o: Draw['orientation']) => void;
}) {
  const t = useTranslations('builder');
  const tc = useTranslations('chart');
  const uid = useId();
  const [hint, setHint] = useState<AggForm | null>(null);
  const hinted = states.find((s) => s.form === hint && !s.ok);
  const hasDirection = orientable(draw.form);
  return (
    <div className="cl-build__forms">
      <div className="cl-seg" role="group" aria-label={tc('formLabel')} data-testid="form-switch">
        {states.map((s) => (
          <button
            key={s.form}
            type="button"
            aria-pressed={draw.form === s.form}
            aria-disabled={s.ok ? undefined : true}
            aria-describedby={s.ok ? undefined : `${uid}-why-${s.form}`}
            title={s.ok ? undefined : t(`why.${s.reason}`)}
            data-form={s.form}
            onClick={() => (s.ok ? onForm(s.form) : setHint(s.form))}
            onFocus={() => setHint(s.ok ? null : s.form)}
            onMouseEnter={() => setHint(s.ok ? null : s.form)}
            onMouseLeave={() => setHint(null)}
            onBlur={() => setHint(null)}
          >
            {tc(`forms.${s.form}`)}
          </button>
        ))}
      </div>
      {states
        .filter((s) => !s.ok)
        .map((s) => (
          <span key={s.form} id={`${uid}-why-${s.form}`} className="cl-sr-only">
            {t(`why.${s.reason}`)}
          </span>
        ))}
      <div className="cl-seg" role="group" aria-label={tc('orientationLabel')}>
        {(['v', 'h'] as const).map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={draw.orientation === o}
            aria-disabled={hasDirection ? undefined : true}
            aria-describedby={hasDirection ? undefined : `${uid}-why-direction`}
            title={
              hasDirection ? undefined : t('why.direction', { form: tc(`forms.${draw.form}`) })
            }
            data-orientation={o}
            onClick={() => (hasDirection ? onOrientation(o) : undefined)}
          >
            {tc(`orientation.${o}`)}
          </button>
        ))}
      </div>
      {hasDirection ? null : (
        <span id={`${uid}-why-direction`} className="cl-sr-only">
          {t('why.direction', { form: tc(`forms.${draw.form}`) })}
        </span>
      )}
      <p className="cl-build__why" data-testid="form-why" aria-hidden="true">
        {hinted ? `${tc(`forms.${hinted.form}`)}: ${t(`why.${hinted.reason}`)}` : null}
      </p>
    </div>
  );
}
