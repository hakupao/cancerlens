'use client';

/**
 * The overview's key results: the PFS hazard ratio (stratified, as on the Analysis page) with its
 * interval, p and a plain sentence, a small hazard-ratio scale, then per arm the patients, median
 * PFS, the objective response rate, median OS, grade ≥ 3 adverse events (safety population) and
 * the median follow-up. Part of the page's first paint: no chart code. Every number is an engine
 * result of the Analysis page's own requests for the current group; before the data is there
 * each value is a skeleton of its final size, and after a failure a dash.
 */
import { useLocale, useMessages, useTranslations } from 'next-intl';
import { useMemo, type ReactNode } from 'react';
import { run, type AggregateResult, type RunResult } from '../../engine/aggregate/index.ts';
import type { Group } from '../../engine/query/index.ts';
import type { KmResult, ResponseResult, TteResult } from '../../engine/analysis/index.ts';
import { ARM_STYLE } from '../charts/tokens';
import { makeFormat, type Locale } from '../charts/format';
import { ArmMarker } from '../components/ArmMarker';
import { Changed } from '../components/Changed';
import { IconButton } from '../components/IconButton';
import { Tooltip } from '../components/Tooltip';
import { InspectorIcon } from '../components/icons';
import { Pending } from '../components/Skeleton';
import { useGroup } from '../data/group';
import { useData } from '../data/store';
import { ARM } from '../pages/requests';
import { inspectView } from '../views/inspect';
import { compose, type Body } from '../views/registry';
import { reserveStyle } from '../views/reserve';
import { useView } from '../views/useView';
import { DestLink } from '../components/DestLink';
import { homeHref } from './links';
import {
  aeShares,
  ARMS,
  comparison,
  followUp,
  heroSentence,
  orrNote,
  orrPerArm,
  osNote,
  perArm,
  READOUT_REQUESTS,
  readoutLabels,
  scalePos,
  SCALE,
} from './results';
import { HOME_RESERVE } from './reserve';

const { pfs: PFS, os: OS, response: RESPONSE, followUp: FOLLOW_UP, aeG3: AE_G3 } = READOUT_REQUESTS;

function ok<T>(r: RunResult | null | undefined, type: string): T | null {
  return r && r.ok && r.type === type ? (r as unknown as T) : null;
}

export function Readout() {
  const t = useTranslations('home.readout');
  const tc = useTranslations('chart');
  const locale = useLocale() as Locale;
  const messages = useMessages() as Record<string, unknown>;
  const L = useMemo(
    () => readoutLabels(messages, (k, v) => tc(k, v), makeFormat(locale, tc('nr'))),
    [messages, tc, locale],
  );
  const f = L.fmt;
  const title = t('title');
  const group = useGroup((s) => s.group);
  // the further requests the Inspector lists; grade ≥ 3 with the group it runs in (the safety
  // population of the group's conditions), the others with the readout's own group
  const related = useMemo<Body[]>(
    () => [OS, RESPONSE, FOLLOW_UP, compose(AE_G3, { ...group, population: 'SAF' } as Group)],
    [group],
  );
  const view = useView('home-readout', 'home', 'tte', title, PFS, null, related);
  const prepared = useData((s) => s.prepared);
  const failed = useData((s) => s.status === 'error');
  const runs = useMemo(() => {
    if (!prepared) return null;
    const one = (b: Body, g: Group = group) => run(prepared, compose(b, g));
    return {
      os: ok<TteResult>(one(OS), 'tte'),
      resp: ok<ResponseResult>(one(RESPONSE), 'response'),
      // the safety population of the group's conditions, as the Analysis page's safety section
      ae: ok<AggregateResult>(one(AE_G3, { ...group, population: 'SAF' } as Group), 'aggregate'),
      fu: ok<KmResult>(one(FOLLOW_UP), 'km'),
    };
  }, [prepared, group]);
  const pfs = ok<TteResult>(view.run?.result, 'tte');
  const m = pfs ? comparison(pfs, L) : null;

  /** A value, or its skeleton (a dash after a failure). */
  const v = (x: ReactNode | null | undefined, width = '3ch') =>
    x === null || x === undefined ? <Pending width={width} failed={failed} /> : x;
  const arms = ARMS.map((k) => L.value(ARM, k));
  const ready = !!(pfs && runs?.os && runs.resp && runs.ae && runs.fu);

  const pfsMedian = pfs ? perArm(pfs.arms, (a) => a.median.t) : null;
  const osMedian = runs?.os ? perArm(runs.os.arms, (a) => a.median.t) : null;
  const n = runs?.resp
    ? ARMS.map((k) => runs.resp!.rows.find((r) => !r.missing && r.key === k)?.n ?? 0)
    : null;
  const orr = runs?.resp ? orrPerArm(runs.resp) : null;
  const ae = runs?.ae ? aeShares(runs.ae) : null;
  const months = (d: number | null) => f.months(d);

  /** A row of the per-arm table: label, note, and the two arms' values. */
  const row = (
    id: string,
    label: string,
    note: ReactNode,
    values: string[] | null,
    data?: (number | null | undefined)[] | null,
  ) => (
    <>
      <tr className="cl-ro__main" data-testid={`ro-${id}`}>
        <th scope="row" className="cl-ro__label">
          {label}
        </th>
        {[0, 1].map((i) => (
          <td
            key={i}
            className="cl-num-cell"
            data-testid={`ro-${id}-${i}`}
            data-value={data?.[i] ?? undefined}
          >
            <Changed value={values?.[i]}>{v(values ? values[i] : null)}</Changed>
          </td>
        ))}
      </tr>
      <tr className="cl-ro__noterow">
        <td colSpan={3} className="cl-ro__note" data-testid={`ro-${id}-note`}>
          {note}
        </td>
      </tr>
    </>
  );

  return (
    <section
      className="cl-panel cl-tile cl-ro"
      aria-labelledby="home-readout-title"
      data-view="home-readout"
      data-testid="home-readout"
      aria-busy={!ready && !failed ? true : undefined}
    >
      <header className="cl-panel__head">
        <div className="cl-tile__title">
          <h2 className="cl-panel__title" id="home-readout-title">
            {title}
          </h2>
        </div>
        <div className="cl-tile__tools">
          {/* the name shown on hover and focus, not only as a native hint (D71 A-2) */}
          <Tooltip label={tc('inspect')}>
            <IconButton
              label={tc('inspect')}
              className="cl-icon-btn cl-tile__inspect"
              data-testid="tile-inspect"
              onClick={(e) => inspectView('home-readout', e.currentTarget)}
            >
              <InspectorIcon />
            </IconButton>
          </Tooltip>
          <DestLink dest="analysis" href={homeHref('readout')} />
        </div>
      </header>
      <p className="cl-panel__cap">{t('caption')}</p>
      <div
        className="cl-tile__main cl-tile__main--reserve"
        style={reserveStyle(HOME_RESERVE.readout)}
        data-testid="tile-main"
      >
        <div className="cl-readout__hero cl-ro__hero">
          <span className="cl-readout__k">{tc('tte.hrOf', { param: 'PFS' })}</span>
          <span className="cl-figure" data-testid="ro-hr" data-value={m?.hr?.estimate}>
            <Changed value={m?.hr?.estimate}>
              {m ? m.hr ? f.hr(m.hr.estimate) : '–' : <Pending width="2.2ch" failed={failed} />}
            </Changed>
          </span>
          <span className="cl-readout__stats">
            <span>
              {tc('ci95')}{' '}
              <b data-testid="ro-ci">
                {m ? f.range(m.hr?.lower ?? null, m.hr?.upper ?? null, f.hr) : v(null, '7ch')}
              </b>
            </span>
            <span>
              {tc('tte.pStratified')}{' '}
              <b data-testid="ro-p" data-value={m?.p ?? undefined}>
                {m ? f.p(m.p) : v(null, '4ch')}
              </b>
            </span>
          </span>
        </div>
        <p className="cl-ro__plain" data-testid="ro-plain">
          {m ? (
            heroSentence(m, L, t)
          ) : (
            <>
              <Pending width="100%" failed={failed} />
              {failed ? null : (
                <>
                  <Pending width="100%" />
                  <Pending width="60%" />
                </>
              )}
            </>
          )}
        </p>
        <HrScale
          hr={m?.hr ?? null}
          label={
            m?.hr
              ? t('scale', {
                  hr: f.hr(m.hr.estimate),
                  ci: f.range(m.hr.lower, m.hr.upper, f.hr),
                })
              : null
          }
          favours={[
            tc('forest.favours', { arm: arms[0]! }),
            tc('forest.favours', { arm: arms[1]! }),
          ]}
          fmt={f.hr}
        />
        <table className="cl-table cl-ro__table" data-testid="ro-table">
          <thead>
            <tr>
              <td />
              {ARMS.map((k, i) => (
                <th key={k} scope="col" className="cl-num-cell">
                  <ArmMarker style={ARM_STYLE[k]} />
                  {arms[i]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {row(
              'n',
              t('patients'),
              runs?.resp ? (
                <Total
                  count={runs.resp.group.count}
                  pop={tc(`populations.${runs.resp.group.population}`)}
                  noArm={n ? runs.resp.group.count - n[0]! - n[1]! : 0}
                />
              ) : (
                v(null, '14ch')
              ),
              n ? n.map((x) => f.int(x)) : null,
              n,
            )}
            {row(
              'pfs',
              t('mPfs'),
              t('mPfsNote'),
              pfsMedian ? pfsMedian.map((d) => (d === undefined ? '–' : months(d))) : null,
              pfsMedian,
            )}
            {row(
              'orr',
              t('orr'),
              runs?.resp ? orrNote(runs.resp, L, t) : v(null, '20ch'),
              orr ? orr.map((x) => f.pct(x)) : null,
              orr,
            )}
            {row(
              'os',
              t('mOs'),
              runs?.os ? osNote(runs.os, L, t) : v(null, '20ch'),
              osMedian ? osMedian.map((d) => (d === undefined ? '–' : months(d))) : null,
              osMedian,
            )}
            {row(
              'ae',
              t('ae3'),
              ae ? (
                ae.every((a) => a.n === 0) ? (
                  tc('empty.safety')
                ) : (
                  <span
                    data-testid="ro-ae-pop"
                    data-population={runs!.ae!.group.population}
                    data-n={runs!.ae!.group.count}
                  >
                    {t('ae3Note', { a: f.int(ae[0]!.n), b: f.int(ae[1]!.n) })}
                  </span>
                )
              ) : (
                v(null, '20ch')
              ),
              ae ? ae.map((a) => f.pct(a.share)) : null,
              ae ? ae.map((a) => a.share) : null,
            )}
            <tr className="cl-ro__main" data-testid="ro-fu">
              <th scope="row" className="cl-ro__label">
                {t('fu')}
              </th>
              <td
                colSpan={2}
                className="cl-num-cell"
                data-testid="ro-fu-value"
                data-value={runs?.fu ? (followUp(runs.fu) ?? undefined) : undefined}
              >
                {runs?.fu ? (
                  (runs.fu.curves[0]?.n ?? 0) === 0 ? (
                    // no patient in the analysis (an empty group, or screen failures only, who
                    // have no survival record): no estimate, as every other cell ("NR" would say
                    // "not reached", which is not what an empty analysis means)
                    '–'
                  ) : (
                    <>
                      {months(followUp(runs.fu))}
                      <small className="cl-ro__unit"> {t('months')}</small>
                    </>
                  )
                ) : (
                  v(null)
                )}
              </td>
            </tr>
            <tr className="cl-ro__noterow">
              <td colSpan={3} className="cl-ro__note">
                {t('fuNote')}
              </td>
            </tr>
          </tbody>
        </table>
        <p className="cl-readout__foot">{tc('nrNote')}</p>
      </div>
    </section>
  );
}

/** The patients' note: the total and its population; with patients who have no arm (screen
 * failures), a second sentence says why the two columns do not add up (joined as the chart texts
 * join two sentences: with a space in English, none in Japanese and Chinese). */
function Total({ count, pop, noArm }: { count: number; pop: string; noArm: number }) {
  const t = useTranslations('home.readout');
  const tc = useTranslations('chart');
  if (noArm <= 0)
    return (
      <span data-testid="ro-total" data-value={count}>
        {t('patientsNote', { n: count, pop })}
      </span>
    );
  const a = t('patientsSentence', { n: count, pop });
  const b = t('noArm', { n: noArm });
  const both = tc('twoSentences', { a, b });
  return (
    <>
      <span data-testid="ro-total" data-value={count}>
        {a}
      </span>
      {both.slice(a.length, both.length - b.length)}
      <span data-testid="ro-no-arm">{b}</span>
    </>
  );
}

/** The hazard ratio and its interval on a log axis from 1/4 to 4; an end beyond the axis is
 * drawn at its edge with an arrow. Drawn only with an estimate. */
function HrScale({
  hr,
  label,
  favours,
  fmt,
}: {
  hr: { estimate: number; lower: number; upper: number } | null;
  label: string | null;
  favours: [string, string];
  fmt: (x: number) => string;
}) {
  const pct = (x: number) => `${(scalePos(x).at * 100).toFixed(2)}%`;
  const lo = hr ? scalePos(hr.lower) : null;
  const hi = hr ? scalePos(hr.upper) : null;
  return (
    <div className="cl-ro__scale" data-testid="ro-scale">
      <div className="cl-ro__axis" role={label ? 'img' : undefined} aria-label={label ?? undefined}>
        <span className="cl-ro__base" aria-hidden="true" />
        {SCALE.ticks.map((x) => (
          <span key={x} className="cl-ro__tick" style={{ left: pct(x) }} aria-hidden="true">
            <span className="cl-ro__ticklabel">{fmt(x)}</span>
          </span>
        ))}
        {hr && lo && hi ? (
          <>
            <span
              className="cl-ro__ci"
              data-testid="ro-scale-ci"
              data-lo-out={lo.out || undefined}
              data-hi-out={hi.out || undefined}
              style={{ left: pct(hr.lower), width: `${((hi.at - lo.at) * 100).toFixed(2)}%` }}
              aria-hidden="true"
            />
            <span
              className="cl-ro__pt"
              data-testid="ro-scale-pt"
              style={{ left: pct(hr.estimate) }}
              aria-hidden="true"
            />
          </>
        ) : null}
      </div>
      <div className="cl-ro__favours" aria-hidden="true">
        <span>← {favours[0]}</span>
        <span>{favours[1]} →</span>
      </div>
    </div>
  );
}
