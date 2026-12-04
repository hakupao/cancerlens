'use client';

/**
 * The column menu (Radix DropdownMenu) and the "About this variable" popover. Both open at a
 * header cell, by mouse or from the keyboard (Shift+F10 / the context-menu key / Alt+Down on
 * the grid), and give focus back to the grid when they close. They, and the column filter, hang
 * below the header and never flip over it: when the space below is short they get shorter and
 * scroll (`below`).
 */
import { useTranslations } from 'next-intl';
import { DropdownMenu, Popover } from 'radix-ui';
import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { LineageTree } from '../inspector/LineageView';
import { lineage, type LineageSpecs } from '../inspector/lineage';
import type { ColumnMeta } from './columns';
import { useGridNames } from './names';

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
  | 'filter'
  | 'about';

/** A zero-height box at the bottom of a header cell, for the menu and popover to hang from
 * (it takes the trigger's ref and props through Radix `asChild`). */
export const AnchorBox = forwardRef<
  HTMLSpanElement,
  { rect: DOMRect } & HTMLAttributes<HTMLSpanElement>
>(function AnchorBox({ rect, style, ...rest }, ref) {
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
});

/** The menu's width (CSS `.cl-menu` min-width). */
const MENU_WIDTH = 230;

/** Space kept below a header before a menu or popover opens there, px (the filter, with its
 * list, keeps FILTER_ROOM). */
export const ROOM_BELOW = 240;
export const FILTER_ROOM = 420;

/**
 * Scroll the page so that a header cell is in view with ROOM_BELOW px under it (and not under
 * the sticky tool strip), then return its box: the anchor of a menu or popover.
 */
export function anchorAt(el: HTMLElement, room = ROOM_BELOW): DOMRect {
  let r = el.getBoundingClientRect();
  const shell = document.querySelector('.cl-shell')?.getBoundingClientRect().bottom ?? 0;
  // never so much that the header would go under the tool strip
  const keep = Math.min(room, Math.max(0, window.innerHeight - shell - 8 - r.height));
  const short = r.bottom + keep - window.innerHeight;
  const hidden = shell + 8 - r.top;
  const by = hidden > 0 ? -hidden : short > 0 ? short : 0;
  if (by !== 0) {
    window.scrollBy({ top: by, behavior: 'instant' });
    r = el.getBoundingClientRect();
  }
  return r;
}

/** Space kept between a menu or popover and the window's edges, px. */
const EDGE = 8;

/**
 * Props of a menu or popover that hangs below its header. It is never flipped over the header:
 * it is at most as tall as the space below (and `cap` of the window's height), so it always fits
 * there and the collision handling never has a reason to flip it. Sideways it is kept inside the
 * window, EDGE px from both edges (shifted, whatever the column's position).
 */
export function below(rect: DOMRect, width: number, cap = 1) {
  const room = window.innerHeight - rect.bottom - 2 - EDGE - 2;
  return {
    side: 'bottom' as const,
    align: rect.left + width + EDGE > window.innerWidth ? ('end' as const) : ('start' as const),
    sideOffset: 2,
    avoidCollisions: true,
    collisionPadding: EDGE,
    sticky: 'always' as const,
    style: { maxHeight: Math.max(0, Math.min(room, window.innerHeight * cap)) },
  };
}

export function ColumnMenu({
  col,
  rect,
  pinned,
  sorted,
  grouped,
  first,
  last,
  filterable,
  onAction,
  onClose,
}: {
  col: ColumnMeta;
  rect: DOMRect;
  pinned: boolean;
  /** The column has a distribution, so a filter. */
  filterable: boolean;
  sorted: 'asc' | 'desc' | null;
  grouped: boolean;
  first: boolean;
  last: boolean;
  onAction: (a: MenuAction) => void;
  onClose: () => void;
}) {
  const t = useTranslations('grid.menu');
  const named = useGridNames().column(col);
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
          {...below(rect, MENU_WIDTH)}
          aria-label={t('label', { name: col.name })}
          onCloseAutoFocus={(e) => e.preventDefault()}
          data-testid="column-menu"
        >
          <DropdownMenu.Label className="cl-menu__head">
            <code>{col.name}</code> {named}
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
          {item('filter', t('filter'), !filterable)}
          {item('about', t('about'))}
          {pinned ? <p className="cl-menu__note">{t('pinned')}</p> : null}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** The popover's width (CSS `.cl-about`). */
const ABOUT_WIDTH = 400;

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
          {...below(rect, ABOUT_WIDTH, 0.6)}
          onCloseAutoFocus={(e) => e.preventDefault()}
          aria-label={t('title', { name: col.name })}
          data-testid="about-variable"
        >
          <h3 className="cl-about__title">{t('title', { name: col.name })}</h3>
          {col.joined ? (
            <p className="cl-about__joined" data-testid="about-joined">
              {t('joined', { table: col.table })}
            </p>
          ) : null}
          <dl className="cl-about__list">
            {row('name', <code>{col.joined ?? col.name}</code>)}
            {row('label', col.label)}
            {row('table', <code>{col.joined ? 'ADSL' : col.table}</code>)}
            {row('type', col.type)}
            {col.core ? row('core', col.core) : null}
            {row(
              'registry',
              col.registered ? (
                <code>{col.registered}</code>
              ) : (
                <>
                  {t('notRegistered')}
                  <span className="cl-about__why" data-testid="not-filterable">
                    {t('notFilterable')}
                  </span>
                </>
              ),
            )}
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
