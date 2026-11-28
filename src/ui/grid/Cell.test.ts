import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ARM_STYLE, fixedToken, HATCHED, OUTLINED } from '../charts/tokens.ts';
import { CellContent } from './Cell.tsx';
import type { ColumnMeta } from './columns.ts';
import type { Colours } from './dataset.ts';

/** The marks beside a cell's text (the text itself is cellText, tested in model.test.ts). */
const colours: Colours = {
  arms: {},
  armStyle: ARM_STYLE,
  fixed: fixedToken,
  hatched: HATCHED,
  outlined: OUTLINED,
};
const t = { missing: 'missing', event: 'event', censored: 'censored' };
const col = (over: Partial<ColumnMeta>) =>
  ({
    id: 'T.X',
    name: 'X',
    render: 'text',
    type: 'Char',
    coloured: false,
    armCodes: null,
    dateStorage: null,
    ...over,
  }) as ColumnMeta;
const html = (c: ColumnMeta, value: string | number | null) =>
  renderToStaticMarkup(createElement(CellContent, { col: c, value, scale: undefined, colours, t }));

describe('cell marks', () => {
  it('a flag: a filled glyph for Y, a hollow one for N', () => {
    const f = col({ id: 'ADSL.SAFFL', name: 'SAFFL', render: 'flag' });
    expect(html(f, 'Y')).toContain('cl-glyph cl-glyph--on');
    expect(html(f, 'N')).toContain('class="cl-glyph"');
    expect(html(f, 'N')).not.toContain('cl-glyph--on');
  });
  it('CNSR: filled for an event (0), hollow and said for a censored time (1)', () => {
    const c = col({ id: 'ADTTE.CNSR', name: 'CNSR', render: 'category', type: 'Num' });
    expect(html(c, 0)).toContain('cl-glyph--on');
    expect(html(c, 1)).not.toContain('cl-glyph--on');
    expect(html(c, 1)).toContain('censored');
  });
  it('a missing value: a hidden dash and "missing" for screen readers', () => {
    expect(html(col({}), null)).toBe(
      '<span class="cl-cell__na"><span aria-hidden="true">—</span><span class="cl-sr-only">missing</span></span>',
    );
  });
});
