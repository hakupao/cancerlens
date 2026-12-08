'use client';

/**
 * How the published seed was chosen: the record of the sequential scan (spec/seed-scan.json,
 * read when the site is built) and the pre-registered targets (spec/seed-targets.json, the very
 * object the judge reads: `SEED_TARGETS`). Every number is read from those files.
 */
import { useFormatter, useTranslations } from 'next-intl';
import { SEED_TARGETS } from '../../engine/targets/spec.ts';
import type { SeedCheck, SeedResult } from './demo';
import type { ScanRecord } from './repo';
import { ScrollBox } from '../components/ScrollBox';

export function ScanPanel({ scan }: { scan: ScanRecord }) {
  const t = useTranslations('pipeline.scan');
  const last = scan.seeds[scan.seeds.length - 1]?.seed ?? scan.from;
  const v = scan.versions;
  return (
    <section className="cl-panel" aria-labelledby="pipe-scan-title" data-testid="scan">
      <header className="cl-panel__head">
        <h2 className="cl-panel__title" id="pipe-scan-title">
          {t('title')}
        </h2>
      </header>
      <p className="cl-panel__cap" data-testid="scan-summary">
        {t('summary', {
          from: scan.from,
          last,
          tried: scan.tried,
          seed: scan.seed ?? 0,
          outcome: scan.outcome,
          to: scan.to,
        })}
      </p>
      <p className="cl-panel__cap">
        {t('rule', {
          comparison: scan.comparison,
          start: SEED_TARGETS.scan.start,
        })}
      </p>
      <dl className="cl-pipe__about" data-testid="scan-versions">
        {(['generator', 'sdtmSpec', 'adamSpec', 'targets', 'studyDesignRevision'] as const).map(
          (k) => (
            <div key={k}>
              <dt>{t(`versions.${k}`)}</dt>
              <dd>{String(v[k])}</dd>
            </div>
          ),
        )}
      </dl>
      <ScrollBox className="cl-pipe__scroll" labelledBy="pipe-scan-title">
        <table className="cl-table cl-pipe__rules" data-testid="scan-seeds">
          <thead>
            <tr>
              <th scope="col">{t('col.seed')}</th>
              <th scope="col">{t('col.decision')}</th>
              <th scope="col">{t('col.failed')}</th>
              <th scope="col">{t('col.conformance')}</th>
            </tr>
          </thead>
          <tbody>
            {scan.seeds.map((s) => (
              <tr key={s.seed} data-seed={s.seed} data-decision={s.decision}>
                <th scope="row">
                  <code>{s.seed}</code>
                </th>
                <td
                  className={
                    s.decision === 'pass' ? 'cl-pipe__decision' : 'cl-pipe__decision cl-pipe__muted'
                  }
                >
                  {t(
                    `decision.${s.decision === 'pass' ? 'pass' : s.decision === 'ambiguous' ? 'ambiguous' : 'fail'}`,
                  )}
                </td>
                <td className="cl-pipe__code" data-testid="scan-failed">
                  {[...s.failed, ...s.ambiguous].join(', ') || '—'}
                </td>
                <td>
                  {t('conformanceCell', {
                    errors: s.conformance[0] ?? 0,
                    warnings: s.conformance[1] ?? 0,
                  })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollBox>
      <h3 className="cl-section__title" id="pipe-targets-title">
        {t('targetsTitle')}
      </h3>
      <p className="cl-panel__cap" data-testid="targets-frozen">
        {t('frozen', {
          version: SEED_TARGETS.version,
          revision: SEED_TARGETS.studyDesignRevision,
        })}
      </p>
      <TargetsTable />
    </section>
  );
}

/**
 * The checks of the seed-selection targets, with the document's wording of each interval; with a
 * seed's judgement, its value and result per check and a summary per target. Exported for the
 * seed demonstration.
 */
export function TargetsTable({
  checks,
  targets,
}: {
  checks?: SeedCheck[];
  targets?: SeedResult['judgement']['targets'];
}) {
  const t = useTranslations('pipeline.targets');
  const format = useFormatter();
  const byId = new Map((checks ?? []).map((c) => [c.id, c]));
  return (
    <>
      {targets ? (
        <ul className="cl-pipe__chips" data-testid="target-chips">
          {targets.map((x) => (
            <li
              key={x.id}
              data-target={x.id}
              data-pass={x.pass}
              className={x.pass ? 'cl-pipe__chip' : 'cl-pipe__chip cl-pipe__chip--bad'}
            >
              <code>{x.id}</code> {x.pass ? t('pass') : t('fail')}
              {x.ambiguous ? ` · ${t('ambiguous')}` : ''}
            </li>
          ))}
        </ul>
      ) : null}
      <ScrollBox
        className="cl-pipe__scroll"
        labelledBy={checks ? 'pipe-seed-title' : 'pipe-targets-title'}
      >
        <table
          className="cl-table cl-pipe__table cl-pipe__targets"
          data-testid={checks ? 'seed-targets' : 'targets'}
        >
          <thead>
            <tr>
              <th scope="col">{t('col.check')}</th>
              <th scope="col">{t('col.description')}</th>
              <th scope="col">{t('col.interval')}</th>
              <th scope="col">{t('col.unit')}</th>
              {checks ? (
                <>
                  <th scope="col">{t('col.value')}</th>
                  <th scope="col">{t('col.result')}</th>
                </>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {SEED_TARGETS.checks.map((c) => {
              const r = byId.get(c.id);
              const counted = c.include !== false;
              return (
                <tr
                  key={c.id}
                  data-check={c.id}
                  data-pass={r ? r.pass : undefined}
                  data-include={counted}
                >
                  <th scope="row">
                    <code>{c.id}</code>
                  </th>
                  <td lang="en">{c.description}</td>
                  <td lang="en" className="cl-pipe__code">
                    {c.doc.span}
                  </td>
                  <td>{t(`unit.${c.unit}`)}</td>
                  {checks ? (
                    <>
                      <td className="cl-num-cell" data-testid="check-value">
                        {r && r.rounded !== null ? (
                          format.number(r.rounded, { maximumFractionDigits: 6 })
                        ) : r?.reason ? (
                          <span lang="en">{r.reason}</span>
                        ) : (
                          '–'
                        )}
                      </td>
                      <td className={!r || r.pass ? 'cl-nowrap' : 'cl-nowrap cl-pipe__bad'}>
                        {!r ? '–' : !counted ? t('reported') : r.pass ? t('pass') : t('fail')}
                        {r?.ambiguous ? ` · ${t('ambiguous')}` : ''}
                      </td>
                    </>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollBox>
    </>
  );
}
