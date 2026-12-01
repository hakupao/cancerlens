'use client';

/**
 * The baseline table (Table 1) in HTML: a caption, the column heads with each column's patients,
 * one block per variable (its name as a row head, then a row per value or statistic). On a
 * narrow screen the table scrolls sideways inside its tile with the first column held in place.
 * The test of each variable is shown only when the reader switches it on. A value no patient of
 * the group has is left out (`shownLines`; the tile's data table keeps it).
 */
import { useTranslations } from 'next-intl';
import type { Table1Result } from '../../engine/analysis/index.ts';
import { shownLines, table1Model } from '../charts/build/table1';
import type { Ctx } from '../charts/build/types';

export function Table1View({
  result,
  ctx,
  caption,
  tests,
}: {
  result: Table1Result;
  ctx: Ctx;
  caption: string;
  tests: boolean;
}) {
  const t = useTranslations('analysis.table1');
  const m = table1Model(result, ctx);
  const f = ctx.labels.fmt;
  const low = tests && m.blocks.some((b) => b.test.lowExpected);
  return (
    <div className="cl-t1" data-testid="table1">
      <div className="cl-t1__scroll" tabIndex={0} role="region" aria-label={caption}>
        <table
          className={tests ? 'cl-table cl-t1__table cl-t1__table--tests' : 'cl-table cl-t1__table'}
        >
          <caption className="cl-sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className="cl-t1__stub">
                {t('variable')}
              </th>
              {m.columns.map((c, i) => (
                <th key={i} scope="col" className="cl-num-cell" data-testid="t1-col">
                  <span className="cl-t1__colname">{c.label}</span>
                  <span className="cl-t1__coln">{t('n', { n: f.int(c.n) })}</span>
                </th>
              ))}
              {tests ? (
                <>
                  <th scope="col" className="cl-t1__test" data-testid="t1-test-head">
                    {t('test')}
                  </th>
                  <th scope="col" className="cl-num-cell">
                    {t('p')}
                  </th>
                </>
              ) : null}
            </tr>
          </thead>
          {m.blocks.map((b) => (
            <tbody key={b.field} data-field={b.field} data-testid="t1-block">
              <tr className="cl-t1__head">
                <th scope="rowgroup" colSpan={m.columns.length + 1} className="cl-t1__stub">
                  {b.label}
                </th>
                {tests ? (
                  <>
                    <td className="cl-t1__test" data-testid="t1-test">
                      {b.test.name}
                      {b.test.lowExpected ? (
                        <sup className="cl-t1__mark" aria-label={t('lowExpected')}>
                          *
                        </sup>
                      ) : null}
                    </td>
                    <td
                      className="cl-num-cell cl-t1__test"
                      data-testid="t1-p"
                      data-value={b.test.value ?? undefined}
                    >
                      {b.test.p}
                    </td>
                  </>
                ) : null}
              </tr>
              {shownLines(b, true).map((l, i) => (
                <tr key={i} className={l.missing ? 'cl-t1__missing' : undefined}>
                  <th scope="row" className="cl-t1__stub cl-t1__line">
                    {l.label}
                  </th>
                  {l.cells.map((c, j) => (
                    <td
                      key={j}
                      className="cl-num-cell"
                      data-value={c.value ?? undefined}
                      data-share={c.share ?? undefined}
                    >
                      {c.text}
                    </td>
                  ))}
                  {tests ? <td colSpan={2} /> : null}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      {low ? (
        <p className="cl-tile__note" data-testid="t1-low">
          {t('lowExpectedNote')}
        </p>
      ) : null}
    </div>
  );
}
