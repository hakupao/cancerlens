'use client';

/**
 * The seed reproduction demonstration: the reader picks a seed, a worker of its own runs the
 * whole chain for it (`demo.ts` `runSeed`) and the panel shows the three layer fingerprints
 * beside the published ones, the conformance counts and the judgement against the
 * seed-selection targets (`judgeSeed`, the scan's own function). The rest of the site keeps the
 * published seed: the result lives in this panel's state only.
 */
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { LAYERS, type Hashes } from '../data/protocol';
import { runSeed, type SeedResult } from './demo';
import { parseSeed, SEED_MAX, SEED_MIN } from './seed';
import { TargetsTable } from './ScanPanel';
import { ScrollBox } from '../components/ScrollBox';

type State =
  | { s: 'idle' }
  | { s: 'running'; seed: number }
  | { s: 'done'; result: SeedResult }
  | { s: 'cancelled'; seed: number }
  | { s: 'failed'; seed: number; detail: string };

export function SeedPanel({ golden, published }: { golden: Hashes; published: number }) {
  const t = useTranslations('pipeline.seed');
  const [text, setText] = useState(String(published));
  const [bad, setBad] = useState<'empty' | 'notWhole' | 'range' | null>(null);
  const [state, setState] = useState<State>({ s: 'idle' });
  const [said, setSaid] = useState('');
  const cancel = useRef<(() => void) | null>(null);
  const runRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  /** The run is over and the cancel button goes away: a focus on it moves to the run button. */
  const keepFocus = () => {
    if (document.activeElement === cancelRef.current) runRef.current?.focus();
  };
  const inputId = useId();
  const errId = useId();
  useEffect(() => () => cancel.current?.(), []);
  const run = () => {
    if (state.s === 'running') return;
    const p = parseSeed(text);
    if (!p.ok) {
      setBad(p.why);
      setSaid(t(`bad.${p.why}`, { min: SEED_MIN, max: SEED_MAX }));
      return;
    }
    setBad(null);
    setState({ s: 'running', seed: p.seed });
    setSaid(t('running', { seed: p.seed }));
    const r = runSeed(p.seed);
    cancel.current = r.cancel;
    r.promise.then(
      (result) => {
        cancel.current = null;
        keepFocus();
        setState({ s: 'done', result });
        const missed = result.judgement.targets.filter((x) => !x.pass).length;
        setSaid(t('done', { seed: result.seed, decision: result.judgement.decision, missed }));
      },
      (e: unknown) => {
        cancel.current = null;
        keepFocus();
        const detail = e instanceof Error ? e.message : String(e);
        setState({ s: 'failed', seed: p.seed, detail });
        setSaid(t('failed', { detail }));
      },
    );
  };
  const stop = () => {
    if (state.s !== 'running') return;
    cancel.current?.();
    cancel.current = null;
    setState({ s: 'cancelled', seed: state.seed });
    setSaid(t('cancelled', { seed: state.seed }));
    // the cancel button goes away: the focus goes to the run button
    runRef.current?.focus();
  };
  return (
    <section className="cl-panel" aria-labelledby="pipe-seed-title" data-testid="seed-demo">
      <header className="cl-panel__head">
        <h2 className="cl-panel__title" id="pipe-seed-title">
          {t('title')}
        </h2>
      </header>
      <p className="cl-panel__cap">{t('caption', { seed: published })}</p>
      <p className="cl-panel__cap" data-testid="seed-note">
        {t('note')}
      </p>
      <form
        className="cl-pipe__actions"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <label className="cl-pipe__search" htmlFor={inputId}>
          <span>{t('label')}</span>
          <input
            id={inputId}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setBad(null);
            }}
            aria-invalid={bad ? true : undefined}
            aria-describedby={errId}
            data-testid="seed-input"
          />
        </label>
        <button
          ref={runRef}
          type="submit"
          className="cl-button"
          aria-disabled={state.s === 'running' || undefined}
          data-testid="seed-run"
        >
          {state.s === 'running' ? t('runningShort') : t('run')}
        </button>
        {state.s === 'running' ? (
          <button
            ref={cancelRef}
            type="button"
            className="cl-button"
            onClick={stop}
            data-testid="seed-cancel"
          >
            {t('cancel')}
          </button>
        ) : null}
      </form>
      <p id={errId} className={bad ? 'cl-alert' : 'cl-panel__cap'} data-testid="seed-error">
        {bad
          ? t(`bad.${bad}`, { min: SEED_MIN, max: SEED_MAX })
          : t('range', { min: SEED_MIN, max: SEED_MAX })}
      </p>
      <p className="cl-sr-only" aria-live="polite" data-testid="seed-live">
        {said}
      </p>
      {state.s === 'cancelled' ? (
        <p className="cl-panel__cap" data-testid="seed-cancelled">
          {t('cancelled', { seed: state.seed })}
        </p>
      ) : null}
      {state.s === 'failed' ? (
        <p className="cl-alert" data-testid="seed-failed">
          {t('failed', { detail: state.detail })}
        </p>
      ) : null}
      {state.s === 'done' ? (
        <SeedResultView result={state.result} golden={golden} published={published} />
      ) : null}
    </section>
  );
}

/** One run's result. Exported for the unit tests. */
export function SeedResultView({
  result,
  golden,
  published,
}: {
  result: SeedResult;
  golden: Hashes;
  published: number;
}) {
  const t = useTranslations('pipeline.seed');
  const tl = useTranslations('pipeline.layers');
  const format = useFormatter();
  const j = result.judgement;
  const missed = j.targets.filter((x) => !x.pass).length;
  const ms =
    result.timing.pipeline + result.timing.hash + result.timing.conformance + result.timing.judge;
  return (
    <div className="cl-pipe__result-block" data-testid="seed-result" data-seed={result.seed}>
      <p data-testid="seed-summary" data-decision={j.decision}>
        {t('summary', {
          seed: result.seed,
          decision: j.decision,
          missed,
          targets: j.targets.length,
          errors: result.totals.ERROR,
          warnings: result.totals.WARNING,
          info: result.totals.INFO,
        })}
      </p>
      <p className="cl-panel__cap" data-testid="seed-time">
        {t('time', {
          seconds: format.number(ms / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
        })}
      </p>
      {result.seed !== published ? (
        <p className="cl-panel__cap" data-testid="seed-other">
          {t('other', { seed: published })}
        </p>
      ) : null}
      <ScrollBox className="cl-pipe__scroll" labelledBy="pipe-seed-title">
        <table className="cl-table cl-pipe__rules" data-testid="seed-hashes">
          <thead>
            <tr>
              <th scope="col">{t('col.layer')}</th>
              <th scope="col">{t('col.records')}</th>
              <th scope="col">{t('col.hash', { seed: result.seed })}</th>
              <th scope="col">{t('col.published', { seed: published })}</th>
            </tr>
          </thead>
          <tbody>
            {LAYERS.map((l) => {
              const same = result.hashes[l] === golden[l];
              return (
                <tr key={l} data-layer={l} data-same={same}>
                  <th scope="row">{tl(`${l}.name`)}</th>
                  <td className="cl-num-cell">{format.number(result.records[l])}</td>
                  <td>
                    <code className="cl-hash" data-testid={`seed-hash-${l}`}>
                      {result.hashes[l]}
                    </code>
                  </td>
                  <td className={same ? undefined : 'cl-pipe__muted'}>
                    {same ? t('same') : t('differs')}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollBox>
      <p className="cl-panel__cap" data-testid="seed-conformance">
        {j.conformance.pass
          ? t('conformanceClean')
          : t('conformanceNot', { rules: j.conformance.rules.join(', ') })}
      </p>
      <TargetsTable checks={j.checks} targets={j.targets} />
    </div>
  );
}
