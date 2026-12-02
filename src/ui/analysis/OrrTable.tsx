'use client';

/**
 * The objective response rate table in HTML: a column per arm (its patients under its name), a
 * row per best overall response (count and share of the arm; "no response assessment" only when
 * a patient of the group has none), then the objective response rate and its 95% interval, and
 * under the table the difference between the arms with its interval (or why there is none). On a
 * narrow screen each share goes under its count, so both arms fit; with longer column names the
 * table scrolls sideways inside its tile with the first column held in place.
 */
import { Popover } from 'radix-ui';
import { useTranslations } from 'next-intl';
import { IconButton } from '../components/IconButton';
import { Termed, useTermEntries } from '../components/Term';
import { InfoIcon } from '../components/icons';
import type { ResponseResult } from '../../engine/analysis/index.ts';
import { share } from '../charts/format';
import { catName, orrModel } from '../charts/build/orr';
import type { Ctx } from '../charts/build/types';

/** "140 (59.3%)" as the count and the rest, so that a narrow screen can put the share under the
 * count (the brackets stay the language's). */
export function CountPct({ text, n }: { text: string; n: string }) {
  const at = text.indexOf(n);
  if (at !== 0) return <>{text}</>;
  return (
    <>
      <span>{n}</span>
      <span className="cl-orr__pct">{text.slice(n.length)}</span>
    </>
  );
}

/** An interval that a narrow screen may break after its dash. */
function Range({ text }: { text: string }) {
  const at = text.indexOf('–');
  if (at <= 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at + 1)}
      <wbr />
      {text.slice(at + 1)}
    </>
  );
}

/** Why the difference is not estimable (both rates 0% or 100%): an ⓘ with the reason. */
function NotEstimable({ ctx }: { ctx: Ctx }) {
  const t = ctx.labels.t;
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <IconButton label={t('orr.notEstimableInfo')} data-testid="orr-diff-why">
          <InfoIcon />
        </IconButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="cl-method"
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          data-testid="orr-diff-why-text"
        >
          <p>{t('orr.notEstimableWhy')}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function OrrTable({
  result,
  ctx,
  caption,
}: {
  result: ResponseResult;
  ctx: Ctx;
  caption: string;
}) {
  const t = useTranslations('analysis.orr');
  const m = orrModel(result, ctx);
  // the interval row's head explains its term (the table's last row: a term at a tile's bottom)
  const terms = useTermEntries();
  const f = ctx.labels.fmt;
  const tc = ctx.labels.t;
  return (
    <div className="cl-t1 cl-orr" data-testid="orr-table">
      <div className="cl-t1__scroll" tabIndex={0} role="region" aria-label={caption}>
        <table className="cl-table cl-t1__table cl-orr__table">
          <caption className="cl-sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className="cl-t1__stub">
                {t('response')}
              </th>
              {m.rows.map((row, i) => (
                <th key={i} scope="col" className="cl-num-cell" data-testid="orr-col">
                  <span className="cl-t1__colname">{row.label}</span>
                  <span className="cl-t1__coln" data-value={row.n}>
                    {t('n', { n: f.int(row.n) })}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {m.cats.map((c) => (
              <tr key={c.key} data-cat={c.key} data-testid="orr-cat">
                <th scope="row" className="cl-t1__stub">
                  {catName(c, ctx)}
                </th>
                {m.rows.map((row, j) => {
                  const sh = share(row.counts[c.key], row.n);
                  return (
                    <td
                      key={j}
                      className="cl-num-cell"
                      data-value={row.counts[c.key]}
                      data-share={sh ?? undefined}
                    >
                      <CountPct
                        text={tc('countPct', { n: f.int(row.counts[c.key]), pct: f.pct(sh) })}
                        n={f.int(row.counts[c.key])}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tbody className="cl-orr__rate">
            <tr data-testid="orr-rate">
              <th scope="row" className="cl-t1__stub">
                {t('rate')}
              </th>
              {m.rows.map((row, j) => (
                <td
                  key={j}
                  className="cl-num-cell"
                  data-value={row.orr.x}
                  data-estimate={row.orr.estimate ?? undefined}
                >
                  <CountPct
                    text={tc('countPct', { n: f.int(row.orr.x), pct: f.pct(row.orr.estimate) })}
                    n={f.int(row.orr.x)}
                  />
                </td>
              ))}
            </tr>
            <tr data-testid="orr-ci">
              <th scope="row" className="cl-t1__stub cl-t1__line">
                <Termed text={tc('ci95')} entries={terms} seen={new Set()} />
              </th>
              {m.rows.map((row, j) => (
                <td
                  key={j}
                  className="cl-num-cell"
                  data-lower={row.orr.lower ?? undefined}
                  data-upper={row.orr.upper ?? undefined}
                >
                  <Range text={f.range(row.orr.lower, row.orr.upper, f.pct)} />
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      {m.differenceText !== null ? (
        <p
          className="cl-orr__diff"
          data-testid="orr-diff"
          data-estimate={m.difference?.estimate ?? undefined}
          data-lower={m.difference?.lower ?? undefined}
          data-upper={m.difference?.upper ?? undefined}
        >
          {m.compared ? (
            <span className="cl-orr__difflabel">
              {t('differenceOf', { other: m.compared[0], reference: m.compared[1] })}
            </span>
          ) : null}
          <span data-status={m.difference?.status}>{m.differenceText}</span>
          {m.difference?.status === 'out-of-range' ? <NotEstimable ctx={ctx} /> : null}
        </p>
      ) : null}
    </div>
  );
}
