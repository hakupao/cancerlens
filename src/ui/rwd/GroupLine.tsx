'use client';

/**
 * The cohort's current group in one line, at the top of the cohort's pages: every patient, or the
 * patients of the group and its conditions in words (`group/describe.ts`, with the cohort's
 * field and value names). Rendered from the first paint with a line's height, so nothing moves
 * when the stored group and the data arrive; a long description is cut with an ellipsis (the
 * whole text is the line's title and is read out).
 */
import { useFormatter, useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { Link } from '../../i18n/navigation';
import type { RwdSelection } from '../data/rwd-select';
import { describeCondition, type Translate } from '../group/describe';
import { RWD_FIELD_SET, useRwdNames } from './fields';

export function GroupLine({ selection, link }: { selection: RwdSelection | null; link: boolean }) {
  const t = useTranslations('rwd.group');
  const words = useTranslations('groupText') as unknown as Translate;
  const names = useRwdNames();
  const format = useFormatter();
  const text = useMemo(() => {
    if (!selection || selection.all || selection.failed) return null;
    return describeCondition(
      selection.group.where,
      words,
      (id) => names.field(id) ?? RWD_FIELD_SET.pick(id)?.label ?? null,
      (id) => RWD_FIELD_SET.pick(id)?.values ?? null,
      (id, v) => names.value(id, v),
      false,
    );
  }, [selection, words, names]);
  const head = !selection
    ? t('loading')
    : selection.failed
      ? t('failed')
      : selection.all
        ? t('all', { n: format.number(selection.base) })
        : t('some', { n: format.number(selection.count), all: format.number(selection.base) });
  const full = text ? `${head} ${text}` : head;
  return (
    <p className="cl-rwd-group" data-testid="rwd-group-line" title={full}>
      <span className="cl-rwd-group__text">
        <span className="cl-rwd-group__head" data-testid="rwd-group-head">
          {head}
        </span>
        {text ? (
          <>
            {' '}
            <span className="cl-rwd-group__where" data-testid="rwd-group-where">
              {text}
            </span>
          </>
        ) : null}
      </span>
      {link ? (
        <Link
          href="/rwd/explore"
          prefetch={false}
          className="cl-rwd-group__link"
          data-testid="rwd-group-change"
        >
          {t('change')}
        </Link>
      ) : null}
    </p>
  );
}
