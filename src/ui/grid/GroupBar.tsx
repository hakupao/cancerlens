'use client';

/**
 * The conditions of the current group, beside the rows switch: the population (its short name,
 * or its code in "Variable names" mode), then one tag per
 * top-level condition with a button that removes it, and "Restore the default group". A group
 * whose `where` is not an `and` is one tag as a whole (only the reset takes it away). Removing a
 * tag and the reset are two of the three ways this page writes the current group (the third is
 * the filter's Apply).
 */
import { useTranslations } from 'next-intl';
import type { Group } from '../../engine/query/index.ts';
import { CloseIcon } from '../components/icons';
import type { Parts } from '../group/describe';
import { topConditions } from '../group/edit';

export function GroupBar({
  group,
  isDefault,
  describe,
  describeTag,
  codes,
  onRemove,
  onReset,
}: {
  group: Group;
  /** The group is the default one (nothing to restore). */
  isDefault: boolean;
  describe: (condition: unknown) => string;
  /** The same text in two parts: the variable (shortened when space is short) and the values
   * (always whole). */
  describeTag: (condition: unknown) => Parts;
  /** "Variable names" mode: the population by its code, else by its short name (D58 ⑧). */
  codes: boolean;
  onRemove: (index: number) => void;
  onReset: () => void;
}) {
  const t = useTranslations('grid.groupBar');
  const pops = useTranslations('chart.populations');
  const short = useTranslations('chart.populationsShort');
  const top = topConditions(group);
  const whole = top === null ? describe(group.where) : null;
  return (
    <ul className="cl-gbar" aria-label={t('label')} data-testid="group-bar">
      <li
        // the code face only for the code ("Variable names" mode); a short name looks like a tag
        className={`cl-gbar__tag cl-gbar__tag--pop${codes ? ' cl-gbar__tag--code' : ''}`}
        title={pops(group.population)}
        data-testid="group-population"
      >
        <span className="cl-sr-only">{t('population', { name: pops(group.population) })}</span>
        <span aria-hidden="true">{codes ? group.population : short(group.population)}</span>
      </li>
      {whole !== null ? (
        <li className="cl-gbar__tag" title={whole} data-testid="group-tag">
          <TagText parts={describeTag(group.where)} full={whole} />
        </li>
      ) : (
        top!.map((c, i) => {
          const text = describe(c);
          return (
            // a tag is its place in the and: the same condition twice is two tags
            <li key={i} className="cl-gbar__tag" title={text} data-testid="group-tag">
              <TagText parts={describeTag(c)} full={text} />
              <button
                type="button"
                className="cl-gbar__remove"
                aria-label={t('remove', { condition: text })}
                onClick={() => onRemove(i)}
                data-testid="group-tag-remove"
              >
                <CloseIcon />
              </button>
            </li>
          );
        })
      )}
      {isDefault ? null : (
        <li>
          <button
            type="button"
            className="cl-linkbtn cl-gbar__reset"
            onClick={onReset}
            data-testid="group-reset"
          >
            {t('reset')}
          </button>
        </li>
      )}
    </ul>
  );
}

/** A tag's text: the variable part gives way when space is short, the values never do. A list
 * of more than 5 values is shortened on screen; screen readers get the full text (`full`). */
function TagText({ parts, full }: { parts: Parts; full: string }) {
  const hide = parts.head + parts.tail !== full || undefined;
  return (
    <span className="cl-gbar__text">
      {parts.head ? (
        <span className="cl-gbar__head" aria-hidden={hide}>
          {parts.head}
        </span>
      ) : null}
      <span className="cl-gbar__tail" aria-hidden={hide}>
        {parts.tail}
      </span>
      {hide ? <span className="cl-sr-only">{full}</span> : null}
    </span>
  );
}
