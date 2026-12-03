/** The overview's reserved heights (ViewTile `reserve`, and the key results' own block): per
 * layout width the tallest the drawn default view reaches in the three languages, the KM tile on
 * PFS and on OS, measured at the bounds of each width (375 / 599, 600 / 768 / 1023, 1024 / 1279,
 * 1280 / 1440) with the reserved heights switched off, for the default group (the rule of the
 * Analysis page). The frames before the chart code arrives and the key results before the data
 * arrives take the same heights, so for that group nothing moves when either does; a group with
 * longer sentences or tables can make a tile taller and move the ones below (src/ui/README.md).
 * The chart views measure the same as on the Analysis page (`analysis/reserve.ts`): the same
 * charts at the same widths. */
import type { Reserve } from '../views/reserve.ts';

export const HOME_RESERVE = {
  readout: { wide: 868, mid: 694, tablet: 748, narrow: 1035 },
  km: { wide: 490, mid: 490, narrow: 490 },
  response: { wide: 746, mid: 633, tablet: 658, narrow: 771 },
  flow: { wide: 432, mid: 432, narrow: 960 },
  ae: { wide: 282, mid: 450, narrow: 450 },
  baseline: { wide: 357, mid: 357, tablet: 642, narrow: 1160 },
} satisfies Record<string, Reserve>;
