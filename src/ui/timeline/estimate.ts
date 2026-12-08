/**
 * The height of the subject panel's timeline section before its code has arrived, from the rows
 * the page already has (ADSL, ADRS, SV): the axis and three lanes (the response lane as many
 * rows of labels as the panel will stagger them into), then the event table's first rows (at
 * most 12), then the "Show all" button. It only keeps the visits below from jumping when the
 * timeline appears; it need not be exact.
 *
 * The event table's rows are the panel's own (describe.ts `tableRows`, the same words), each
 * laid out here the way the table lays it out (`tableLayout`): a row is 6 px plus 21 px per line
 * of its tallest cell. The item cell is the sample and the name, then each detail, wrapped in the
 * width left by the date and the day (text measured with the page's fonts, `measure`); the date
 * cell is one line for a day and one, two or three for a range; the day cell one or two.
 * Measured on the built page in zh / ja / en at 320, 375, 1024 and 1440 px of window (panel 248,
 * 303, 320, 400 px; Step 22 fix rounds 2 and 3): within one row of 21 px.
 */
import { LABEL_GAP, LABEL_ROW, LABEL_W, PAD_RIGHT, PANEL_PAD_LEFT } from './geometry.ts';
import { tableRows, type ItemWords, type Named, type Translate } from './describe.ts';
import { panelDomain, responseMarks, staggerRows, swimLane, visitTicks } from './model.ts';
import { timeScale } from './scale.ts';

type Row = Readonly<Record<string, unknown>>;

/** Below this width (px) the panel cannot hold the longest visit name (about 134 px, ja) on one
 * line beside the date and the day: the names break between their words, the cells' padding is
 * halved. */
export const TIGHT_BELOW = 300;
/** From this width a range of days stays on one line ("3–281"). */
export const DAY_LINE_FROM = 310;
/** From this width a range of dates takes two lines (the first date with the word between, then
 * the last); from DATE_LINE_FROM one. Below, three (date, word, date). */
export const DATE_TWO_LINES_FROM = 330;
export const DATE_LINE_FROM = 440;

/** How the event table is laid out at a panel width (PanelTimeline and the estimate). */
export function tableLayout(width: number) {
  return {
    tight: width < TIGHT_BELOW,
    dayLine: width >= DAY_LINE_FROM,
    dateLines: width >= DATE_LINE_FROM ? 1 : width >= DATE_TWO_LINES_FROM ? 2 : 3,
  };
}

/** The table rows shown before "Show all" (as PanelTimeline's EVENTS_SHOWN). */
const SHOWN = 12;
/** A row: 3 px of padding above and below, 21 px a line (14 px text). */
const rowH = (lines: number) => 6 + 21 * lines;
/** The item cell's sample and the gap before the name (Lane.tsx `Sample`). */
const SAMPLE = { response: 30 + 4, other: 28 + 4 } as const;

export interface PanelWords {
  /** The `timeline` namespace. */
  t: Translate;
  named: Named;
  /** A text's width in px in the table's font (`mono`: the dates'); 0 when it cannot be measured. */
  measure: (text: string, mono?: boolean) => number;
}

/** The pieces a line may break after: a Chinese or Japanese character on its own (`keepAll`:
 * with its neighbours, as `word-break: keep-all`), a word with the spaces after it. */
const pieces = (text: string, keepAll: boolean): string[] =>
  keepAll
    ? (text.match(/[^ ]+ *| +/g) ?? [])
    : (text.match(/[\u3000-\u9fff\uff00-\uffef] *|[^ \u3000-\u9fff\uff00-\uffef]+ *| +/g) ?? []);

/** The lines a text takes in `width` px, breaking greedily between pieces; `whole` pieces of it
 * never break (a visit name kept on one line). */
function lines(
  parts: readonly { text: string; whole?: boolean; keepAll?: boolean }[],
  width: number,
  measure: PanelWords['measure'],
  first = 0,
): number {
  let n = 1;
  let x = first;
  for (const p of parts)
    for (const piece of p.whole ? [p.text] : pieces(p.text, !!p.keepAll)) {
      const w = measure(piece.trimEnd());
      if (x > 0 && x + w > width) {
        n++;
        x = 0;
      }
      x += measure(piece);
    }
  return n;
}

export function panelHeight(
  adsl: Row,
  ovr: readonly Row[],
  sv: readonly Row[],
  width: number,
  words: PanelWords,
): number {
  const lane = swimLane(adsl, ovr);
  if (!lane) return 224 + 48;
  const { t, named, measure } = words;
  const layout = tableLayout(width);
  const responses = responseMarks(ovr, lane.randdt);
  const visits = visitTicks(sv, lane.randdt);
  const all = tableRows(lane, responses, visits, t, named);
  const shown = all.slice(0, SHOWN);

  // the response lane: one sentence when there is none, else its rows of labels
  const [d0, d1] = panelDomain(lane, visits, responses);
  const scale = timeScale(d0, d1, Math.max(0, width - PANEL_PAD_LEFT - PAD_RIGHT), PANEL_PAD_LEFT);
  const labelRows = Math.max(
    1,
    ...staggerRows(
      responses.map((r) => ({ x: scale.x(r.day), width: LABEL_W })),
      LABEL_GAP,
    ).map((r) => r + 1),
  );
  const top = responses.length === 0 ? 224 : 203 + LABEL_ROW * labelRows;

  // the columns: the date and the day as wide as their widest line, the item the rest
  const pad = layout.tight ? 8 : 16;
  const [before, between] = t('dateSpan', { start: '\u0001', end: '\u0002' })
    .split(/\u0001|\u0002/)
    .slice(0, 2);
  const sep = (between ?? '').trim();
  const dateLines = (w: ItemWords) =>
    w.start === w.end
      ? [w.date]
      : layout.dateLines === 1
        ? [w.date]
        : layout.dateLines === 2
          ? [`${before ?? ''}${w.start}${between ?? ''}`.trimEnd(), w.end]
          : [w.start, sep, w.end];
  const dayLines = (w: ItemWords) =>
    w.start !== w.end && !layout.dayLine ? w.dayNumber.split(/(?<=\u2013)/) : [w.dayNumber];
  const widest = (texts: string[], mono: boolean) =>
    Math.max(0, ...texts.map((s) => measure(s, mono)));
  const dateW = widest([t('panel.table.date'), ...shown.flatMap(({ w }) => dateLines(w))], true);
  const dayW = widest([t('panel.table.day'), ...shown.flatMap(({ w }) => dayLines(w))], false);
  const itemW = width - 3 * pad - dateW - dayW;

  const at = t('atVisit', { visit: '\u0001' }).split('\u0001');
  const rows = shown.reduce((sum, { x, w }) => {
    const sample = x.kind === 'response' ? SAMPLE.response : SAMPLE.other;
    let item = lines([{ text: w.name }], itemW, measure, sample);
    if (x.kind === 'visit')
      item += lines(
        [{ text: w.details[0] ?? '', whole: !layout.tight, keepAll: true }],
        itemW,
        measure,
      );
    else if ((x.kind === 'response' || x.kind === 'pd') && w.details.length) {
      const name = w.details[0]!.slice(
        (at[0] ?? '').length,
        w.details[0]!.length - (at[1] ?? '').length,
      );
      item += lines(
        [
          { text: at[0] ?? '' },
          { text: name, whole: !layout.tight, keepAll: true },
          { text: at[1] ?? '' },
        ],
        itemW,
        measure,
      );
    } else if (w.details.length) item += lines([{ text: w.details.join(' · ') }], itemW, measure);
    return sum + rowH(Math.max(item, dateLines(w).length, dayLines(w).length));
  }, 0);
  return top + 48 + rows + (all.length > SHOWN ? 37 : 0);
}
