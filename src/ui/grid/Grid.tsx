'use client';

/**
 * The data grid: an ARIA grid (one tab stop, `aria-activedescendant`) with a sticky header, the
 * subject key pinned on the left, virtualized rows and plain (not virtualized) columns. The
 * active cell's row is always rendered, so the active descendant exists even when it is
 * scrolled out of view; the next key press scrolls it back first.
 *
 * It computes nothing about the data: lines, groups, means, scales and texts come from the grid
 * model (./model.ts) through its props.
 */
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import type { Key } from '../../engine/aggregate/index.ts';
import { CellContent, valueFill, type CellText } from './Cell';
import type { Colours } from './dataset';
import type { ColumnMeta, Value } from './columns';
import type { ColumnDist } from './distribution';
import {
  cellText,
  missingShare,
  type Group,
  type Item,
  type Scale,
  type Sort,
  type TableIndex,
} from './model';
import { useGridNames } from './names';

export const ROW_H = 32;
/** Header: the label, the distribution and the missing share, one line each, in every table. */
export const HEADER_H = 76;

/** What a column header shows under its label. */
export interface HeadInfo {
  /** The engine's distribution over the rows shown (registered columns only). */
  dist: ColumnDist | null;
  /** Missing rows among the rows shown; null while nothing can be counted. */
  missing: { missing: number; rows: number } | null;
  /** Filter: on (current group), read only (all records, a subject), or none (not registered). */
  filter: 'on' | 'readonly' | null;
}

export interface Cellpos {
  line: number;
  col: number;
}

export interface GridTexts extends CellText {
  label: string;
  describe: string;
  openSubject: (id: string) => string;
  groupLabel: (g: Group, value: string) => string;
  mean: (mean: number, n: number) => string;
  noMean: string;
  missingGroup: string;
  menu: (name: string) => string;
  missingNone: string;
  /** No row shown: no share to give. */
  missingEmpty: string;
  missingEmptySr: string;
  missingLess: string;
  missingPct: (pct: number) => string;
  missingSr: (missing: number, rows: number) => string;
  values: (n: number) => string;
  chart: (name: string, readOnly: boolean) => string;
  /** The mark after the label of a column joined from ADSL. */
  fromAdsl: string;
}

export interface GridHandle {
  focus: () => void;
  /** Make a column the active cell's column and scroll it into view. */
  showColumn: (col: number) => void;
  /** Make a column's header the active cell, scroll it into view and focus the grid. */
  focusHeader: (col: number) => void;
}

export interface GridProps {
  id: string;
  index: TableIndex;
  columns: ColumnMeta[];
  widths: number[];
  pinned: number;
  lines: Item[];
  groups: Group[] | null;
  expanded: ReadonlySet<string>;
  scales: Record<string, Scale>;
  sort: Sort | null;
  headers: 'label' | 'name';
  colours: Colours;
  highlight: string | null;
  /** Header contents by column name (none: an empty distribution line). */
  heads: Record<string, HeadInfo>;
  texts: GridTexts;
  onSort: (col: ColumnMeta) => void;
  onToggle: (g: Group) => void;
  onSubject: (usubjid: string) => void;
  onMenu: (col: ColumnMeta, anchor: HTMLElement) => void;
  /** Open a column's filter, with the keys brushed on its header (null: none). */
  onFilter: (col: ColumnMeta, anchor: HTMLElement, keys: Key[] | null) => void;
  onResize: (col: ColumnMeta, width: number, done: boolean) => void;
  onMove: (col: ColumnMeta, to: number) => void;
  onCopy: (rows: number[], cols: ColumnMeta[]) => void;
  /** Escape after the range is cleared: true when the page used it (closed the panel). */
  onEscape: () => boolean;
  /** The text of a group key, by the group column. */
  groupValue: (v: Value) => string;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export const Grid = forwardRef<GridHandle, GridProps>(function Grid(p, ref) {
  const scroller = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<Cellpos>({ line: -1, col: 0 });
  const [anchor, setAnchor] = useState<Cellpos | null>(null);
  const nLines = p.lines.length;
  const nCols = p.columns.length;
  // keep the active cell inside the grid when the lines or columns change
  const a: Cellpos = {
    line: clamp(active.line, -1, nLines - 1),
    col: clamp(active.col, 0, Math.max(0, nCols - 1)),
  };

  const activeLine = useRef(a.line);
  activeLine.current = a.line;
  const virtual = useVirtualizer({
    count: nLines,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_H,
    overscan: 10,
    paddingStart: HEADER_H,
    scrollPaddingStart: HEADER_H,
    rangeExtractor: useCallback((r: Parameters<typeof defaultRangeExtractor>[0]) => {
      const list = defaultRangeExtractor(r);
      if (activeLine.current >= 0 && !list.includes(activeLine.current)) {
        list.push(activeLine.current);
        list.sort((x, y) => x - y);
      }
      return list;
    }, []),
  });

  const left = (c: number) => p.widths.slice(0, c).reduce((s, w) => s + w, 0);
  const pinnedWidth = left(p.pinned);
  const total = left(nCols);

  const scrollToCell = useCallback(
    (pos: Cellpos) => {
      const el = scroller.current;
      if (!el) return;
      if (pos.line >= 0) virtual.scrollToIndex(pos.line, { align: 'auto' });
      if (pos.col >= p.pinned) {
        const x = p.widths.slice(0, pos.col).reduce((s, w) => s + w, 0);
        const w = p.widths[pos.col] ?? 0;
        if (x - pinnedWidth < el.scrollLeft) el.scrollLeft = x - pinnedWidth;
        else if (x + w > el.scrollLeft + el.clientWidth) el.scrollLeft = x + w - el.clientWidth;
      }
    },
    [virtual, p.pinned, p.widths, pinnedWidth],
  );

  useImperativeHandle(
    ref,
    () => ({
      focus: () => scroller.current?.focus({ preventScroll: true }),
      showColumn: (col) => {
        const pos = { line: a.line, col };
        setActive(pos);
        setAnchor(null);
        requestAnimationFrame(() => scrollToCell(pos));
      },
      focusHeader: (col) => {
        const pos = { line: -1, col };
        setActive(pos);
        setAnchor(null);
        scroller.current?.focus({ preventScroll: true });
        requestAnimationFrame(() => scrollToCell(pos));
      },
    }),
    [a.line, scrollToCell],
  );

  const cellId = (pos: Cellpos) =>
    pos.line < 0 ? `${p.id}-h${pos.col}` : `${p.id}-r${pos.line}c${pos.col}`;
  const range = anchor
    ? {
        l0: Math.min(anchor.line, a.line),
        l1: Math.max(anchor.line, a.line),
        c0: Math.min(anchor.col, a.col),
        c1: Math.max(anchor.col, a.col),
      }
    : { l0: a.line, l1: a.line, c0: a.col, c1: a.col };

  const move = (to: Cellpos, extend: boolean) => {
    const pos = { line: clamp(to.line, -1, nLines - 1), col: clamp(to.col, 0, nCols - 1) };
    if (extend) setAnchor(anchor ?? a);
    else setAnchor(null);
    setActive(pos);
    scrollToCell(pos);
  };

  const recordsIn = (l0: number, l1: number) => {
    const rows: number[] = [];
    for (let l = Math.max(0, l0); l <= l1; l++) {
      const it = p.lines[l];
      if (it && 'row' in it) rows.push(it.row);
    }
    return rows;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== scroller.current) return;
    // focus rings come back with the keys (a click shows the selection, not a ring)
    delete scroller.current.dataset['pointer'];
    const mod = e.ctrlKey || e.metaKey;
    const page = Math.max(1, Math.floor((scroller.current!.clientHeight - HEADER_H) / ROW_H) - 1);
    const nav: Record<string, () => Cellpos> = {
      ArrowUp: () => ({ line: a.line - 1, col: a.col }),
      ArrowDown: () => ({ line: a.line + 1, col: a.col }),
      ArrowLeft: () => ({ line: a.line, col: a.col - 1 }),
      ArrowRight: () => ({ line: a.line, col: a.col + 1 }),
      Home: () => (mod ? { line: 0, col: 0 } : { line: a.line, col: 0 }),
      End: () => (mod ? { line: nLines - 1, col: nCols - 1 } : { line: a.line, col: nCols - 1 }),
      PageUp: () => ({ line: Math.max(a.line === -1 ? -1 : 0, a.line - page), col: a.col }),
      PageDown: () => ({ line: a.line + page, col: a.col }),
    };
    const col = p.columns[a.col];
    if (
      (e.key === 'F10' && e.shiftKey) ||
      e.key === 'ContextMenu' ||
      (e.altKey && e.key === 'ArrowDown')
    ) {
      e.preventDefault();
      const head = document.getElementById(cellId({ line: -1, col: a.col }));
      if (col && head) p.onMenu(col, head);
      return;
    }
    if (nav[e.key] && !e.altKey) {
      e.preventDefault();
      // a key press first brings a scrolled-away active cell back
      move(nav[e.key]!(), e.shiftKey);
      return;
    }
    if (mod && (e.key === 'c' || e.key === 'C')) {
      e.preventDefault();
      const rows = recordsIn(range.l0, range.l1);
      // only record lines are copied: group lines in the block are left out
      p.onCopy(rows, p.columns.slice(range.c0, range.c1 + 1));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      scrollToCell(a);
      if (a.line < 0) {
        if (col) p.onSort(col);
        return;
      }
      const it = p.lines[a.line];
      if (it && 'group' in it) p.onToggle(p.groups![it.group]!);
      else if (it && col && col.render === 'subject') {
        const s = p.index.subject[it.row];
        if (s) p.onSubject(s);
      }
      return;
    }
    if (e.key === 'Escape') {
      if (anchor && (anchor.line !== a.line || anchor.col !== a.col)) {
        e.preventDefault();
        setAnchor(null);
      } else if (p.onEscape()) e.preventDefault();
    }
  };

  const onCellDown = (pos: Cellpos, e: MouseEvent) => {
    if (e.button !== 0) return;
    if (scroller.current) scroller.current.dataset['pointer'] = '';
    if (e.shiftKey) {
      e.preventDefault();
      setAnchor(anchor ?? a);
    } else setAnchor(null);
    setActive(pos);
    scroller.current?.focus({ preventScroll: true });
  };

  // a highlighted column (from ?var=) becomes the active column and is scrolled into view
  const highlightIndex = p.highlight ? p.columns.findIndex((c) => c.name === p.highlight) : -1;
  useLayoutEffect(() => {
    if (highlightIndex < 0) return;
    const pos = { line: -1, col: highlightIndex };
    setActive(pos);
    setAnchor(null);
    scrollToCell(pos);
    // only when the target changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightIndex, p.id]);

  // a new table starts at the top left
  useEffect(() => {
    if (highlightIndex >= 0) return;
    setActive({ line: -1, col: 0 });
    setAnchor(null);
    scroller.current?.scrollTo({ top: 0, left: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id]);

  const template = p.widths.map((w) => `${w}px`).join(' ');
  const sticky = (c: number): CSSProperties | undefined =>
    c < p.pinned ? { position: 'sticky', left: left(c), zIndex: 2 } : undefined;
  const items = virtual.getVirtualItems();

  return (
    <div
      ref={scroller}
      id={p.id}
      className="cl-grid"
      role="grid"
      tabIndex={0}
      aria-label={p.texts.label}
      aria-describedby={`${p.id}-keys`}
      aria-rowcount={nLines + 1}
      aria-colcount={nCols}
      aria-multiselectable="true"
      aria-activedescendant={nCols ? cellId(a) : undefined}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (e.target === scroller.current) delete scroller.current.dataset['pointer'];
      }}
      data-testid="grid"
    >
      <span id={`${p.id}-keys`} className="cl-sr-only">
        {p.texts.describe}
      </span>
      <div className="cl-grid__canvas" style={{ height: virtual.getTotalSize(), width: total }}>
        <div
          className="cl-grid__head"
          role="row"
          aria-rowindex={1}
          style={{ gridTemplateColumns: template, width: total, height: HEADER_H }}
        >
          {p.columns.map((c, ci) => (
            <HeaderCell
              key={c.name}
              id={cellId({ line: -1, col: ci })}
              col={c}
              index={ci}
              width={p.widths[ci]!}
              style={sticky(ci)}
              active={a.line === -1 && a.col === ci}
              selected={inRange(range, -1, ci)}
              sort={p.sort?.column === c.name ? p.sort.dir : null}
              headers={p.headers}
              highlight={p.highlight === c.name}
              pinned={ci < p.pinned}
              head={p.heads[c.name]}
              colours={p.colours}
              texts={p.texts}
              onDown={(e) => onCellDown({ line: -1, col: ci }, e)}
              onSort={() => p.onSort(c)}
              onMenu={(el) => p.onMenu(c, el)}
              onFilter={(el, keys) => p.onFilter(c, el, keys)}
              onResize={(w, done) => p.onResize(c, w, done)}
              onReorder={(to) => {
                const ti = p.columns.findIndex((x) => x.name === to);
                if (ti >= p.pinned && ci >= p.pinned && ti !== ci) p.onMove(c, ti);
              }}
            />
          ))}
        </div>
        {items.map((v) => {
          const it = p.lines[v.index]!;
          return (
            <Line
              key={v.key}
              line={v.index}
              item={it}
              top={v.start}
              template={template}
              width={total}
              gridId={p.id}
              columns={p.columns}
              index={p.index}
              groups={p.groups}
              expanded={p.expanded}
              scales={p.scales}
              colours={p.colours}
              pinned={p.pinned}
              pinnedWidth={pinnedWidth}
              lefts={p.widths.map((_, c) => left(c))}
              activeCol={a.line === v.index ? a.col : -1}
              rangeCols={
                range.l0 <= v.index && v.index <= range.l1 ? `${range.c0}:${range.c1}` : ''
              }
              highlight={p.highlight}
              texts={p.texts}
              groupValue={p.groupValue}
              onCellDown={onCellDown}
              onSubject={p.onSubject}
              onToggle={p.onToggle}
            />
          );
        })}
      </div>
    </div>
  );
});

const inRange = (r: { l0: number; l1: number; c0: number; c1: number }, l: number, c: number) =>
  r.l0 <= l && l <= r.l1 && r.c0 <= c && c <= r.c1;

const HeaderCell = memo(function HeaderCell({
  id,
  col,
  index,
  width,
  style,
  active,
  selected,
  sort,
  headers,
  highlight,
  pinned,
  head,
  colours,
  texts,
  onDown,
  onSort,
  onMenu,
  onFilter,
  onResize,
  onReorder,
}: {
  id: string;
  col: ColumnMeta;
  index: number;
  width: number;
  style: CSSProperties | undefined;
  active: boolean;
  selected: boolean;
  sort: 'asc' | 'desc' | null;
  headers: 'label' | 'name';
  highlight: boolean;
  pinned: boolean;
  head: HeadInfo | undefined;
  colours: Colours;
  texts: GridTexts;
  onDown: (e: MouseEvent) => void;
  onSort: () => void;
  onMenu: (el: HTMLElement) => void;
  onFilter: (el: HTMLElement, keys: Key[] | null) => void;
  onResize: (w: number, done: boolean) => void;
  onReorder: (to: string) => void;
}) {
  const self = useRef<HTMLDivElement>(null);
  // "Labels": the field's name in the reader's language where the dictionary has one (./names.ts)
  const named = useGridNames().column(col);
  const shown = headers === 'label' ? named : col.name;
  const other = headers === 'label' ? col.name : named;
  // drag a header onto another to move the column there (the column menu does it by keyboard)
  const moved = useRef(false);
  const startMove = (e: MouseEvent) => {
    if (pinned || e.button !== 0 || e.shiftKey) return;
    const x0 = e.clientX;
    moved.current = false;
    const move = (ev: globalThis.MouseEvent) => {
      if (!moved.current && Math.abs(ev.clientX - x0) > 6) {
        moved.current = true;
        document.documentElement.classList.add('cl-moving-column');
      }
    };
    const up = (ev: globalThis.MouseEvent) => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      document.documentElement.classList.remove('cl-moving-column');
      if (!moved.current) return;
      const over = document.elementFromPoint(ev.clientX, ev.clientY);
      const to = over instanceof Element ? over.closest<HTMLElement>('[role=columnheader]') : null;
      if (to?.dataset['col']) onReorder(to.dataset['col']);
      // the click that ends a drag does not sort
      setTimeout(() => (moved.current = false), 0);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  const startResize = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const move = (ev: globalThis.MouseEvent) => onResize(width + ev.clientX - x0, false);
    const up = (ev: globalThis.MouseEvent) => {
      onResize(width + ev.clientX - x0, true);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  return (
    <div
      ref={self}
      id={id}
      role="columnheader"
      aria-colindex={index + 1}
      aria-sort={sort === 'asc' ? 'ascending' : sort === 'desc' ? 'descending' : undefined}
      aria-selected={selected}
      className={`cl-grid__hcell${active ? ' is-active' : ''}${highlight ? ' is-highlight' : ''}${pinned ? ' is-pinned' : ''}${col.type === 'Num' ? ' is-num' : ''}`}
      style={style}
      title={other}
      onMouseDown={(e) => {
        onDown(e);
        startMove(e);
      }}
      data-col={col.name}
    >
      <span className="cl-grid__htop">
        <span className="cl-grid__hlabel" onClick={() => !moved.current && onSort()}>
          <span className={headers === 'name' ? 'cl-mono' : undefined}>{shown}</span>
          {col.joined && headers === 'label' ? (
            <span className="cl-grid__from" data-testid="from-adsl">
              <span className="cl-sr-only">, </span>
              {texts.fromAdsl}
            </span>
          ) : null}
          {sort ? (
            <span className="cl-grid__sort" aria-hidden="true">
              {sort === 'asc' ? '▲' : '▼'}
            </span>
          ) : null}
        </span>
        <button
          type="button"
          tabIndex={-1}
          className="cl-grid__menu"
          aria-label={texts.menu(col.name)}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => self.current && onMenu(self.current)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4.5 6.5 8 10l3.5-3.5" />
          </svg>
        </button>
      </span>
      <span className="cl-grid__hdist">
        {head?.dist && head.filter && hasBars(head.dist) ? (
          <HeadChart
            col={col}
            dist={head.dist}
            width={width - 16}
            readOnly={head.filter === 'readonly'}
            colours={colours}
            texts={texts}
            onOpen={(keys) => self.current && onFilter(self.current, keys)}
          />
        ) : null}
      </span>
      <span className="cl-grid__hmiss">
        {head?.missing ? missingText(head.missing, texts) : null}
      </span>
      <span className="cl-grid__resize" aria-hidden="true" onMouseDown={startResize} />
    </div>
  );
});

/** The missing share of a column (model.ts `missingShare`), with the counts for screen readers. */
function missingText(m: { missing: number; rows: number }, t: GridTexts) {
  const share = missingShare(m.missing, m.rows);
  const shown =
    share.kind === 'empty'
      ? t.missingEmpty
      : share.kind === 'none'
        ? t.missingNone
        : share.kind === 'less'
          ? t.missingLess
          : t.missingPct(share.pct);
  const said =
    share.kind === 'empty'
      ? t.missingEmptySr
      : share.kind === 'none'
        ? t.missingNone
        : t.missingSr(m.missing, m.rows);
  return (
    <span data-missing={m.missing} data-rows={m.rows}>
      <span aria-hidden="true">{shown}</span>
      <span className="cl-sr-only">{said}</span>
    </span>
  );
}

/** A distribution has something to draw: some row is shown and some value bucket exists (no
 * rows: the header shows only "—", like every other column). */
export const hasBars = (d: ColumnDist) => d.units > 0 && d.buckets.some((b) => b.key !== null);

/**
 * The header's small distribution: one bar per value or bin (the missing bucket is the line
 * below), drawn as inline SVG. A click or a drag across bars opens the filter with those bars
 * selected; the press does not start a column move or a sort. A column with too many values
 * says how many it has instead.
 */
const HeadChart = memo(function HeadChart({
  col,
  dist,
  width,
  readOnly,
  colours,
  texts,
  onOpen,
}: {
  col: ColumnMeta;
  dist: ColumnDist;
  width: number;
  readOnly: boolean;
  colours: Colours;
  texts: GridTexts;
  onOpen: (keys: Key[] | null) => void;
}) {
  const bars = dist.buckets.filter((b) => b.key !== null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const label = texts.chart(col.name, readOnly);
  const about = useId();
  if (dist.chart === 'values')
    // named by what it shows ("26 values", WCAG 2.5.3 label in name); what it opens is its
    // description
    return (
      <>
        <button
          type="button"
          tabIndex={-1}
          className="cl-grid__hvalues"
          aria-describedby={about}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => onOpen(null)}
        >
          {texts.values(dist.values)}
        </button>
        <span id={about} className="cl-sr-only">
          {label}
        </span>
      </>
    );
  const w = Math.max(8, width);
  const h = 18;
  const n = Math.max(1, bars.length);
  const step = w / n;
  const top = Math.max(1, ...bars.map((b) => b.count));
  const at = (svg: Element, x: number) => {
    const r = svg.getBoundingClientRect();
    return Math.max(0, Math.min(n - 1, Math.floor(((x - r.left) / r.width) * n)));
  };
  const start = (e: MouseEvent<SVGSVGElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (e.button !== 0) return;
    const svg = e.currentTarget;
    const i = at(svg, e.clientX);
    let cur = { from: i, to: i };
    setDrag(cur);
    const move = (ev: globalThis.MouseEvent) => {
      cur = { from: i, to: at(svg, ev.clientX) };
      setDrag(cur);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      setDrag(null);
      const lo = Math.min(cur.from, cur.to);
      const hi = Math.max(cur.from, cur.to);
      onOpen(readOnly ? null : bars.slice(lo, hi + 1).map((b) => b.key));
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  const lo = drag ? Math.min(drag.from, drag.to) : -1;
  const hi = drag ? Math.max(drag.from, drag.to) : -2;
  return (
    <svg
      className={`cl-grid__hchart${readOnly ? ' is-readonly' : ''}`}
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label={label}
      onMouseDown={start}
      data-bars={bars.length}
    >
      {bars.map((b, i) => {
        const bh = b.count > 0 ? Math.max(1.5, (b.count / top) * (h - 2)) : 0;
        const on = i >= lo && i <= hi;
        return (
          <g key={String(b.key)}>
            <rect
              className="cl-grid__hbar-hit"
              x={i * step}
              y={0}
              width={step}
              height={h}
              fill="transparent"
            />
            {bh > 0 ? (
              <rect
                x={i * step + (step > 3 ? 0.5 : 0)}
                y={h - bh}
                width={Math.max(1, step - (step > 3 ? 1 : 0))}
                height={bh}
                style={{ fill: valueFill(col, b.key, colours) }}
              />
            ) : null}
            {on ? (
              <rect
                className="cl-grid__hbar-on"
                x={i * step + 0.75}
                y={0.75}
                width={Math.max(0.5, step - 1.5)}
                height={h - 1.5}
              />
            ) : null}
          </g>
        );
      })}
      <line className="cl-grid__hbase" x1={0} x2={w} y1={h - 0.5} y2={h - 0.5} />
    </svg>
  );
});

const Line = memo(function Line(p: {
  line: number;
  item: Item;
  top: number;
  template: string;
  width: number;
  gridId: string;
  columns: ColumnMeta[];
  index: TableIndex;
  groups: Group[] | null;
  expanded: ReadonlySet<string>;
  scales: Record<string, Scale>;
  colours: Colours;
  pinned: number;
  pinnedWidth: number;
  lefts: number[];
  activeCol: number;
  rangeCols: string;
  highlight: string | null;
  texts: GridTexts;
  groupValue: (v: Value) => string;
  onCellDown: (pos: Cellpos, e: MouseEvent) => void;
  onSubject: (s: string) => void;
  onToggle: (g: Group) => void;
}) {
  const [c0, c1] = p.rangeCols ? p.rangeCols.split(':').map(Number) : [-1, -2];
  const style: CSSProperties = {
    gridTemplateColumns: p.template,
    width: p.width,
    transform: `translateY(${p.top}px)`,
    height: ROW_H,
  };
  const cellClass = (ci: number) =>
    `cl-grid__cell${ci === p.activeCol ? ' is-active' : ''}${ci >= c0! && ci <= c1! ? ' is-selected' : ''}${ci < p.pinned ? ' is-pinned' : ''}${p.columns[ci]!.name === p.highlight ? ' is-highlight' : ''}${p.columns[ci]!.type === 'Num' ? ' is-num' : ''}`;
  const sticky = (ci: number): CSSProperties | undefined =>
    ci < p.pinned ? { position: 'sticky', left: p.lefts[ci], zIndex: 1 } : undefined;

  if ('group' in p.item) {
    const g = p.groups![p.item.group]!;
    const open = p.expanded.has(JSON.stringify(g.key));
    const value = g.key === null ? p.texts.missingGroup : p.groupValue(g.key);
    return (
      <div
        className="cl-grid__row cl-grid__row--group"
        role="row"
        aria-rowindex={p.line + 2}
        aria-expanded={open}
        style={style}
        data-line={p.line}
      >
        {p.columns.map((c, ci) => {
          const m = g.means[c.name];
          return (
            <div
              key={c.name}
              id={`${p.gridId}-r${p.line}c${ci}`}
              role="gridcell"
              aria-colindex={ci + 1}
              aria-selected={ci >= c0! && ci <= c1!}
              className={cellClass(ci)}
              style={
                ci === 0
                  ? { position: 'sticky', left: 0, zIndex: 1, overflow: 'visible' }
                  : sticky(ci)
              }
              data-col={c.name}
              onMouseDown={(e) => p.onCellDown({ line: p.line, col: ci }, e)}
            >
              {ci === 0 ? (
                <button
                  type="button"
                  tabIndex={-1}
                  className="cl-grid__group"
                  // keep the focus on the grid, so the keys work after a click
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => p.onToggle(g)}
                  title={p.texts.groupLabel(g, value)}
                >
                  <span className="cl-grid__caret" aria-hidden="true">
                    {open ? '▾' : '▸'}
                  </span>
                  {p.texts.groupLabel(g, value)}
                </button>
              ) : ci >= p.pinned && m && c.render === 'quantity' ? (
                <span
                  className="cl-grid__mean"
                  title={m.mean === null ? p.texts.noMean : p.texts.mean(m.mean, m.n)}
                >
                  {m.mean === null ? p.texts.noMean : p.texts.mean(m.mean, m.n)}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  }
  const r = p.index.rows[p.item.row]!;
  const subject = p.index.subject[p.item.row];
  return (
    <div
      className="cl-grid__row"
      role="row"
      aria-rowindex={p.line + 2}
      style={style}
      data-line={p.line}
      data-row={p.item.row}
    >
      {p.columns.map((c, ci) => {
        const v = r[c.name];
        const link =
          c.render === 'subject' &&
          subject &&
          v !== null &&
          (c.layer !== 'cdash' || c.name === 'SUBJID');
        return (
          <div
            key={c.name}
            id={`${p.gridId}-r${p.line}c${ci}`}
            role="gridcell"
            aria-colindex={ci + 1}
            aria-selected={ci >= c0! && ci <= c1!}
            className={cellClass(ci)}
            style={sticky(ci)}
            onMouseDown={(e) => p.onCellDown({ line: p.line, col: ci }, e)}
            data-col={c.name}
            data-v={cellText(c, v)}
          >
            {link ? (
              <button
                type="button"
                tabIndex={-1}
                className="cl-grid__subject"
                aria-label={p.texts.openSubject(subject)}
                onClick={() => p.onSubject(subject)}
              >
                {String(v)}
              </button>
            ) : (
              <CellContent
                col={c}
                value={v}
                scale={p.scales[c.name]}
                colours={p.colours}
                t={p.texts}
              />
            )}
          </div>
        );
      })}
    </div>
  );
});
