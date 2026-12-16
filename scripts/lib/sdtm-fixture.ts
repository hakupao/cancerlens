import type { CdashInput, Row } from '../../src/pipeline/sdtm/types.ts';

/**
 * A small hand-written CDASH input for the SDTM rule tests (scripts/tests/sdtm-rules.test.ts).
 * Independent of the generator: every value is typed here, and the expected SDTM values in the
 * tests are worked out by hand from data-spec §5.1.
 *
 * - 101-0001 (A): randomized to KVR and treated (2 cycles, 12-MAR and 26-MAR-2023), alive at the
 *   cut-off, one failed survival contact as the latest date.
 * - 102-0001 (B): randomized to SOC, never dosed, died on 20-APR-2023.
 * - 103-0001 (C): screen failure (exclusion EX01, MSI-High).
 */
const A = { SITEID: '101', SUBJID: '0001' };
const B = { SITEID: '102', SUBJID: '0001' };
const C = { SITEID: '103', SUBJID: '0001' };
const scr = (id: Row, date: string): Row => ({ ...id, VISIT: 'SCREENING', VISDAT: date });

const ECOG0 = 'Fully active, able to carry on all pre-disease performance without restriction';
const ECOG1 =
  'Restricted in physically strenuous activity but ambulatory and able to carry out work of a light or sedentary nature, e.g., light house work, office work';
const SNV = 'Single Nucleotide Variation';
const MSI = 'Microsatellite Instability';

const gf = (id: Row, date: string, msi: string): Row[] =>
  [
    ['KRAS', SNV, 'NOT DETECTED'],
    ['NRAS', SNV, 'NOT DETECTED'],
    ['BRAF', SNV, 'NOT DETECTED'],
    [null, MSI, msi],
  ].map(([GFSYM, GFTEST, GFORRES]) => ({
    ...scr(id, date),
    GFSYM: GFSYM ?? null,
    GFTEST: GFTEST as string,
    GFORRES: GFORRES as string,
    GFDAT: date,
  }));

const ex = (date: string, cycle: number, trt: string, text: string, unit: string | null): Row => ({
  ...A,
  VISIT: `CYCLE ${cycle} DAY 1`,
  VISDAT: date,
  EXTRT: trt,
  EXSTDAT: date,
  EXENDAT: date,
  EXDSTXT: text,
  EXDOSU: unit,
  EXDOSFRM: 'INJECTION, SOLUTION',
  EXROUTE: 'INTRAVENOUS',
  EXDOSADJ: 'N',
  EXADJ: null,
});

const tu = (id: Row, visit: string, date: string, lnk: string, res: string, loc: string): Row => ({
  ...id,
  VISIT: visit,
  VISDAT: date,
  TULNKID: lnk,
  TUTEST: 'Tumor Identification',
  TUORRES: res,
  TULOC: loc,
  TUMETHOD: 'CT SCAN',
  TUEVAL: 'INVESTIGATOR',
  TUDAT: date,
});

const tr = (
  id: Row,
  visit: string,
  date: string,
  lnk: string,
  test: string,
  res: string | null,
  unit: string | null,
): Row => ({
  ...id,
  VISIT: visit,
  VISDAT: date,
  TRLNKID: lnk,
  TRTEST: test,
  TRORRES: res,
  TRORRESU: unit,
  TRSTAT: res === null ? 'NOT DONE' : null,
  TRDAT: date,
});

const rs = (visit: string, date: string, test: string, res: string): Row => ({
  ...A,
  VISIT: visit,
  VISDAT: date,
  RSCAT: 'RECIST 1.1',
  RSTEST: test,
  RSORRES: res,
  RSEVAL: 'INVESTIGATOR',
});

const W8 = 'WEEK 8 TUMOR ASSESSMENT';
const W16 = 'WEEK 16 TUMOR ASSESSMENT';

/** Mutable, so a test can change one value and map again. Assignable to CdashInput. */
export interface MiniCdash extends CdashInput {
  meta: CdashInput['meta'] & { sites: { SITEID: string; COUNTRY: string }[] };
  forms: Record<string, Row[]>;
}

export function miniCdash(): MiniCdash {
  return {
    meta: {
      STUDYID: 'ORVANTA-301',
      DCUTDT: '2023-12-01',
      seed: 0,
      generatorVersion: 0,
      sites: [
        { SITEID: '101', COUNTRY: 'USA' },
        { SITEID: '102', COUNTRY: 'JPN' },
        { SITEID: '103', COUNTRY: 'DEU' },
      ],
    },
    forms: {
      F01: [
        {
          ...scr(A, '02-MAR-2023'),
          BRTHYY: 1960,
          BRTHMO: 7,
          BRTHDD: 15,
          SEX: 'F',
          RACE: 'WHITE',
          ETHNIC: 'NOT HISPANIC OR LATINO',
          DMDAT: '02-MAR-2023',
        },
        {
          ...scr(B, '06-APR-2023'),
          BRTHYY: 1950,
          BRTHMO: 4,
          BRTHDD: 5,
          SEX: 'M',
          RACE: 'ASIAN',
          ETHNIC: 'NOT REPORTED',
          DMDAT: '06-APR-2023',
        },
        {
          ...scr(C, '02-MAY-2023'),
          BRTHYY: 1971,
          BRTHMO: 5,
          BRTHDD: 1,
          SEX: 'M',
          RACE: 'OTHER',
          ETHNIC: 'HISPANIC OR LATINO',
          DMDAT: '02-MAY-2023',
        },
      ],
      F02: [
        {
          ...scr(A, '02-MAR-2023'),
          DSCAT: 'PROTOCOL MILESTONE',
          DSDECOD: 'INFORMED CONSENT OBTAINED',
          DSSTDAT: '01-MAR-2023',
        },
        {
          ...scr(B, '06-APR-2023'),
          DSCAT: 'PROTOCOL MILESTONE',
          DSDECOD: 'INFORMED CONSENT OBTAINED',
          DSSTDAT: '05-APR-2023',
        },
        {
          ...scr(C, '02-MAY-2023'),
          DSCAT: 'PROTOCOL MILESTONE',
          DSDECOD: 'INFORMED CONSENT OBTAINED',
          DSSTDAT: '01-MAY-2023',
        },
      ],
      F03: [
        {
          ...scr(A, '02-MAR-2023'),
          IEYN: 'N',
          IECAT: null,
          IETESTCD: null,
          IETEST: null,
          IEORRES: null,
        },
        {
          ...scr(B, '06-APR-2023'),
          IEYN: 'N',
          IECAT: null,
          IETESTCD: null,
          IETEST: null,
          IEORRES: null,
        },
        {
          ...scr(C, '02-MAY-2023'),
          IEYN: 'Y',
          IECAT: 'EXCLUSION',
          IETESTCD: 'EX01',
          IETEST: 'dMMR / MSI-H tumour',
          IEORRES: 'Y',
        },
      ],
      F04: [
        {
          ...scr(A, '02-MAR-2023'),
          MHCAT: 'PRIMARY DIAGNOSIS',
          MHTERM: 'ADENOCARCINOMA OF THE COLON',
          MHSTDAT: 'UN-JUN-2021',
          MHLOC: 'COLON, SIGMOID',
        },
        {
          ...scr(A, '02-MAR-2023'),
          MHCAT: 'PRIMARY DIAGNOSIS',
          MHTERM: 'METASTATIC COLORECTAL ADENOCARCINOMA',
          MHSTDAT: '15-FEB-2023',
          MHLOC: 'COLON, SIGMOID',
        },
        {
          ...scr(B, '06-APR-2023'),
          MHCAT: 'PRIMARY DIAGNOSIS',
          MHTERM: 'ADENOCARCINOMA OF THE RECTUM',
          MHSTDAT: '20-MAR-2023',
          MHLOC: 'RECTUM',
        },
        {
          ...scr(B, '06-APR-2023'),
          MHCAT: 'PRIMARY DIAGNOSIS',
          MHTERM: 'METASTATIC COLORECTAL ADENOCARCINOMA',
          MHSTDAT: '20-MAR-2023',
          MHLOC: 'RECTUM',
        },
      ],
      F05: [
        {
          ...scr(A, '02-MAR-2023'),
          RSCAT: 'AJCC V8',
          RSTEST: 'AJCC V8 Anatomic Stage Group',
          RSORRES: 'STAGE IIIB',
        },
        {
          ...scr(B, '06-APR-2023'),
          RSCAT: 'AJCC V8',
          RSTEST: 'AJCC V8 Anatomic Stage Group',
          RSORRES: 'STAGE IVA',
        },
      ],
      F06: [
        {
          ...scr(A, '02-MAR-2023'),
          RSCAT: 'ECOG',
          RSTEST: 'ECOG1-Performance Status',
          RSORRES: ECOG1,
        },
        {
          ...scr(B, '06-APR-2023'),
          RSCAT: 'ECOG',
          RSTEST: 'ECOG1-Performance Status',
          RSORRES: ECOG0,
        },
      ],
      F07: [
        ...gf(A, '02-MAR-2023', 'MSI-Stable'),
        ...gf(B, '06-APR-2023', 'MSI-Stable'),
        ...gf(C, '02-MAY-2023', 'MSI-High'),
      ],
      F08: [
        {
          ...A,
          DSDECOD: 'RANDOMIZED',
          DSSTDAT: '10-MAR-2023',
          ARMCD: 'KVR',
          STRATRAS: 'RAS WILD-TYPE',
          STRATSID: 'LEFT',
          STRATECO: '1',
          CHEMOBB: 'FOLFOX',
          BIOLOGIC: 'BEVACIZUMAB',
        },
        {
          ...B,
          DSDECOD: 'RANDOMIZED',
          DSSTDAT: '10-APR-2023',
          ARMCD: 'SOC',
          STRATRAS: 'RAS WILD-TYPE',
          STRATSID: 'LEFT',
          STRATECO: '0',
          CHEMOBB: 'FOLFIRI',
          BIOLOGIC: null,
        },
      ],
      F09: [
        tu(A, 'SCREENING', '02-MAR-2023', 'T01', 'TARGET', 'LIVER'),
        tu(A, 'SCREENING', '02-MAR-2023', 'NT01', 'NON-TARGET', 'LUNG'),
        tu(A, W16, '30-JUN-2023', 'NEW01', 'NEW', 'BONE'),
        tu(B, 'SCREENING', '06-APR-2023', 'T01', 'TARGET', 'LUNG'),
      ],
      F10: [
        tr(A, 'SCREENING', '02-MAR-2023', 'T01', 'Longest Diameter', '40', 'mm'),
        tr(A, 'SCREENING', '02-MAR-2023', 'NT01', 'Tumor State', 'PRESENT', null),
        tr(A, W8, '05-MAY-2023', 'T01', 'Longest Diameter', '27', 'mm'),
        tr(A, W8, '05-MAY-2023', 'NT01', 'Tumor State', 'PRESENT', null),
        tr(A, W16, '30-JUN-2023', 'T01', 'Longest Diameter', null, null),
        tr(A, W16, '30-JUN-2023', 'NT01', 'Tumor State', 'PRESENT', null),
        tr(A, W16, '30-JUN-2023', 'NEW01', 'Tumor State', 'PRESENT', null),
        tr(B, 'SCREENING', '06-APR-2023', 'T01', 'Longest Diameter', '18', 'mm'),
      ],
      F11: [
        rs(W8, '05-MAY-2023', 'Target Response', 'PR'),
        rs(W8, '05-MAY-2023', 'Non-target Response', 'NON-CR/NON-PD'),
        rs(W8, '05-MAY-2023', 'New Lesion Indicator', 'N'),
        rs(W8, '05-MAY-2023', 'Overall Response', 'PR'),
        rs(W16, '30-JUN-2023', 'Target Response', 'NE'),
        rs(W16, '30-JUN-2023', 'Non-target Response', 'NON-CR/NON-PD'),
        rs(W16, '30-JUN-2023', 'New Lesion Indicator', 'Y'),
        rs(W16, '30-JUN-2023', 'Overall Response', 'PD'),
      ],
      F12: [
        ex('12-MAR-2023', 1, 'KVR-3318', '10', 'mg/kg'),
        ex('12-MAR-2023', 1, 'FOLFOX', '1 CYCLE', null),
        ex('12-MAR-2023', 1, 'BEVACIZUMAB', '5', 'mg/kg'),
        ex('26-MAR-2023', 2, 'KVR-3318', '10', 'mg/kg'),
        {
          ...ex('26-MAR-2023', 2, 'FOLFOX', '1 CYCLE', null),
          EXDOSADJ: 'Y',
          EXADJ: 'ADVERSE EVENT',
        },
        ex('26-MAR-2023', 2, 'BEVACIZUMAB', '5', 'mg/kg'),
      ],
      F13: [
        {
          ...A,
          AEYN: 'Y',
          AETERM: 'Nausea',
          AESTDAT: '20-MAR-2023',
          AEENDAT: null,
          AEONGO: 'Y',
          AETOXGR: '1',
          AESER: 'N',
          AEREL: 'RELATED',
          AEACN: 'DOSE NOT CHANGED',
          AEOUT: 'NOT RECOVERED/NOT RESOLVED',
          AESDTH: 'N',
        },
        {
          ...A,
          AEYN: 'Y',
          AETERM: 'Diarrhoea',
          AESTDAT: '20-MAR-2023',
          AEENDAT: '24-MAR-2023',
          AEONGO: 'N',
          AETOXGR: '3',
          AESER: 'Y',
          AEREL: 'RELATED',
          AEACN: 'DOSE REDUCED',
          AEOUT: 'RECOVERED/RESOLVED',
          AESDTH: 'N',
        },
      ],
      F14: [
        {
          ...scr(A, '02-MAR-2023'),
          CMYN: 'Y',
          CMCAT: 'PRIOR ANTICANCER THERAPY',
          CMTRT: 'CAPECITABINE + OXALIPLATIN',
          CMSTDAT: 'UN-AUG-2021',
          CMENDAT: 'UN-JAN-2022',
        },
        {
          ...scr(B, '06-APR-2023'),
          CMYN: 'N',
          CMCAT: null,
          CMTRT: null,
          CMSTDAT: null,
          CMENDAT: null,
        },
      ],
      F15: [
        {
          ...A,
          CMCAT: 'SUBSEQUENT ANTICANCER THERAPY',
          CMSCAT: 'LINE 2',
          CMTRT: 'TRIFLURIDINE/TIPIRACIL',
          CMSTDAT: '10-JUL-2023',
          CMENDAT: null,
          CMONGO: 'Y',
        },
      ],
      F16: [
        {
          ...A,
          DSCAT: 'DISPOSITION EVENT',
          DSSCAT: 'STUDY TREATMENT',
          DSDECOD: 'PROGRESSIVE DISEASE',
          DSTERM: 'PROGRESSIVE DISEASE',
          DSSTDAT: '05-JUL-2023',
          VISIT: 'END OF TREATMENT',
          VISDAT: '05-JUL-2023',
        },
      ],
      F17: [
        {
          ...B,
          DSCAT: 'DISPOSITION EVENT',
          DSSCAT: 'STUDY PARTICIPATION',
          DSDECOD: 'DEATH',
          DSTERM: 'DEATH',
          DSSTDAT: '20-APR-2023',
        },
        {
          ...C,
          DSCAT: 'DISPOSITION EVENT',
          DSSCAT: 'STUDY PARTICIPATION',
          DSDECOD: 'SCREEN FAILURE',
          DSTERM: 'SCREEN FAILURE',
          DSSTDAT: '08-MAY-2023',
        },
      ],
      F18: [
        {
          ...A,
          VISIT: 'SAFETY FOLLOW-UP',
          VISDAT: '25-APR-2023',
          SSTEST: 'Survival Status',
          SSORRES: 'ALIVE',
          SSDAT: '25-APR-2023',
        },
        {
          ...A,
          VISIT: 'SURVIVAL FOLLOW-UP 1',
          VISDAT: '01-AUG-2023',
          SSTEST: 'Survival Status',
          SSORRES: 'ALIVE',
          SSDAT: '01-AUG-2023',
        },
        {
          ...A,
          VISIT: 'SURVIVAL FOLLOW-UP 2',
          VISDAT: '20-OCT-2023',
          SSTEST: 'Survival Status',
          SSORRES: 'UNKNOWN',
          SSDAT: '20-OCT-2023',
        },
        {
          ...B,
          VISIT: 'SURVIVAL FOLLOW-UP 1',
          VISDAT: '20-APR-2023',
          SSTEST: 'Survival Status',
          SSORRES: 'DEAD',
          SSDAT: '20-APR-2023',
        },
      ],
      F19: [
        {
          ...B,
          DTHDAT: '20-APR-2023',
          DDTEST: 'Primary Cause of Death',
          DDORRES: 'PROGRESSIVE DISEASE',
        },
      ],
    },
  };
}
