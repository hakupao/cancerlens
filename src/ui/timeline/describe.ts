/**
 * The words for the parts of a lane, shared by the hover text, the screen-reader label of a
 * lane and the subject panel's table of events, so all three say the same. `t` is the
 * dictionary's `timeline` namespace.
 */
import type { Bar, Lane, Mark, ResponseMark, VisitTick } from './model.ts';

export type Translate = (key: string, values?: Record<string, string | number>) => string;
/** A stored value in the reader's language (the field dictionary's `values.*`), or the value as
 * stored when the dictionary has no name for it. */
export type Named = (field: string, value: string) => string;
const asStored: Named = (_f, v) => v;
/** The fields whose values a lane's parts carry. */
const BAR_FIELD = { line2: 'ADSL.SUBL2C', line3: 'ADSL.SUBL3C', lot: 'ADLOT.REGCLASS' } as const;
/** A visit by its name in the dictionary: the scans (`values.ADRS_AVISIT`), then the other
 * visits of the schedule (`values.SV_VISIT`: screening, the cycles, end of treatment, the
 * follow-ups); a visit with neither as stored. SV.VISIT and ADRS.AVISIT hold the same values. */
export const visitName = (named: Named, v: string): string => {
  const scan = named('ADRS.AVISIT', v);
  return scan !== v ? scan : named('SV.VISIT', v);
};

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

const isBar = (x: Item): x is Bar =>
  x.kind === 'trt' || x.kind === 'line2' || x.kind === 'line3' || x.kind === 'lot';

export function itemWords(x: Item, t: Translate, named: Named = asStored): ItemWords {
  if (isBar(x)) {
    const same = x.startIso === x.endIso;
    const details = [
      ...(x.kind !== 'trt' && x.value ? [named(BAR_FIELD[x.kind], x.value)] : []),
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
        ? [t('atVisit', { visit: visitName(named, x.value) })]
        : []
      : x.kind === 'death'
        ? x.value
          ? [t('cause', { cause: named('ADSL.DTHCAUS', x.value) })]
          : []
        : x.kind === 'response'
          ? // the value itself is the item's sample (its boxed letters)
            x.visit
            ? [t('atVisit', { visit: visitName(named, x.visit) })]
            : []
          : x.kind === 'visit'
            ? // the same name as a response at that visit
              [visitName(named, x.visit)]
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

/** One line of text for an item: "Name: date (day N), details", with the language's
 * punctuation (`itemLine`, `detailSep`). */
export const itemLine = (w: ItemWords, t: Translate): string =>
  [t('itemLine', { name: w.name, date: w.date, day: w.day }), ...w.details].join(t('detailSep'));

/** The parts of a lane in the order they are listed: bars, then marks. */
export const laneItems = (l: Lane): Item[] => [...l.bars, ...l.marks];

/** The screen-reader label of a lane: its id, its arm and every part. */
export const laneLabel = (l: Lane, t: Translate, named: Named = asStored): string =>
  t('rowLabel', {
    id: l.usubjid,
    arm: l.arm === null ? '' : named('ADSL.TRT01P', l.arm),
    items: laneItems(l)
      .map((x) => itemLine(itemWords(x, t, named), t))
      .join(t('itemSep')),
  });

/** The order of the event table's rows on one day. */
const ORDER: Record<Item['kind'], number> = {
  trt: 0,
  line2: 1,
  line3: 2,
  lot: 2,
  pd: 3,
  response: 4,
  visit: 5,
  death: 6,
  alive: 6,
  last: 6,
};

/** The rows of the subject panel's event table: every item drawn, with its words, by date (and
 * on one day in ORDER). PanelTimeline draws them; estimate.ts measures them before it loads. */
export function tableRows(
  lane: Lane,
  responses: readonly ResponseMark[],
  visits: readonly VisitTick[],
  t: Translate,
  named: Named = asStored,
): { x: Item; w: ItemWords }[] {
  const items: Item[] = [...lane.bars, ...lane.marks, ...responses, ...visits];
  return items
    .map((x, i) => ({ x, i, w: itemWords(x, t, named) }))
    .sort(
      (a, b) =>
        (a.w.start < b.w.start ? -1 : a.w.start > b.w.start ? 1 : 0) ||
        ORDER[a.x.kind] - ORDER[b.x.kind] ||
        a.i - b.i,
    )
    .map(({ x, w }) => ({ x, w }));
}
