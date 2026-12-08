'use client';

/**
 * "Add to dashboard" in a chart tile's title bar. Once the chart is on the dashboard (the same
 * canonical request and drawing), the button gives way to "On the dashboard · Open dashboard",
 * and after an add the focus moves to that link. When the chart cannot be added the button stays
 * visible, is marked unavailable and says why (`aria-describedby`); a failed write says so.
 */
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from '../../i18n/navigation';
import type { Body } from '../views/registry';
import { sameChartKey, type Draw } from './config';
import { DASHBOARD_MAX, find } from './dashboard';
import { addToDashboard, useDashboard } from './store';

export type AddBlock = 'loading' | 'edited' | 'error' | 'tooFine' | null;

export function AddToDashboard({
  body,
  draw,
  block,
}: {
  body: Body;
  draw: Draw;
  /** Why the chart cannot be added now, beside the dashboard's own reasons. */
  block: AddBlock;
}) {
  const t = useTranslations('builder');
  const td = useTranslations('dashboard');
  const list = useDashboard((s) => s.list);
  const loaded = useDashboard((s) => s.loaded);
  const unavailable = useDashboard((s) => s.unavailable);
  const [message, setMessage] = useState<string | null>(null);
  // a message belongs to the chart it was said about: another chart starts without it
  const chart = sameChartKey(body, draw);
  const [messageFor, setMessageFor] = useState(chart);
  if (messageFor !== chart) {
    setMessageFor(chart);
    setMessage(null);
  }
  /** What the stored dashboard had wrong, found by the write that added this chart (the
   * write keeps only the tiles that can be read): said here, since this page does not clean. */
  const [note, setNote] = useState<string | null>(null);
  const noteEl = note ? (
    <span className="cl-add__why" role="status" data-testid="add-dashboard-note">
      {note}
    </span>
  ) : null;
  const linkRef = useRef<HTMLAnchorElement>(null);
  const focusLink = useRef(false);
  const reasonId = useId();
  const there = find(list, body, draw);

  useEffect(() => {
    if (there && focusLink.current) {
      focusLink.current = false;
      linkRef.current?.focus();
    }
  }, [there]);

  if (there)
    return (
      <span className="cl-add" data-testid="add-dashboard-done">
        <span className="cl-add__done">{t('added')}</span>
        {/* the separator wraps with the link, never alone at the end of a line */}
        <span className="cl-add__then">
          <span aria-hidden="true">·</span>
          <Link
            ref={linkRef}
            href="/dashboard"
            className="cl-add__link"
            data-testid="open-dashboard"
          >
            {t('openDashboard')}
          </Link>
        </span>
        <span className="cl-sr-only" role="status">
          {message}
        </span>
        {noteEl}
      </span>
    );

  const why =
    block === 'loading' || !loaded
      ? t('whyLoading')
      : block === 'edited'
        ? t('whyEdited')
        : block === 'error'
          ? t('whyError')
          : block === 'tooFine'
            ? t('whyTooFine')
            : unavailable
              ? t('whyUnavailable')
              : list.length >= DASHBOARD_MAX
                ? t('whyFull', { max: DASHBOARD_MAX })
                : null;
  const add = () => {
    if (why) return;
    const r = addToDashboard(body, draw);
    setNote(
      r.problem?.kind === 'discarded'
        ? td('discarded')
        : r.problem?.kind === 'dropped'
          ? td('dropped', { n: r.problem.count })
          : null,
    );
    if (r.ok) {
      focusLink.current = true;
      setMessage(t('addedLive'));
    } else setMessage(t(`failed.${r.error}`, { max: DASHBOARD_MAX }));
  };
  return (
    <span className="cl-add">
      <button
        type="button"
        className="cl-add__btn"
        onClick={add}
        aria-disabled={why ? true : undefined}
        aria-describedby={why ? reasonId : undefined}
        title={why ?? undefined}
        data-testid="add-dashboard"
      >
        {t('add')}
      </button>
      {why ? (
        // written beside the button, except the short wait for the data
        <span
          id={reasonId}
          className={block === 'loading' || !loaded ? 'cl-sr-only' : 'cl-add__why'}
          data-testid="add-dashboard-why"
        >
          {why}
        </span>
      ) : null}
      <span className="cl-add__msg" role="status" data-testid="add-dashboard-msg">
        {message}
      </span>
      {noteEl}
    </span>
  );
}
