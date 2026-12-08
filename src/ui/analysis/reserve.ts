/** The analysis page's reserved tile heights, shared with the dashboard's fixed views. */
import type { Reserve } from '../views/ViewTile';

/** Reserved heights (ViewTile `reserve`): per layout width, the tallest drawn default view in
 * the three languages, measured at the bounds of each width (375 / 599, 600 / 767 / 768 / 1023,
 * 1024 / 1279, 1280 / 1440) with Table 1's tests off and on, the response section unconfirmed
 * and confirmed, and the safety section with every event, grade ≥ 3 and treatment-related only
 * (the AE table with its groups closed). The placeholder before the address
 * is read uses the same heights. */
export const RESERVE = {
  consort: { wide: 1120, mid: 1120, tablet: 1392, narrow: 2579 },
  table1: { wide: 2735, mid: 2735, tablet: 2735, narrow: 2757 },
  km: { wide: 490, mid: 490, narrow: 560 },
  tte: { wide: 407, mid: 364, narrow: 476 },
  forest: { wide: 1140, mid: 1119, narrow: 1119 },
  response: { wide: 746, mid: 633, tablet: 658, narrow: 771 },
  orr: { wide: 328, mid: 328, tablet: 350, narrow: 520 },
  borbar: { wide: 295, mid: 245, tablet: 270, narrow: 320 },
  flow: { wide: 432, mid: 432, stack: 960, narrow: 960 },
  aetable: { wide: 552, mid: 552, tablet: 678, narrow: 867 },
  aebutterfly: { wide: 638, mid: 638, tablet: 1059, narrow: 1080 },
} satisfies Record<string, Reserve>;
