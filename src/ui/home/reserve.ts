/** The overview's reserved heights (ViewTile `reserve`, and the key results' own block): per
 * layout width the tallest the drawn default view reaches in the three languages, the KM tile on
 * PFS and on OS, measured at the bounds of each width (375 / 599, 600 / 767 / 768 / 1023,
 * 1024 / 1279, 1280 / 1440) with the reserved heights switched off, for the default group (the rule of the
 * Analysis page). From 1280 px the side column is fluid (5/12 of the width, the rest beside a
 * main column of at least 728 px; D74), so the key results' and best overall response's `wide`
 * are the tallest drawn from 1280 to 1648 px (every 8 px, and 1920; the page stops growing at
 * 1648), with hidden and with classic (15 px) scroll bars (every 4 px to 1400), plus 16 px:
 * 785 + 16 and 725 + 16 (en at 1280, classic scroll bar). The frames before the chart code arrives and the key results before the data
 * arrives take the same heights, so for that group nothing moves when either does; a group with
 * longer sentences or tables can make a tile taller and move the ones below (src/ui/README.md).
 * The chart views measure the same as on the Analysis page (`analysis/reserve.ts`): the same
 * charts at the same widths. */
import type { Reserve } from '../views/reserve.ts';

export const HOME_RESERVE = {
  // below 600 px in steps per language and width (globals.css, "The key results' reserved
  // height"); `narrow` is the tallest of them (en at 320–324 px)
  readout: { wide: 801, mid: 694, tablet: 748, narrow: 1191 },
  km: { wide: 490, mid: 490, narrow: 534 },
  // below 370 px, English: taller steps in globals.css ("best overall response below 370 px")
  response: { wide: 741, mid: 633, tablet: 658, narrow: 771 },
  flow: { wide: 432, mid: 432, stack: 960, narrow: 960 },
  ae: { wide: 470, mid: 470, narrow: 470 },
  baseline: { wide: 357, mid: 357, tablet: 642, narrow: 1160 },
} satisfies Record<string, Reserve>;
