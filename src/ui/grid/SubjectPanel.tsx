'use client';

/**
 * The subject panel: one subject's case report. The head gives the subject id, the arm (when
 * randomized, with the site's arm colour and marker) and a few facts from ADSL; the body lists
 * a timeline (randomized subjects; ../timeline/PanelTimeline.tsx), then the CDASH forms by visit
 * (./caseReport.ts). The head's facts are named from the dictionary (`fields.*`, `values.*`), each
 * code beside its name where the name is not the value itself (the best overall response:
 * "Partial response (PR)"; the populations by name alone, D58 ⑧); the visits by their names as
 * the timeline gives them (`visitName`); the forms' values are the data as stored, their
 * headings from the dictionary.
 */
import { useMessages, useTranslations } from 'next-intl';
import { requireNamespaces } from '../../i18n/scopes';
import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { fieldNames } from '../components/useFieldNames';
import { textWidth } from '../charts/measure';
import { visitName, type Named, type Translate } from '../timeline/describe';
import { panelHeight } from '../timeline/estimate';
import { Failed, Loading, loader, useCode, useFocusAfterRetry } from '../timeline/load';
import { CloseIcon } from '../components/icons';
import { ArmMarker } from '../components/ArmMarker';
import { caseReport, SHOWN_EXCEPT, type FormBlock, type VisitBlock } from './caseReport';
import { LayersWait } from './LayersWait';
import type { Row } from './columns';
import { tableKey, type GridData } from './dataset';
import { cellText } from './model';

/** The timeline section's code, loaded when a randomized subject's panel first opens
 * (../timeline/load.tsx). */
const panelTimelineCode = loader(() => import('../timeline/PanelTimeline'));

const shown = (f: FormBlock) => f.table.meta.columns.filter((c) => !SHOWN_EXCEPT.has(c.name));

function Value({ v }: { v: string }) {
  const t = useTranslations('grid.cell');
  return v === '' ? (
    <span className="cl-cell__na">
      <span aria-hidden="true">—</span>
      <span className="cl-sr-only">{t('missing')}</span>
    </span>
  ) : (
    <>{v}</>
  );
}

function Form({ f, onForm }: { f: FormBlock; onForm: (table: string) => void }) {
  const t = useTranslations('grid.panel');
  const cols = shown(f);
  const rows = f.rows.map((i) => f.table.index.rows[i]!);
  return (
    <section className="cl-crf__form" data-form={f.table.meta.table} data-records={f.rows.length}>
      <h4 className="cl-crf__formhead">
        <button
          type="button"
          className="cl-linkbtn"
          onClick={() => onForm(f.table.meta.table)}
          title={t('openForm', { form: f.table.meta.table })}
        >
          <code>{f.table.meta.table}</code> {f.table.meta.label}
        </button>
      </h4>
      {rows.length === 1 ? (
        <dl className="cl-crf__fields">
          {cols.map((c) => (
            <div key={c.name} className="cl-crf__field" data-field={c.name}>
              <dt title={c.name}>{c.label}</dt>
              <dd data-v={cellText(c, rows[0]![c.name])}>
                <Value v={cellText(c, rows[0]![c.name])} />
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="cl-crf__scroll">
          <table className="cl-table cl-crf__table">
            <thead>
              <tr>
                {cols.map((c) => (
                  <th key={c.name} scope="col" title={c.name}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>
                  {cols.map((c) => (
                    <td key={c.name} data-field={c.name} data-v={cellText(c, r[c.name])}>
                      <Value v={cellText(c, r[c.name])} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Visit({
  v,
  name,
  open,
  onToggle,
  onForm,
}: {
  v: VisitBlock;
  /** The visit's name in the reader's language (as the timeline's event table names it). */
  name: string;
  open: boolean;
  onToggle: () => void;
  onForm: (table: string) => void;
}) {
  const t = useTranslations('grid.panel');
  return (
    <section className="cl-crf__visit" data-visit={v.visit}>
      <h3 className="cl-crf__visithead">
        <button type="button" aria-expanded={open} onClick={onToggle} className="cl-crf__toggle">
          <span className="cl-grid__caret" aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
          <span className="cl-crf__visitname">{name}</span>
          {v.date ? <span className="cl-crf__date">{v.date}</span> : null}
          {!open ? (
            <span className="cl-crf__count">{t('forms', { count: v.forms.length })}</span>
          ) : null}
        </button>
      </h3>
      {open ? v.forms.map((f) => <Form key={f.table.meta.table} f={f} onForm={onForm} />) : null}
    </section>
  );
}

export const SubjectPanel = forwardRef<
  HTMLElement,
  {
    grid: GridData;
    /** SDTM and CDASH could not be had (`grid.layers` says whether they are there). */
    layersFailed: boolean;
    usubjid: string;
    narrow: boolean;
    onClose: () => void;
    onForm: (table: string) => void;
  }
>(function SubjectPanel({ grid, layersFailed, usubjid, narrow, onClose, onForm }, ref) {
  const t = useTranslations('grid.panel');
  const tl = useTranslations('timeline.panel');
  const tt = useTranslations('timeline');
  const report = useMemo(() => caseReport(grid, usubjid), [grid, usubjid]);
  const adsl = grid.byKey.get(tableKey('adam', 'ADSL'))!;
  const facts: Row | null = adsl.index.rows[adsl.index.bySubject.get(usubjid)?.[0] ?? -1] ?? null;
  const [open, setOpen] = useState<Set<string>>(() => new Set(['SCREENING']));
  const body = useRef<HTMLDivElement>(null);
  const randomized = !!facts && typeof facts['RANDDT'] === 'number';
  const code = useCode(panelTimelineCode, randomized);
  // after a retry the button is gone: the focus goes to the section's heading
  const timelineHead = useRef<HTMLHeadingElement>(null);
  const focusHead = useCallback(() => timelineHead.current?.focus(), []);
  // the section's width, for the height of the block shown while the code loads
  const section = useRef<HTMLElement>(null);
  const [sectionW, setSectionW] = useState(400);
  useLayoutEffect(() => {
    const el = section.current;
    if (!el) return;
    const measure = () => setSectionW(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
    // the section is there once SDTM and CDASH are
  }, [grid.layers]);
  useFocusAfterRetry(code, focusHead);
  // the canvas measures with a fallback face until the page's fonts are there: when they arrive
  // after the panel opened, render again so that the block's height is measured with them
  const [, setFontsDone] = useState(0);
  useEffect(() => {
    const fonts = document.fonts;
    if (!fonts) return;
    let live = true;
    const again = () => {
      if (live) setFontsDone((n) => n + 1);
    };
    void fonts.ready.then(again);
    fonts.addEventListener('loadingdone', again);
    return () => {
      live = false;
      fonts.removeEventListener('loadingdone', again);
    };
  }, []);
  const rowsOf = (layer: 'adam' | 'sdtm', table: string) => {
    const x = grid.byKey.get(tableKey(layer, table))!;
    return (x.index.bySubject.get(usubjid) ?? []).map((i) => x.index.rows[i]!);
  };
  const ovr = useMemo(
    () => rowsOf('adam', 'ADRS').filter((r) => r['PARAMCD'] === 'OVR'),
    // the rows of one subject of one data load
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [grid, usubjid],
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sv = useMemo(() => rowsOf('sdtm', 'SV'), [grid, usubjid]);
  /** A visit tick of the timeline: open that visit's block and bring it into view. */
  const showVisit = (visit: string) => {
    setOpen((o) => new Set(o).add(visit));
    requestAnimationFrame(() => {
      const head = [...(body.current?.querySelectorAll<HTMLElement>('.cl-crf__visit') ?? [])].find(
        (el) => el.dataset['visit'] === visit,
      );
      head?.scrollIntoView({ block: 'start' });
      head?.querySelector<HTMLElement>('.cl-crf__toggle')?.focus({ preventScroll: true });
    });
  };
  const [prev, setPrev] = useState(usubjid);
  if (prev !== usubjid) {
    setPrev(usubjid);
    setOpen(new Set(['SCREENING']));
  }
  const all = [...report.visits, ...report.contacts].map((v) => v.visit);
  const toggle = (k: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const fact = (k: string, v: ReactNode) => (
    <div className="cl-crf__fact">
      <dt>{t(k)}</dt>
      <dd>{v}</dd>
    </div>
  );
  const s = (k: string) =>
    facts && facts[k] !== null && facts[k] !== undefined ? String(facts[k]) : '';
  // an ADSL value by its name in the dictionary, else as stored
  const messages = useMessages() as Record<string, unknown>;
  requireNamespaces(messages, ['fields', 'values']);
  const dict = (ns: 'values', k: string): Record<string, unknown> => {
    const own = (messages[ns] as Record<string, unknown> | undefined)?.[`ADSL_${k}`];
    return typeof own === 'object' && own !== null ? (own as Record<string, unknown>) : {};
  };
  const v = (k: string) => {
    // message keys cannot hold '.', so the dictionary writes one as '_' (charts/labels.ts)
    const name = dict('values', k)[s(k).replace(/\./g, '_')];
    return typeof name === 'string' ? name : s(k);
  };
  const fieldName = (k: string) => {
    const name = (messages['fields'] as Record<string, unknown> | undefined)?.[`ADSL_${k}`];
    return typeof name === 'string' ? name : k;
  };
  // a visit by the name the timeline gives it (the dictionary's, else as stored)
  const named: Named = (field, x) => fieldNames(messages).value(field, x) ?? x;
  // a text's width in the event table's font (14 px; the dates in the mono face), for the
  // height of the block shown while the timeline's code loads
  const measure = (text: string, mono = false) =>
    textWidth(
      text,
      14,
      400,
      getComputedStyle(document.documentElement).getPropertyValue(
        mono ? '--cl-font-mono' : '--cl-font-sans',
      ),
    );
  const arm = s('TRT01P');
  // a population by its name (D58 ⑧: no flag codes)
  const pops = ['ITTFL', 'SAFFL', 'RSEVALFL']
    .filter((k) => facts?.[k] === 'Y')
    .map((k) => fieldName(k));
  // the best overall response and its confirmed version (ADRS BOR / CBOR), by name with the code
  // (D58 ⑤); a patient outside the response-evaluable population has none to report
  const bor = (() => {
    if (facts?.['RANDFL'] !== 'Y') return null;
    if (facts['RSEVALFL'] !== 'Y') return t('borOutside');
    const rows = rowsOf('adam', 'ADRS');
    const of = (cd: string) => {
      const code = rows.find((r) => r['PARAMCD'] === cd)?.['AVALC'];
      if (typeof code !== 'string' || code === '') return '—';
      const name = fieldNames(messages).value('ADRS.AVALC', code);
      return name ? t('borValue', { name, code }) : code;
    };
    return t('borOf', { bor: of('BOR'), cbor: of('CBOR') });
  })();
  return (
    <aside
      ref={ref}
      className="cl-subject"
      aria-labelledby="cl-subject-title"
      tabIndex={-1}
      data-testid="subject-panel"
      data-subject={usubjid}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <header className="cl-subject__head">
        <div className="cl-subject__bar">
          {narrow ? (
            <button type="button" className="cl-linkbtn" onClick={onClose} data-testid="panel-back">
              ← {t('back')}
            </button>
          ) : (
            <span className="cl-subject__kicker">{t('title')}</span>
          )}
          <button
            type="button"
            className="cl-icon-btn"
            aria-label={t('close')}
            onClick={onClose}
            data-testid="panel-close"
          >
            <CloseIcon />
          </button>
        </div>
        <h2 id="cl-subject-title" className="cl-subject__id">
          {usubjid}
        </h2>
        {arm ? (
          <p className="cl-subject__arm">
            <ArmMarker style={grid.colours.armStyle[arm]} /> {v('TRT01P')}
          </p>
        ) : (
          <p className="cl-subject__arm">{t('notRandomized')}</p>
        )}
        <dl className="cl-crf__facts">
          {fact(
            'ageSex',
            `${s('AGEU') === 'YEARS' ? t('ageYears', { age: s('AGE') }) : `${s('AGE')} ${s('AGEU')}`} · ${v('SEX')}`,
          )}
          {fact('site', t('siteOf', { country: v('COUNTRY'), site: s('SITEID') }))}
          {fact('populations', pops.length ? pops.join(' · ') : '—')}
          {bor === null ? null : fact('bor', <span data-testid="panel-bor">{bor}</span>)}
          {facts?.['RANDFL'] === 'Y'
            ? fact(
                'status',
                t('statusOf', {
                  treatment: `${v('EOTSTT') || '—'}${s('DCTREAS') ? t('because', { reason: v('DCTREAS') }) : ''}`,
                  study: `${v('EOSSTT')}${s('DCSREAS') ? t('because', { reason: v('DCSREAS') }) : ''}`,
                }),
              )
            : fact('screenFail', v('SCRFREAS') || '—')}
        </dl>
      </header>
      <div className="cl-subject__tools">
        <button type="button" className="cl-linkbtn" onClick={() => setOpen(new Set(all))}>
          {t('expandAll')}
        </button>
        <button type="button" className="cl-linkbtn" onClick={() => setOpen(new Set())}>
          {t('collapseAll')}
        </button>
      </div>
      <div className="cl-subject__body" ref={body}>
        {/* the timeline and the case report read SV and the CDASH forms (Step 56b: on request) */}
        {grid.layers ? null : <LayersWait failed={layersFailed} testId="panel-layers" />}
        {grid.layers ? (
          <>
            <section className="cl-ptl__section" data-testid="panel-timeline-section" ref={section}>
              <h3 className="cl-crf__section" ref={timelineHead} tabIndex={-1}>
                {tl('title')}
              </h3>
              {!randomized ? null : code.state === 'ready' ? (
                <code.mod.default
                  adsl={facts!}
                  ovr={ovr}
                  sv={sv}
                  armStyle={grid.colours.armStyle}
                  onVisit={showVisit}
                />
              ) : code.state === 'failed' ? (
                <Failed
                  onRetry={code.retry}
                  timedOut={code.timedOut}
                  testId="panel-timeline-failed"
                />
              ) : (
                <Loading
                  className="cl-ptl cl-ptl--loading"
                  testId="panel-timeline-loading"
                  height={
                    facts
                      ? panelHeight(facts, ovr, sv, sectionW, {
                          t: tt as unknown as Translate,
                          named,
                          measure,
                        })
                      : undefined
                  }
                />
              )}
              {randomized ? null : (
                <p className="cl-crf__note" data-testid="panel-timeline-none">
                  {tl('notRandomized')}
                </p>
              )}
            </section>
            <h3 className="cl-crf__section">{t('visits')}</h3>
            {report.visits.map((v) => (
              <Visit
                key={v.visit}
                v={v}
                name={visitName(named, v.visit)}
                open={open.has(v.visit)}
                onToggle={() => toggle(v.visit)}
                onForm={onForm}
              />
            ))}
            {report.contacts.length ? (
              <>
                <h3 className="cl-crf__section">{t('contacts')}</h3>
                <p className="cl-crf__note">{t('contactsNote')}</p>
                {report.contacts.map((v) => (
                  <Visit
                    key={v.visit}
                    v={v}
                    name={visitName(named, v.visit)}
                    open={open.has(v.visit)}
                    onToggle={() => toggle(v.visit)}
                    onForm={onForm}
                  />
                ))}
              </>
            ) : null}
            {report.noVisit.length ? (
              <>
                <h3 className="cl-crf__section">{t('noVisit')}</h3>
                {report.noVisit.map((f) => (
                  <Form key={f.table.meta.table} f={f} onForm={onForm} />
                ))}
              </>
            ) : null}
          </>
        ) : null}
      </div>
    </aside>
  );
});
