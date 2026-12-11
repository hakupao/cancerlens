/**
 * The cohort's chart heights and the reserved heights of its tiles' main parts (loading and drawn;
 * measured on the drawn views in the three languages at the bounds of each width, Steps 44a,
 * 44c, 44d), with no other code: the Dashboard page reads them to keep a cohort tile's room while
 * the cohort's code is still on its way (Step 44b), without carrying the cohort's builders.
 */
import type { Reserve } from '../views/reserve.ts';
import type { CohortView } from '../builder/dashboard.ts';

export const COMPOSITION_HEIGHT = 240;
export const ENROLMENT_HEIGHT = 320;
export const AGE_HEIGHT = 300;
export const STACK_HEIGHT = 230;
export const MARKER_HEIGHT = 360;
export const RATE_HEIGHT = 300;
export const FLOW_HEIGHT = 560;
export const CIF_HEIGHT = 360;

export const RWD_RESERVE = {
  km: { wide: 588, mid: 588, tablet: 588, narrow: 743 },
  composition: {
    wide: COMPOSITION_HEIGHT + 12,
    mid: COMPOSITION_HEIGHT + 12,
    narrow: COMPOSITION_HEIGHT + 12,
  },
  enrolment: {
    wide: ENROLMENT_HEIGHT + 12,
    mid: ENROLMENT_HEIGHT + 12,
    narrow: ENROLMENT_HEIGHT + 12,
  },
  completeness: { wide: 438, mid: 438, tablet: 438, stack: 485, narrow: 511 },
} satisfies Record<string, Reserve>;

/** The search page's views but the patient time line (`exploreTiles.tsx` adds it). */
export const EXPLORE_VIEWS_RESERVE = {
  age: { wide: AGE_HEIGHT + 40, mid: AGE_HEIGHT + 40, narrow: AGE_HEIGHT + 64 },
  stack: { wide: STACK_HEIGHT + 40, mid: STACK_HEIGHT + 40, narrow: STACK_HEIGHT + 88 },
  markers: { wide: MARKER_HEIGHT + 72, mid: MARKER_HEIGHT + 72, narrow: MARKER_HEIGHT + 96 },
  rate: { wide: RATE_HEIGHT + 40, mid: RATE_HEIGHT + 40, narrow: RATE_HEIGHT + 88 },
  flow: { wide: FLOW_HEIGHT + 80, mid: FLOW_HEIGHT + 120, narrow: FLOW_HEIGHT + 230 },
} satisfies Record<string, Reserve>;

/** In the default state (not split). */
export const ENDPOINTS_RESERVE = {
  km: { wide: 490, mid: 470, tablet: 470, stack: 490, narrow: 534 },
  cif: {
    wide: CIF_HEIGHT + 122,
    mid: CIF_HEIGHT + 122,
    tablet: CIF_HEIGHT + 142,
    stack: CIF_HEIGHT + 142,
    narrow: CIF_HEIGHT + 226,
  },
} satisfies Record<string, Reserve>;

/** Each cohort view's reserved height, as on its page (the one column of a narrow page). */
export const COHORT_RESERVE: Record<CohortView, Reserve> = {
  rwSurvival: RWD_RESERVE.km,
  rwCancers: RWD_RESERVE.composition,
  rwYears: RWD_RESERVE.enrolment,
  rwCompleteness: RWD_RESERVE.completeness,
  rwAge: EXPLORE_VIEWS_RESERVE.age,
  rwStage: EXPLORE_VIEWS_RESERVE.stack,
  rwEcog: EXPLORE_VIEWS_RESERVE.stack,
  rwMarkers: EXPLORE_VIEWS_RESERVE.markers,
  rwTesting: EXPLORE_VIEWS_RESERVE.rate,
  rwFlow: EXPLORE_VIEWS_RESERVE.flow,
  rwKm: ENDPOINTS_RESERVE.km,
  rwCif: ENDPOINTS_RESERVE.cif,
};
