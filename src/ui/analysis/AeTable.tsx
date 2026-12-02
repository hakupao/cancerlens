'use client';

/**
 * The adverse event table in HTML: per arm (its patients under its name) two columns, any grade
 * and grade 3 or higher, each "patients (share of the arm)". The first row is any adverse event;
 * then each organ-system group of the CancerLens demo dictionary, whose button shows or hides its
 * event terms (`aria-expanded`; every group starts closed, "Expand all" opens them). Groups and
 * terms are sorted by their patients in both arms, most first. On a narrow screen each share goes
 * under its count and the table scrolls sideways inside its tile, the first column held in place.
 */
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import type { AggregateResult } from '../../engine/aggregate/index.ts';
import { aeTableModel, type AeCount, type AeExtra, type AeRow } from '../charts/build/ae';
import type { Ctx } from '../charts/build/types';
import { CountPct } from './OrrTable';

/** Which grades the table shows: both (two columns per arm), or one of them (a narrow screen:
 * one column per arm, the grade chosen with the section's grade switch). */
export type AeGrades = 'both' | 'all' | 'g3';

function Cells({ row, ctx, grades }: { row: AeRow; ctx: Ctx; grades: AeGrades }) {
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const one = (c: AeCount, grade: 'all' | 'g3', i: number) => (
    <td
      key={`${grade}${i}`}
      className="cl-num-cell"
      data-grade={grade}
      data-value={c.x}
      data-share={c.share ?? undefined}
    >
      <CountPct text={t('countPct', { n: f.int(c.x), pct: f.pct(c.share) })} n={f.int(c.x)} />
    </td>
  );
  return (
    <>
      {row.all.flatMap((c, i) => [
        ...(grades !== 'g3' ? [one(c, 'all', i)] : []),
        ...(grades !== 'all' ? [one(row.g3[i]!, 'g3', i)] : []),
      ])}
    </>
  );
}

export function AeTable({
  result,
  extra,
  ctx,
  caption,
  grades = 'both',
}: {
  result: AggregateResult;
  extra: AeExtra;
  ctx: Ctx;
  caption: string;
  grades?: AeGrades;
}) {
  const t = useTranslations('analysis.ae');
  const m = aeTableModel(result, extra, ctx);
  const f = ctx.labels.fmt;
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const base = useId();
  const allOpen = m.groups.length > 0 && m.groups.every((g) => open.has(g.row.key));
  const toggle = (k: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const termId = (gi: number, ti: number) => `${base}-g${gi}-t${ti}`;
  return (
    <div className="cl-t1 cl-ae" data-testid="ae-table">
      {m.groups.length ? (
        <div className="cl-ae__tools">
          <button
            type="button"
            className="cl-linkbtn"
            aria-expanded={allOpen}
            onClick={() => setOpen(allOpen ? new Set() : new Set(m.groups.map((g) => g.row.key)))}
            data-testid="ae-expand-all"
          >
            {t(allOpen ? 'collapseAll' : 'expandAll')}
          </button>
        </div>
      ) : null}
      <div className="cl-t1__scroll" tabIndex={0} role="region" aria-label={caption}>
        <table className="cl-table cl-t1__table cl-ae__table">
          <caption className="cl-sr-only">{`${caption}. ${t('sortNote')}`}</caption>
          <thead>
            <tr>
              <th scope="col" rowSpan={2} className="cl-t1__stub">
                {t('event')}
              </th>
              {m.arms.map((a) => (
                <th
                  key={a.key}
                  scope="colgroup"
                  colSpan={grades === 'both' ? 2 : 1}
                  className="cl-ae__arm"
                  data-testid="ae-arm"
                  data-arm={a.key}
                >
                  <span className="cl-t1__colname">{a.label}</span>
                  <span className="cl-t1__coln" data-value={a.n}>
                    {t('n', { n: f.int(a.n) })}
                  </span>
                </th>
              ))}
            </tr>
            <tr>
              {m.arms.flatMap((a) => [
                ...(grades !== 'g3'
                  ? [
                      <th key={`${a.key}a`} scope="col" className="cl-num-cell">
                        {t('anyGrade')}
                      </th>,
                    ]
                  : []),
                ...(grades !== 'all'
                  ? [
                      <th key={`${a.key}3`} scope="col" className="cl-num-cell">
                        {t('grade3')}
                      </th>,
                    ]
                  : []),
              ])}
            </tr>
          </thead>
          <tbody className="cl-ae__any">
            <tr data-testid="ae-row" data-kind="any" data-key="">
              <th scope="row" className="cl-t1__stub">
                {m.any.label}
              </th>
              <Cells row={m.any} ctx={ctx} grades={grades} />
            </tr>
          </tbody>
          {m.groups.map((g, gi) => {
            const expanded = open.has(g.row.key);
            return (
              <tbody key={g.row.key} className="cl-ae__group">
                <tr data-testid="ae-row" data-kind="group" data-key={g.row.key}>
                  <th scope="row" className="cl-t1__stub">
                    <button
                      type="button"
                      className="cl-ae__toggle"
                      aria-expanded={expanded}
                      aria-controls={g.terms.map((_, ti) => termId(gi, ti)).join(' ')}
                      onClick={() => toggle(g.row.key)}
                      data-testid="ae-toggle"
                    >
                      <span className="cl-ae__chev" aria-hidden="true">
                        {expanded ? '▾' : '▸'}
                      </span>
                      <span>{g.row.label}</span>
                    </button>
                  </th>
                  <Cells row={g.row} ctx={ctx} grades={grades} />
                </tr>
                {g.terms.map((r, ti) => (
                  <tr
                    key={r.key}
                    id={termId(gi, ti)}
                    hidden={!expanded}
                    data-testid="ae-row"
                    data-kind="term"
                    data-key={r.key}
                    data-group={g.row.key}
                  >
                    <th scope="row" className="cl-t1__stub cl-t1__line">
                      {r.label}
                    </th>
                    <Cells row={r} ctx={ctx} grades={grades} />
                  </tr>
                ))}
              </tbody>
            );
          })}
        </table>
      </div>
    </div>
  );
}
