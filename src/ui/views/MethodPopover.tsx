'use client';

/**
 * A tile's ⓘ: the method popover (how the view is made, the population and the variables read,
 * and the way to the Inspector). Shared by the chart tiles (`ViewTile.tsx`) and the tiles drawn
 * from the data in the browser (`DataTile.tsx`).
 */
import { Popover } from 'radix-ui';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { IconButton } from '../components/IconButton';
import { InfoIcon } from '../components/icons';
import { inspectView } from './inspect';

/** Focusable elements, in document order. */
const focusables = () =>
  [
    ...document.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((e) => e.offsetParent !== null || e === document.activeElement);

export function MethodPopover({
  id,
  title,
  method,
  population,
  fields,
}: {
  id: string;
  title: string;
  method: string;
  population: string | null;
  fields: string[];
}) {
  const t = useTranslations('chart');
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const toInspector = useRef(false);
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || e.shiftKey) return;
    const inside = [...e.currentTarget.querySelectorAll<HTMLElement>('a[href], button')];
    if (inside.length && document.activeElement !== inside[inside.length - 1]) return;
    // past the last item: close and continue after the ⓘ button
    e.preventDefault();
    setOpen(false);
    const all = focusables();
    const i = trigger.current ? all.indexOf(trigger.current) : -1;
    requestAnimationFrame(() => (all[i + 1] ?? trigger.current)?.focus());
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <IconButton
          ref={trigger}
          label={t('methodFor', { title })}
          title={t('method')}
          data-testid="tile-method"
        >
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
          onKeyDown={onKeyDown}
          onCloseAutoFocus={(e) => {
            // going to the Inspector: focus goes to its tabs, not back to the ⓘ button
            if (toInspector.current) e.preventDefault();
            toInspector.current = false;
          }}
          data-testid="method-popover"
        >
          <h3 className="cl-method__title">{t('method')}</h3>
          {population ? <p>{population}</p> : null}
          <p>{method}</p>
          {fields.length ? (
            <p>
              {t('sources')}{' '}
              {fields.map((f, i) => (
                <span key={f}>
                  {i ? t('listSep') : ''}
                  <code>{f}</code>
                </span>
              ))}
            </p>
          ) : null}
          <button
            type="button"
            className="cl-linkbtn"
            onClick={() => {
              toInspector.current = true;
              setOpen(false);
              inspectView(id, trigger.current, 'request');
            }}
          >
            {t('openInInspector')}
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
