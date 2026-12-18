'use client';

/**
 * Loading the timeline's code on demand (the list view and the subject panel's section), with
 * what the page shows meanwhile and when it fails. Part of the data page's own code (it is small):
 * the timeline itself stays in its own chunks.
 * - A failed load is not kept: the next request (a retry, another click, another hover) imports
 *   again.
 * - A prefetch (pointer or focus on the switch) that fails says nothing; only a load the page
 *   waits for shows the failure: one sentence (`role=alert`) and a "Try again" button.
 * - While the code is on its way: a block of the content's height, `aria-busy`, whose sentence
 *   ("Loading the timeline…") is read out at once and shown only after 400 ms, so a quick load
 *   does not flash it.
 * No Suspense: a Suspense boundary holds revealed content back for about 300 ms after its
 * fallback appears.
 */
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

export interface Loader<T> {
  load: () => Promise<T>;
  /** Start loading, quietly: a failure is forgotten, not reported. */
  prefetch: () => void;
}

/** A load that has neither arrived nor failed after this long counts as failed (a chunk served
 * empty never settles). */
export const LOAD_TIMEOUT_MS = 15_000;
/** The end-to-end tests shorten the wait with this property, which only they set. */
const timeoutMs = () => {
  const w =
    typeof window === 'undefined'
      ? undefined
      : (window as { __cancerlensLoadTimeout?: unknown }).__cancerlensLoadTimeout;
  return typeof w === 'number' && w > 0 ? w : LOAD_TIMEOUT_MS;
};

export class LoadTimeout extends Error {}

export function loader<T>(importer: () => Promise<T>): Loader<T> {
  let pending: Promise<T> | null = null;
  /** A load that timed out stays pending in the runtime, which never asks for that chunk again:
   * later requests fail at once (the page can only be reloaded), unless it does arrive late. */
  let timedOut = false;
  let late: T | null = null;
  const load = () =>
    (pending ??= new Promise<T>((resolve, reject) => {
      if (late) return resolve(late);
      if (timedOut) return reject(new LoadTimeout('the code did not arrive'));
      const timer = setTimeout(() => {
        timedOut = true;
        reject(new LoadTimeout('the code did not arrive'));
      }, timeoutMs());
      importer().then(
        (m) => {
          clearTimeout(timer);
          // arriving after the time-out: kept for the next request, never an error
          late = m;
          resolve(m);
        },
        (e: unknown) => {
          clearTimeout(timer);
          reject(e);
        },
      );
    }).catch((e: unknown) => {
      // not kept: the next request tries again
      pending = null;
      throw e;
    }));
  return { load, prefetch: () => void load().catch(() => undefined) };
}

export type Code<T> =
  | { state: 'loading' }
  | { state: 'failed'; timedOut: boolean; retry: () => void }
  | { state: 'ready'; mod: T; afterRetry: boolean };

/** The module of a loader once `wanted`; a failure is a state with a retry. */
export function useCode<T>(l: Loader<T>, wanted: boolean): Code<T> {
  const [mod, setMod] = useState<T | null>(null);
  /** null, or how the load failed. */
  const [failed, setFailed] = useState<null | 'error' | 'timeout'>(null);
  const [retried, setRetried] = useState(false);
  // a failure belongs to the request that failed: wanted again later, the code is asked for again
  if (!wanted && failed) setFailed(null);
  useEffect(() => {
    if (!wanted || mod || failed) return;
    let alive = true;
    l.load().then(
      (m) => alive && setMod(() => m),
      (e: unknown) => alive && setFailed(e instanceof LoadTimeout ? 'timeout' : 'error'),
    );
    return () => {
      alive = false;
    };
  }, [l, wanted, mod, failed]);
  if (mod) return { state: 'ready', mod, afterRetry: retried };
  if (failed)
    return {
      state: 'failed',
      timedOut: failed === 'timeout',
      retry: () => {
        setRetried(true);
        setFailed(null);
      },
    };
  return { state: 'loading' };
}

/** The block shown while the code loads (`aria-busy`), and over it, outside it, the sentence
 * that says so (`role=status`: read out at once, shown after 400 ms). */
export function Loading({
  className,
  testId,
  height,
  text,
}: {
  className: string;
  testId: string;
  /** The content's height when known in advance (the panel's estimate). */
  height?: number;
  /** What is loading, when it is not the timeline. */
  text?: string;
}) {
  const t = useTranslations('timeline');
  return (
    <div className="cl-tl-waitwrap">
      <div
        className={className}
        aria-busy="true"
        data-testid={testId}
        style={height ? { height } : undefined}
      />
      <p className="cl-tl-wait__text" role="status" data-testid={`${testId}-status`}>
        {text ?? t('loading')}
      </p>
    </div>
  );
}

/** The failure: one sentence and a button to try again; after a time-out, to reload the page
 * (the runtime does not ask for a chunk that never settled again). */
export function Failed({
  onRetry,
  timedOut,
  testId,
  message,
}: {
  onRetry: () => void;
  timedOut: boolean;
  testId: string;
  /** What could not be loaded, when it is not the timeline. */
  message?: string;
}) {
  const t = useTranslations('timeline');
  return (
    <div
      className="cl-dt__empty cl-tl-failed"
      role="alert"
      data-testid={testId}
      data-timed-out={timedOut ? 'true' : 'false'}
    >
      <p>{message ?? t(timedOut ? 'loadTimedOut' : 'loadFailed')}</p>
      {timedOut ? (
        <button
          type="button"
          className="cl-button"
          onClick={() => window.location.reload()}
          data-testid={`${testId}-reload`}
        >
          {t('reload')}
        </button>
      ) : (
        <button
          type="button"
          className="cl-button"
          onClick={onRetry}
          data-testid={`${testId}-retry`}
        >
          {t('retry')}
        </button>
      )}
    </div>
  );
}

/** Focus `el` once the code arrives after a retry (the retry button is gone by then). */
export function useFocusAfterRetry(code: Code<unknown>, focus: () => void) {
  const done = useRef(false);
  const ready = code.state === 'ready' && code.afterRetry;
  useEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    focus();
  }, [ready, focus]);
}
