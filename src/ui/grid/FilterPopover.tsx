'use client';

/**
 * The column filter: the one place where a column's buckets are chosen and written into the
 * current group. It opens from the header's distribution (a click, or a drag that becomes the
 * first selection) and from the column menu (the keyboard path), below the header like the menu.
 *
 * - The buckets are the engine's (an aggregate request, ./distribution.ts); when the new
 *   condition replaces the column's own one, they are counted without that condition.
 * - category / ordinal / flag: any set of values; number / date: adjacent bins only; the missing
 *   bucket can go with either.
 * - The preview evaluates the group the condition would make (the engine's `evaluate`): current
 *   group N → M subjects. Nothing is written until "Apply"; Cancel and Escape change nothing.
 * - Outside the current group (all records, a subject) the distribution is shown read only.
 * - A field of a record-level dataset is put in one `exists`; a subject-level field (ADSL, also
 *   when it is a column joined onto a record-level table) is not. Which it is comes from the
 *   field registry, never from the table the column is shown on.
 */
import { useFormatter, useTranslations } from 'next-intl';
import { Popover } from 'radix-ui';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { run, type Key } from '../../engine/aggregate/index.ts';
import { evaluate, type Group, type Prepared } from '../../engine/query/index.ts';
import { filterBase, topConditions, withCondition } from '../group/edit';
import { brushCondition, recordDataset } from './brush';
import { valueFill } from './Cell';
import { AnchorBox, below } from './ColumnMenu';
import type { ColumnMeta } from './columns';
import { useGridNames } from './names';
import type { Colours } from './dataset';
import { columnRequest, readDist, type DistBucket } from './distribution';
import type { Extent } from './model';

/** The popover's width (CSS `.cl-filter`). */
const WIDTH = 420;

export type FilterMode = 'on' | 'all' | 'subject';

export function FilterPopover({
  col,
  rect,
  prepared,
  group,
  groupCount,
  mode,
  shown,
  ext,
  initial,
  colours,
  describe,
  onApply,
  onClose,
}: {
  col: ColumnMeta;
  rect: DOMRect;
  prepared: Prepared;
  /** The current group. */
  group: Group;
  /** Its subjects. */
  groupCount: number;
  /** on: the rows are the current group; otherwise the filter is read only. */
  mode: FilterMode;
  /** The group of the rows shown (all records, or the subject) while read only. */
  shown: Group;
  /** The whole table's extent of the column (bins and periods); for a joined column, the whole
   * of ADSL's (model.ts `binExtent`). */
  ext: Extent | null;
  /** Keys brushed on the header. */
  initial: Key[] | null;
  colours: Colours;
  describe: (condition: unknown) => string;
  /** Write the group; false when the store rejected it. */
  onApply: (next: Group, condition: unknown, from: number, to: number) => boolean;
  onClose: () => void;
}) {
  const t = useTranslations('grid.filter');
  const format = useFormatter();
  // the column and its values as the table shows them (./names.ts)
  const names = useGridNames();
  const field = col.registered!;
  // the record-level dataset of the field (null: subject-level), from the registry
  const dataset = useMemo(() => recordDataset(field), [field]);
  const readOnly = mode !== 'on';
  const range = col.kind === 'number' || col.kind === 'date';
  const { base, at } = useMemo(() => filterBase(group, field), [group, field]);
  const request = useMemo(
    () => columnRequest(col, readOnly ? shown : base, ext),
    [col, readOnly, shown, base, ext],
  );
  const dist = useMemo(
    () => (request ? readDist(col, run(prepared, request)) : null),
    [col, prepared, request],
  );
  const buckets = useMemo(() => dist?.buckets ?? [], [dist]);
  const missingAt = buckets.findIndex((b) => b.key === null);

  // the selection is kept as bucket keys, never as positions: positions change with the buckets
  const keyAt = (i: number) => JSON.stringify(buckets[i]!.key);
  const indexOf = (k: string) => buckets.findIndex((b) => JSON.stringify(b.key) === k);
  const [selKeys, setSelKeys] = useState<string[]>(() =>
    readOnly || !initial
      ? []
      : initial.map((k) => JSON.stringify(k)).filter((k) => indexOf(k) >= 0),
  );
  const sel = new Set(selKeys.map(indexOf).filter((i) => i >= 0));
  const setSel = (f: (cur: Set<number>) => Set<number>) =>
    setSelKeys((prev) =>
      [...f(new Set(prev.map(indexOf).filter((i) => i >= 0)))]
        .filter((i) => i >= 0 && i < buckets.length)
        .map(keyAt),
    );
  const [activeAt, setActive] = useState(() => (sel.size ? Math.min(...sel) : 0));
  const active = Math.max(0, Math.min(activeAt, buckets.length - 1));
  const anchor = useRef(active);
  const [failed, setFailed] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  /** The value buckets from a to b (the missing bucket kept as it is, and never an end of the
   * range: from the missing bucket, only b). */
  const spanTo = (cur: Set<number>, from: number, b: number) => {
    const a = from === missingAt ? b : from;
    const next = new Set([...cur].filter((i) => i === missingAt));
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    for (let i = lo; i <= hi; i++) if (i !== missingAt) next.add(i);
    return next;
  };
  const toggle = (cur: Set<number>, i: number) => {
    const next = new Set(cur);
    if (!range || i === missingAt) {
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    }
    // adjacent bins only: extend or shrink at an end, otherwise start again from this one
    const vals = [...cur].filter((x) => x !== missingAt).sort((x, y) => x - y);
    const lo = vals[0] ?? -2;
    const hi = vals[vals.length - 1] ?? -2;
    if (cur.has(i)) {
      if (i === lo || i === hi) next.delete(i);
      else return spanTo(cur, i, i);
    } else if (vals.length && (i === lo - 1 || i === hi + 1)) next.add(i);
    else return spanTo(cur, i, i);
    return next;
  };

  const preview = useMemo(() => {
    if (readOnly || !dist) return null;
    const keys = selKeys.map((k) => JSON.parse(k) as Key);
    const brush = brushCondition({ id: field, kind: col.kind!, dataset }, buckets, keys);
    if (!brush.ok) return { brush, next: null, error: null, to: 0, records: 0 };
    const next = withCondition(group, brush.condition, at);
    const ev = evaluate(prepared, next);
    const records = keys.reduce<number>(
      (s, k) => s + (buckets.find((b) => b.key === k)?.count ?? 0),
      0,
    );
    if (!ev.ok) {
      const code = ev.errors[0]?.code ?? 'UNREADABLE';
      return {
        brush,
        next: null,
        error: code === 'TOO_DEEP' ? t('tooDeep') : t('rejected'),
        to: 0,
        records,
      };
    }
    return { brush, next, error: null, to: ev.count, records };
  }, [readOnly, dist, selKeys, buckets, field, dataset, col, group, at, prepared, t]);
  // a selection that keeps every subject of the group changes nothing: it cannot be applied
  const canApply = !!preview?.next && preview.to > 0 && preview.to !== groupCount;

  const apply = () => {
    if (!canApply || !preview?.next || !preview.brush.ok) return;
    if (!onApply(preview.next, preview.brush.condition, groupCount, preview.to)) setFailed(true);
  };

  useEffect(() => {
    document.getElementById(`cl-filter-opt-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = buckets.length;
    if (!n) return;
    const step =
      e.key === 'ArrowDown' || e.key === 'ArrowRight'
        ? 1
        : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
          ? -1
          : 0;
    if (step || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const to =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? n - 1
            : Math.max(0, Math.min(n - 1, active + step));
      setActive(to);
      if (e.shiftKey && !readOnly) {
        if (range && to !== missingAt && anchor.current !== missingAt)
          setSel((cur) => spanTo(cur, anchor.current, to));
        else if (!range) setSel((cur) => new Set(cur).add(to));
      } else anchor.current = to;
      return;
    }
    if (e.key === ' ' && !readOnly) {
      e.preventDefault();
      anchor.current = active;
      setSel((cur) => toggle(cur, active));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      apply();
    }
  };

  // a press on a value selects it; a drag over the values (numbers, dates: adjacent bins) or a
  // Shift+click extends the selection from the last one pressed
  const drag = useRef(false);
  const down = (i: number, shift: boolean) => {
    setActive(i);
    if (readOnly) return;
    if (shift && i !== missingAt) {
      setSel((cur) =>
        range
          ? spanTo(cur, anchor.current, i)
          : new Set([
              ...cur,
              ...Array.from(
                { length: Math.abs(i - anchor.current) + 1 },
                (_, k) => Math.min(i, anchor.current) + k,
              ).filter((x) => x !== missingAt),
            ]),
      );
      return;
    }
    anchor.current = i;
    setSel((cur) => toggle(cur, i));
    drag.current = i !== missingAt;
    const up = () => {
      drag.current = false;
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mouseup', up);
  };
  const enter = (i: number) => {
    if (!drag.current || readOnly || i === missingAt) return;
    setActive(i);
    setSel((cur) => (range ? spanTo(cur, anchor.current, i) : new Set(cur).add(i)));
  };

  const unit = col.table === 'ADSL' ? 'subjects' : 'records';
  const top = Math.max(1, ...buckets.map((b) => b.count));
  const interval = request?.by[0]?.interval;
  const labelOf = (b: DistBucket) => {
    if (b.key === null) return t('missing');
    if (col.kind === 'number') return `[${b.min}, ${b.max})`;
    if (col.kind === 'date' && b.from && b.to)
      return interval === 'month'
        ? b.from.slice(0, 7)
        : interval === 'year'
          ? b.from.slice(0, 4)
          : `${b.from.slice(0, 7)} – ${b.to.slice(0, 7)}`;
    return names.value(col, b.key);
  };
  const own = at.mode === 'replace' ? topConditions(group)![at.index] : null;
  // one line per sentence: the condition's text ends without a full stop
  const note: string[] | null = readOnly
    ? [t(`readOnly_${mode}`)]
    : own !== null
      ? [t('replace', { condition: describe(own) }), t('replaceBase')]
      : at.mode === 'append' && at.constrained
        ? [t('constrained')]
        : null;
  const status = (() => {
    if (!preview) return null;
    if (preview.error) return t('error', { reason: preview.error });
    if (failed) return t('error', { reason: t('rejected') });
    if (!preview.brush.ok)
      return preview.brush.reason === 'all'
        ? t('all')
        : preview.brush.reason === 'gap'
          ? t('gap')
          : t('none');
    if (preview.to === 0) return t('zero');
    if (preview.to === groupCount) return t('same');
    return null;
  })();
  const listId = `cl-filter-list-${col.name}`;

  return (
    <Popover.Root open onOpenChange={(o) => !o && onClose()}>
      <Popover.Anchor asChild>
        <AnchorBox rect={rect} />
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          className="cl-filter"
          {...below(rect, WIDTH, 0.8)}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            list.current?.focus();
          }}
          onCloseAutoFocus={(e) => e.preventDefault()}
          aria-label={t('title', { name: col.name })}
          data-testid="filter-popover"
          data-mode={mode}
        >
          <h3 className="cl-filter__title">
            {t('title', { name: col.name })} <span>{names.column(col)}</span>
          </h3>
          {note ? (
            <div className="cl-filter__note" data-testid="filter-note">
              {note.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          ) : null}
          <div
            ref={list}
            id={listId}
            className="cl-filter__list"
            role="listbox"
            tabIndex={0}
            aria-label={t('list', { name: col.name })}
            aria-multiselectable="true"
            aria-disabled={readOnly || undefined}
            aria-activedescendant={buckets.length ? `cl-filter-opt-${active}` : undefined}
            aria-describedby={`${listId}-keys`}
            onKeyDown={onKey}
            data-testid="filter-list"
          >
            <span id={`${listId}-keys`} className="cl-sr-only">
              {t('keys')}
            </span>
            {buckets.map((b, i) => {
              const on = sel.has(i);
              const label = labelOf(b);
              return (
                <div
                  key={String(b.key)}
                  id={`cl-filter-opt-${i}`}
                  role="option"
                  aria-selected={on}
                  aria-disabled={readOnly || undefined}
                  aria-label={t('option', { value: label, count: b.count })}
                  className={`cl-filter__opt${on ? ' is-on' : ''}${i === active ? ' is-active' : ''}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    list.current?.focus();
                    down(i, e.shiftKey);
                  }}
                  onMouseEnter={() => enter(i)}
                  data-key={JSON.stringify(b.key)}
                  data-count={b.count}
                >
                  <span className="cl-filter__check" aria-hidden="true">
                    {on ? (
                      <svg viewBox="0 0 12 12">
                        <path d="M2.5 6.2 5 8.6l4.5-5.2" />
                      </svg>
                    ) : null}
                  </span>
                  <span className="cl-filter__label">{label}</span>
                  <span className="cl-filter__bar" aria-hidden="true">
                    <span
                      style={{
                        width: `${(100 * b.count) / top}%`,
                        background:
                          b.key === null ? 'var(--cl-data-na)' : valueFill(col, b.key, colours),
                      }}
                    />
                  </span>
                  <span className="cl-filter__count">{format.number(b.count)}</span>
                </div>
              );
            })}
          </div>
          <p className="cl-filter__unit">{t(`units_${unit}`)}</p>
          {preview ? (
            <div className="cl-filter__preview" aria-live="polite" data-testid="filter-preview">
              {preview.next ? (
                <p data-from={groupCount} data-to={preview.to} data-testid="filter-count">
                  {t('preview', { from: groupCount, to: preview.to })}
                </p>
              ) : null}
              {preview.next && col.table !== 'ADSL' ? (
                <p data-records={preview.records} data-testid="filter-records">
                  {col.joined
                    ? t('recordsJoined', { records: preview.records, table: col.table })
                    : t('records', { records: preview.records, subjects: preview.to })}
                </p>
              ) : null}
              {status ? (
                <p
                  className="cl-filter__status"
                  role={preview.error || failed ? 'alert' : undefined}
                  data-testid="filter-status"
                >
                  {preview.error || failed ? '⚠ ' : null}
                  {status}
                </p>
              ) : null}
            </div>
          ) : null}
          <div className="cl-filter__actions">
            {readOnly ? null : (
              <button
                type="button"
                className="cl-button"
                disabled={!canApply}
                onClick={apply}
                data-testid="filter-apply"
              >
                {t('apply')}
              </button>
            )}
            <button type="button" className="cl-tbtn" onClick={onClose} data-testid="filter-cancel">
              {t('cancel')}
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
