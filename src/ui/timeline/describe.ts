/**
 * The words for the parts of a lane, shared by the hover text, the screen-reader label of a
 * lane and the subject panel's table of events, so all three say the same. `t` is the
 * dictionary's `timeline` namespace.
 */
import type { Bar, Lane, Mark, ResponseMark, VisitTick } from './model.ts';

export type Translate = (key: string, values?: Record<string, string | number>) => string;

export type Item = Bar | Mark | ResponseMark | VisitTick;

export interface ItemWords {
  kind: Item['kind'];
  name: string;
  /** ISO date, or "start to end". */
  date: string;
  /** "day N", or "days a to b". */
  day: string;
  /** Plain day number(s) for the table: "N" or "a–b". */
  dayNumber: string;
  details: string[];
  /** For the DOM: ISO start and end, open, value. */
  start: string;
  end: string;
  open: boolean;
  value: string;
}

const isBar = (x: Item): x is Bar => x.kind === 'trt' || x.kind === 'line2' || x.kind === 'line3';

export function itemWords(x: Item, t: Translate): ItemWords {
  if (isBar(x)) {
    const same = x.startIso === x.endIso;
    const details = [
      ...(x.kind !== 'trt' && x.value ? [x.value] : []),
      ...(x.open ? [t(x.kind === 'trt' ? 'ongoingTrt' : 'ongoingLine')] : []),
    ];
    return {
      kind: x.kind,
      name: t(`item.${x.kind}`),
      date: same ? x.startIso : t('dateSpan', { start: x.startIso, end: x.endIso }),
      day: same
        ? t('day', { day: x.startDay })
        : t('daySpan', { start: x.startDay, end: x.endDay }),
      dayNumber: same ? String(x.startDay) : `${x.startDay}–${x.endDay}`,
      details,
      start: x.startIso,
      end: x.endIso,
      open: x.open,
      value: x.value ?? '',
    };
  }
  const value = x.kind === 'visit' ? String(x.visitnum) : (x.value ?? '');
  const details =
    x.kind === 'pd'
      ? x.value
        ? [t('atVisit', { visit: x.value })]
        : []
      : x.kind === 'death'
        ? x.value
          ? [t('cause', { cause: x.value })]
          : []
        : x.kind === 'response'
          ? // the value itself is the item's sample (its boxed letters)
            x.visit
            ? [t('atVisit', { visit: x.visit })]
            : []
          : x.kind === 'visit'
            ? [x.visit]
            : [];
  return {
    kind: x.kind,
    name: t(`item.${x.kind}`),
    date: x.iso,
    day: t('day', { day: x.day }),
    dayNumber: String(x.day),
    details,
    start: x.iso,
    end: x.iso,
    open: false,
    value,
  };
}

/** One line of text for an item: "Name: date (day N), details". */
export const itemLine = (w: ItemWords): string =>
  `${w.name}: ${w.date} (${w.day})${w.details.length ? `, ${w.details.join(', ')}` : ''}`;

/** The parts of a lane in the order they are listed: bars, then marks. */
export const laneItems = (l: Lane): Item[] => [...l.bars, ...l.marks];

/** The screen-reader label of a lane: its id, its arm and every part. */
export const laneLabel = (l: Lane, t: Translate): string =>
  t('rowLabel', {
    id: l.usubjid,
    arm: l.arm ?? '',
    items: laneItems(l)
      .map((x) => itemLine(itemWords(x, t)))
      .join('; '),
  });
