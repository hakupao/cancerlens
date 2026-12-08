'use client';

/**
 * The current group under the title of the Charts, Analysis and Dashboard pages (D58 ①), shown
 * when it is not the default one: its conditions in words (without the variable names, D58 ⑧),
 * how many patients it holds out of its population, "Restore the default group" and a link to
 * the Explore page. After a restore, one line says so with "Undo" for 10 s. The top bar has a
 * count too, but below 1280 px it is in the menu; this line is in the page itself, at every
 * width.
 *
 * The group is read from the store of this page load: a change made in another tab shows after a
 * reload (a known limit, 15.7).
 */
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { evaluate, type Group } from '../../engine/query/index.ts';
import { Link } from '../../i18n/navigation';
import { useGroupWords } from '../analysis/words';
import { DEFAULT_GROUP, isCustomGroup, useGroup } from '../data/group';
import { useData } from '../data/store';

/** How long "Undo" stays after a restore. */
export const NOTICE_UNDO_MS = 10_000;

/** True when the current group is not the default one. */
export function useCustomGroup(): boolean {
  const group = useGroup((s) => s.group);
  return isCustomGroup(group);
}

export function GroupNotice() {
  const t = useTranslations('groupNotice');
  const tr = useTranslations('grid.groupBar');
  const format = useFormatter();
  const group = useGroup((s) => s.group);
  const setGroup = useGroup((s) => s.setGroup);
  const resetGroup = useGroup((s) => s.resetGroup);
  const prepared = useData((s) => s.prepared);
  // the group's patients out of its population's (the Explore page's count): a group in the
  // safety population is counted out of the treated patients, not the randomized ones
  const counts = useMemo(() => {
    if (!prepared) return null;
    const r = evaluate(prepared, group);
    return r.ok ? { current: r.count, all: r.base } : null;
  }, [prepared, group]);
  const words = useGroupWords();
  const custom = isCustomGroup(group);
  // the group a restore replaced, while "Undo" is offered
  const [undo, setUndo] = useState<Group | null>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const noticeRef = useRef<HTMLElement>(null);
  const focusTo = useRef<'undo' | 'notice' | 'heading' | null>(null);

  useEffect(() => {
    if (!undo) return;
    const id = setTimeout(() => {
      // "Undo" goes away: if it has the focus, the focus goes to the page's heading, not <body>
      if (document.activeElement === undoRef.current) focusTo.current = 'heading';
      setUndo(null);
    }, NOTICE_UNDO_MS);
    return () => clearTimeout(id);
  }, [undo]);
  // the group is no longer the default one (Undo, or a change made some other way): the offer
  // ends
  if (undo && custom) setUndo(null);
  // the buttons go away with a restore and an undo: the focus goes to what replaces them
  useEffect(() => {
    const to = focusTo.current;
    focusTo.current = null;
    if (to === 'undo') undoRef.current?.focus();
    if (to === 'notice') noticeRef.current?.focus();
    if (to === 'heading') {
      const h = document.querySelector<HTMLElement>('#main h1');
      if (h) {
        h.tabIndex = -1;
        h.focus();
      }
    }
  });

  const restore = () => {
    setUndo(group);
    focusTo.current = 'undo';
    resetGroup();
  };
  const doUndo = () => {
    const prev = undo;
    if (!prev) return;
    focusTo.current = 'notice';
    // the offer ends with the render that has the group back
    setGroup(prev);
  };

  // stays in the page, so screen readers hear what a restore and an undo say
  const status = (
    <p className="cl-gnotice__done" role="status" data-testid="group-notice-status">
      {undo && !custom ? (
        <>
          <span>{t('restored')}</span>
          <button
            type="button"
            ref={undoRef}
            className="cl-textbtn"
            onClick={doUndo}
            data-testid="group-notice-undo"
          >
            {t('undo')}
          </button>
        </>
      ) : null}
    </p>
  );
  // the status line keeps its place in the tree. In the notice's place, an empty box that takes
  // the notice's room only while <html> is marked (data-group, D59 ①): a stored group the reader
  // chose, before the store has read it; the static HTML has this box
  if (!custom)
    return (
      <>
        <div className="cl-gnotice-room" aria-hidden="true" data-testid="group-notice-room" />
        {status}
      </>
    );

  const w = words(group);
  // the population is named when it is not the default one
  const withPop = (condition: string | null) =>
    group.population === DEFAULT_GROUP.population
      ? (condition ?? '')
      : condition === null
        ? w.population
        : t('withPopulation', { population: w.population, condition });
  // on screen a list of more than 5 values is shortened; the title has every value
  const what = withPop(w.brief);
  const whole = withPop(w.condition);
  return (
    <>
      <section
        className="cl-gnotice"
        aria-label={t('label')}
        tabIndex={-1}
        ref={noticeRef}
        data-testid="group-notice"
      >
        <p className="cl-gnotice__text">
          <span className="cl-gnotice__k">{t('lead')}</span>
          <span title={whole !== what ? whole : undefined} data-testid="group-notice-what">
            {what}
          </span>
          {counts ? (
            <span data-testid="group-notice-count">
              {t('count', { m: format.number(counts.current), n: format.number(counts.all) })}
            </span>
          ) : null}
        </p>
        <p className="cl-gnotice__actions">
          <span>{t('scope')}</span>
          <button
            type="button"
            className="cl-textbtn"
            onClick={restore}
            data-testid="group-notice-reset"
          >
            {tr('reset')}
          </button>
          <Link href="/explore" prefetch={false} data-testid="group-notice-edit">
            {t('edit')}
          </Link>
        </p>
      </section>
      {status}
    </>
  );
}
