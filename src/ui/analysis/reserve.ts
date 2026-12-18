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

/** Reserved heights (measured: the tallest drawn default view in the three languages at the
 * bounds of each width, BOR and CBOR). */
export const RESPONSE_RESERVE = {
  waterfall: { wide: 649, mid: 649, tablet: 698, narrow: 736 },
  spider: { wide: 441, mid: 441, tablet: 466, narrow: 525 },
  swimmer: { wide: 602, mid: 627, tablet: 677, narrow: 776 },
} satisfies Record<string, Reserve>;

/** Reserved heights (measured: the tallest drawn default view in the three languages at the
 * bounds of each width). */
export const COMPETING_RESERVE = {
  cif: { wide: 492, mid: 492, tablet: 534, narrow: 576 },
  cutpoint: { wide: 452, mid: 452, tablet: 536, narrow: 557 },
} satisfies Record<string, Reserve>;

/** Reserved heights (measured: the tallest drawn default view in the three languages at the
 * bounds of each width). */
export const GENOMICS_RESERVE = {
  oncoprint: { wide: 300, mid: 300, tablet: 375, narrow: 421 },
  lollipop: { wide: 389, mid: 389, tablet: 413, narrow: 437 },
} satisfies Record<string, Reserve>;

/** Reserved height (measured: the tallest drawn default view in the three languages at the
 * bounds of each width, PFS and OS, every cut-off). */
export const REPLAY_RESERVE = {
  wide: 715,
  mid: 715,
  tablet: 757,
  narrow: 841,
} satisfies Reserve;
