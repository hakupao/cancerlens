'use client';

/**
 * The end of the pipeline page: what the site is built with and how it is tested (the facts the
 * build gathered from the repository, `repo.ts`), and how a real study's process differs from
 * this demonstration. The texts are the dictionary's; every number in them comes from the facts.
 */
import { useTranslations } from 'next-intl';
import type { RepoFacts } from './repo';

/** The `pnpm verify` steps the dictionary explains; any other step is shown by its name. */
const KNOWN_STEPS = new Set([
  'typecheck',
  'lint',
  'format:check',
  'test',
  'test:golden',
  'check:deps',
  'scan:denylist',
  'verify:i18n',
  'verify:spec',
]);
const stepKey = (s: string) => s.replace(':', '_');

export function StackPanel({ facts }: { facts: RepoFacts }) {
  const t = useTranslations('pipeline.stack');
  const p = facts.packages;
  const n = facts.tests;
  return (
    <section className="cl-panel" aria-labelledby="pipe-stack-title" data-testid="stack">
      <header className="cl-panel__head">
        <h2 className="cl-panel__title" id="pipe-stack-title">
          {t('title')}
        </h2>
      </header>
      <ul className="cl-pipe__plain">
        <li>{t('static')}</li>
        <li>{t('worker', { seed: facts.pipeline.seed })}</li>
        <li>{t('engine')}</li>
      </ul>
      <div className="cl-pipe__cols">
        {(
          [
            ['runtime', p.runtime],
            ['tools', p.tools],
            ['engines', p.engines],
          ] as const
        ).map(([k, list]) => (
          <div key={k} className="cl-pipe__group">
            <h3 className="cl-pipe__stitle">{t(`packages.${k}`)}</h3>
            <table className="cl-table cl-pipe__pkgs" data-testid={`packages-${k}`}>
              <tbody>
                {list.map(([name, version]) => (
                  <tr key={name} data-name={name}>
                    <th scope="row">
                      <code>{name}</code>
                    </th>
                    <td className="cl-pipe__code">{version}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
      <h3 className="cl-section__title">{t('testsTitle')}</h3>
      <ul className="cl-pipe__plain" data-testid="tests">
        <li data-testid="tests-unit">
          {t('tests.unit', { src: n.unitSrc, scripts: n.unitScripts, other: n.unitOther })}
        </li>
        <li data-testid="tests-golden">
          {t('tests.golden', { files: n.goldenFiles, zones: n.goldenZones })}
        </li>
        <li data-testid="tests-e2e">
          {t('tests.e2e', { specs: n.e2e, combos: n.combo, baselines: n.baselines })}
        </li>
        {/* a check made once by hand in the golden test's time zones (Step 22, D56 ①), not part
            of pnpm e2e */}
        <li data-testid="tests-browsers">{t('tests.browsers', { zones: n.goldenZones })}</li>
        <li data-testid="tests-reference">{t('tests.reference', { files: n.reference })}</li>
      </ul>
      <h3 className="cl-pipe__stitle">{t('verifyTitle')}</h3>
      <ol className="cl-pipe__plain" data-testid="verify-steps">
        {facts.verify.map((s) => (
          <li key={s} data-step={s}>
            <code>pnpm {s}</code>
            {KNOWN_STEPS.has(s) ? (
              <>
                {' '}
                —{' '}
                {t(`verify.${stepKey(s)}`, {
                  zones: n.goldenZones,
                  count: facts.pipeline.locales,
                })}
              </>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function RealPanel({ facts }: { facts: RepoFacts }) {
  const t = useTranslations('pipeline.real');
  const items = ['collection', 'validation', 'dictionaries', 'analysis', 'data'] as const;
  return (
    <section className="cl-panel" aria-labelledby="pipe-real-title" data-testid="real">
      <header className="cl-panel__head">
        <h2 className="cl-panel__title" id="pipe-real-title">
          {t('title')}
        </h2>
      </header>
      <p className="cl-panel__cap">{t('caption')}</p>
      <dl className="cl-pipe__real">
        {items.map((k) => (
          <div key={k} data-item={k}>
            <dt>{t(`${k}.title`)}</dt>
            <dd>
              <span className="cl-pipe__real-k">{t('real')}</span> {t(`${k}.real`)}
            </dd>
            <dd>
              <span className="cl-pipe__real-k">{t('here')}</span>{' '}
              {t(`${k}.here`, {
                rules: facts.pipeline.rules,
                terms: facts.pipeline.aeTerms,
                seed: facts.pipeline.seed,
                dcut: facts.pipeline.dcut,
              })}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
