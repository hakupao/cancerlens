/**
 * The height of the subject panel's timeline section before its code has arrived, from the rows
 * the page already has (ADSL, ADRS, SV): the axis and three lanes, then the event table's first
 * rows (at most 12) by date, then the "Show all" button. Row heights were measured on the built
 * page (`private/evidence/step_14c_rows_probe.mjs`): a visit 48 px; a response 90 px (111 below
 * 340 px of width); a bar of several days 69 px (111), of one day 27 px (48); a progression or a
 * death 48 px (69); last known alive 27 px. It only keeps the visits below from jumping when the
 * timeline appears; it need not be exact.
 */
import { daysToIso } from '../../pipeline/sdtm/dates.ts';

type Row = Readonly<Record<string, unknown>>;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The table rows shown before "Show all" (as PanelTimeline's EVENTS_SHOWN). */
const SHOWN = 12;
const ORDER: Record<string, number> = {
  trt: 0,
  line2: 1,
  line3: 2,
  pd: 3,
  response: 4,
  visit: 5,
  death: 6,
  alive: 6,
};

export function panelHeight(
  adsl: Row,
  ovr: readonly Row[],
  sv: readonly Row[],
  width: number,
): number {
  const narrow = width < 340;
  const items: { iso: string; kind: string; h: number }[] = [];
  const bar = (kind: string, s: number | null, e: number | null, open: boolean) => {
    if (s === null) return;
    const oneDay = e === s && !open;
    items.push({ iso: daysToIso(s), kind, h: oneDay ? (narrow ? 48 : 27) : narrow ? 111 : 69 });
  };
  bar('trt', num(adsl['TRTSDT']), num(adsl['TRTEDT']), adsl['EOTSTT'] === 'ONGOING');
  bar('line2', num(adsl['SUBL2SDT']), num(adsl['SUBL2EDT']), num(adsl['SUBL2EDT']) === null);
  bar('line3', num(adsl['SUBL3SDT']), num(adsl['SUBL3EDT']), num(adsl['SUBL3EDT']) === null);
  const responses = ovr.filter((r) => r['PARAMCD'] === 'OVR' && num(r['ADT']) !== null);
  const pd = responses
    .filter((r) => r['AVALC'] === 'PD')
    .map((r) => num(r['ADT'])!)
    .sort((a, b) => a - b)[0];
  if (pd !== undefined) items.push({ iso: daysToIso(pd), kind: 'pd', h: narrow ? 69 : 48 });
  const dth = num(adsl['DTHDT']);
  const end = dth ?? num(adsl['LSTALVDT']);
  if (end !== null)
    items.push(
      dth !== null
        ? { iso: daysToIso(end), kind: 'death', h: narrow ? 69 : 48 }
        : { iso: daysToIso(end), kind: 'alive', h: 27 },
    );
  for (const r of responses)
    items.push({ iso: daysToIso(num(r['ADT'])!), kind: 'response', h: narrow ? 111 : 90 });
  for (const v of sv)
    if (v['SVOCCUR'] === 'Y' && typeof v['SVSTDTC'] === 'string')
      items.push({ iso: v['SVSTDTC'], kind: 'visit', h: 48 });
  items.sort(
    (a, b) => (a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : 0) || ORDER[a.kind]! - ORDER[b.kind]!,
  );
  // the axis, the three lanes and their captions, the table's head; the response lane is one
  // sentence when there is none, one or two rows of labels otherwise
  const top = responses.length === 0 ? 224 : responses.length > 6 ? 247 : 225;
  const rows = items.slice(0, SHOWN).reduce((s, x) => s + x.h, 0);
  return top + 48 + rows + (items.length > SHOWN ? 37 : 0);
}
