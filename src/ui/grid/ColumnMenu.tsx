'use client';

/**
 * The column menu (Radix DropdownMenu) and the "About this variable" popover. Both open at a
 * header cell, by mouse or from the keyboard (Shift+F10 / the context-menu key / Alt+Down on
 * the grid), and give focus back to the grid when they close.
 */
import { useTranslations } from 'next-intl';
import { DropdownMenu, Popover } from 'radix-ui';
import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { LineageTree } from '../inspector/LineageView';
import { lineage, type LineageSpecs } from '../inspector/lineage';
import type { ColumnMeta } from './columns';

export type MenuAction =
  | 'asc'
  | 'desc'
  | 'none'
  | 'group'
  | 'ungroup'
  | 'hide'
  | 'left'
  | 'right'
  | 'narrower'
  | 'wider'
  | 'auto'
  | 'about';

/** A zero-height box at the bottom of a header cell, for the menu and popover to hang from
 * (it takes the trigger's ref and props through Radix `asChild`). */
const AnchorBox = forwardRef<HTMLSpanElement, { rect: DOMRect } & HTMLAttributes<HTMLSpanElement>>(
  function AnchorBox({ rect, style, ...rest }, ref) {
    return (
      <span
        ref={ref}
        aria-hidden="true"
        {...rest}
        style={{
          ...style,
          position: 'fixed',
          left: rect.left,
          top: rect.bottom,
          width: rect.width,
          height: 0,
          pointerEvents: 'none',
        }}
      />
    );
  },
);

/** The menu's width (CSS `.cl-menu` min-width). */
const MENU_WIDTH = 230;

export function ColumnMenu({
  col,
  rect,
  pinned,
  sorted,
  grouped,
  first,
  last,
  onAction,
  onClose,
}: {
  col: ColumnMeta;
  rect: DOMRect;
  pinned: boolean;
  sorted: 'asc' | 'desc' | null;
  grouped: boolean;
  first: boolean;
  last: boolean;
  onAction: (a: MenuAction) => void;
  onClose: () => void;
}) {
  const t = useTranslations('grid.menu');
  const item = (a: MenuAction, label: string, disabled = false) => (
    <DropdownMenu.Item
      className="cl-menu__item"
      disabled={disabled}
      onSelect={() => onAction(a)}
      data-action={a}
    >
      {label}
    </DropdownMenu.Item>
  );
  return (
    <DropdownMenu.Root open onOpenChange={(o) => !o && onClose()} modal={false}>
      <DropdownMenu.Trigger asChild>
        <AnchorBox rect={rect} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        {/* always below the header, never over the tool strip: no flipping; when the space
            below is short the menu gets shorter and scrolls */}
        <DropdownMenu.Content
          className="cl-menu"
          side="bottom"
          align={rect.left + MENU_WIDTH + 8 > window.innerWidth ? 'end' : 'start'}
          sideOffset={2}
          avoidCollisions={false}
          style={{ maxHeight: Math.max(0, window.innerHeight - rect.bottom - 2 - 8) }}
          aria-label={t('label', { name: col.name })}
          onCloseAutoFocus={(e) => e.preventDefault()}
          data-testid="column-menu"
        >
          <DropdownMenu.Label className="cl-menu__head">
            <code>{col.name}</code> {col.label}
          </DropdownMenu.Label>
          {item('asc', t('sortAsc'), sorted === 'asc')}
          {item('desc', t('sortDesc'), sorted === 'desc')}
          {item('none', t('sortNone'), sorted === null)}
          <DropdownMenu.Separator className="cl-menu__sep" />
          {grouped ? item('ungroup', t('ungroup')) : item('group', t('group'))}
          <DropdownMenu.Separator className="cl-menu__sep" />
          {item('hide', t('hide'), pinned)}
          {item('left', t('left'), pinned || first)}
          {item('right', t('right'), pinned || last)}
          <DropdownMenu.Separator className="cl-menu__sep" />
          {item('narrower', t('narrower'))}
          {item('wider', t('wider'))}
          {item('auto', t('auto'))}
          <DropdownMenu.Separator className="cl-menu__sep" />
          {item('about', t('about'))}
          {pinned ? <p className="cl-menu__note">{t('pinned')}</p> : null}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function AboutVariable({
  col,
  rect,
  specs,
  onClose,
}: {
  col: ColumnMeta;
  rect: DOMRect;
  specs: LineageSpecs | null;
  onClose: () => void;
}) {
  const t = useTranslations('grid.about');
  const row = (k: string, v: ReactNode) => (
    <>
      <dt>{t(k)}</dt>
      <dd>{v}</dd>
    </>
  );
  return (
    <Popover.Root open onOpenChange={(o) => !o && onClose()}>
      <Popover.Anchor asChild>
        <AnchorBox rect={rect} />
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          className="cl-about"
          align="start"
          sideOffset={2}
          collisionPadding={8}
          onCloseAutoFocus={(e) => e.preventDefault()}
          aria-label={t('title', { name: col.name })}
          data-testid="about-variable"
        >
          <h3 className="cl-about__title">{t('title', { name: col.name })}</h3>
          <dl className="cl-about__list">
            {row('name', <code>{col.name}</code>)}
            {row('label', col.label)}
            {row('table', <code>{col.table}</code>)}
            {row('type', col.type)}
            {col.core ? row('core', col.core) : null}
            {row('registry', col.registered ? <code>{col.registered}</code> : t('notRegistered'))}
            {col.codelists.length
              ? row(
                  'codelist',
                  col.codelists.map((c) => (
                    <span key={c.id} className="cl-about__ct">
                      <code>{c.id}</code> {c.name}
                      {c.values.length ? `: ${c.values.join(', ')}` : ''}
                    </span>
                  )),
                )
              : null}
            {col.values ? row('values', col.values.join(', ')) : null}
            {col.rule ? row('rule', col.rule) : null}
            {col.dateStorage ? row('storage', t(`storage_${col.dateStorage}`)) : null}
          </dl>
          <h4 className="cl-about__sub">{t('lineage')}</h4>
          {specs ? (
            <ul className="cl-lin cl-about__lin">
              <LineageTree node={lineage(col.id, specs)} />
            </ul>
          ) : (
            <p aria-busy="true">…</p>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
