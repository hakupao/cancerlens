'use client';

/**
 * The subject panel: one subject's case report. The head gives the subject id, the arm (when
 * randomized, with the site's arm colour and marker) and a few facts from ADSL; the body lists
 * the CDASH forms by visit (./caseReport.ts). Values are the data as stored; headings come from
 * the dictionary.
 */
import { useTranslations } from 'next-intl';
import { forwardRef, useMemo, useState, type ReactNode } from 'react';
import { CloseIcon } from '../components/icons';
import { ArmMarker } from './Cell';
import { caseReport, SHOWN_EXCEPT, type FormBlock, type VisitBlock } from './caseReport';
import type { Row } from './columns';
import { tableKey, type GridData } from './dataset';
import { cellText } from './model';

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
  open,
  onToggle,
  onForm,
}: {
  v: VisitBlock;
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
          <span className="cl-crf__visitname">{v.visit}</span>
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
    usubjid: string;
    narrow: boolean;
    onClose: () => void;
    onForm: (table: string) => void;
  }
>(function SubjectPanel({ grid, usubjid, narrow, onClose, onForm }, ref) {
  const t = useTranslations('grid.panel');
  const report = useMemo(() => caseReport(grid, usubjid), [grid, usubjid]);
  const adsl = grid.byKey.get(tableKey('adam', 'ADSL'))!;
  const facts: Row | null = adsl.index.rows[adsl.index.bySubject.get(usubjid)?.[0] ?? -1] ?? null;
  const [open, setOpen] = useState<Set<string>>(() => new Set(['SCREENING']));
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
  const arm = s('TRT01P');
  const pops = ['ITTFL', 'SAFFL', 'RSEVALFL'].filter((k) => facts?.[k] === 'Y');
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
            <ArmMarker style={grid.colours.armStyle[arm]} /> {arm}
          </p>
        ) : (
          <p className="cl-subject__arm">{t('notRandomized')}</p>
        )}
        <dl className="cl-crf__facts">
          {fact('ageSex', `${s('AGE')} ${s('AGEU')} · ${s('SEX')}`)}
          {fact('site', `${s('COUNTRY')} · ${s('SITEID')}`)}
          {fact('populations', pops.length ? pops.join(' · ') : '—')}
          {facts?.['RANDFL'] === 'Y'
            ? fact(
                'status',
                `${s('EOTSTT') || '—'}${s('DCTREAS') ? ` (${s('DCTREAS')})` : ''} · ${s('EOSSTT')}${s('DCSREAS') ? ` (${s('DCSREAS')})` : ''}`,
              )
            : fact('screenFail', s('SCRFREAS') || '—')}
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
      <div className="cl-subject__body">
        <h3 className="cl-crf__section">{t('visits')}</h3>
        {report.visits.map((v) => (
          <Visit
            key={v.visit}
            v={v}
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
      </div>
    </aside>
  );
});
