/**
 * The closed choices of the analysis page's further analyses (competing risks, the ORV-BM1
 * cut-point): read by the page's address (`address.ts`, which re-exports them) and by the
 * dashboard's stored tiles (`builder/dashboard.ts`), which must not load the address module (the
 * Charts page reads the dashboard, `e2e/dashboard.spec.ts`).
 */
/** What the competing-risk tile shows: progression (CIF-A), or death of one cause (CIF-B). */
export type CifChoice = 'pfs' | 'pd' | 'ae' | 'other';
export const CIF_CHOICES: readonly CifChoice[] = ['pfs', 'pd', 'ae', 'other'];
/** CIF-B's causes of interest (ADSL.DTHCAUS). */
export const CIF_CAUSE = {
  pd: 'PROGRESSIVE DISEASE',
  ae: 'ADVERSE EVENT',
  other: 'OTHER',
} as const satisfies Record<Exclude<CifChoice, 'pfs'>, string>;

/** The ORV-BM1 cut-point slider: percentiles 20 to 80 in steps of 5 (D87), 50 by default. */
export const CUT_MIN = 20;
export const CUT_MAX = 80;
export const CUT_STEP = 5;
export const CUT_DEFAULT = 50;
