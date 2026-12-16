import { daysFromCivil } from './dates.ts';

/** Fixed study constants (study-design.md §1, §4.2). */
export const STUDYID = 'ORVANTA-301';
export const FIRST_RANDOMIZATION = daysFromCivil(2022, 9, 12);
// Moved from 2025-01-02 to 2024-12-05: with PFS events counted by data-spec §5.2 rule 4 the
// median event count is back to ~283 (study-design §4.2 / §6 revision v5).
export const DCUTDT = daysFromCivil(2024, 12, 5);
export const PLANNED_N = 460;
export const MONTH = 30.4375; // days per month (data-spec §1)
// Bump on every intended change to the generated data (2: DCUTDT moved to 2024-12-05;
// 3: genomic panel F20, biomarker F21, dose delays; 4: full birth date, F01 BRTHDD).
export const GENERATOR_VERSION = 4;

/** Sites 101-148 in 10 countries and 3 regions (study-design §5.1; design choice). */
const COUNTRY_SITES: readonly (readonly [country: string, region: string, sites: number])[] = [
  ['USA', 'NORTH AMERICA', 12],
  ['CAN', 'NORTH AMERICA', 4],
  ['DEU', 'EUROPE', 4],
  ['FRA', 'EUROPE', 3],
  ['ESP', 'EUROPE', 3],
  ['ITA', 'EUROPE', 3],
  ['GBR', 'EUROPE', 3],
  ['JPN', 'ASIA-PACIFIC', 6],
  ['KOR', 'ASIA-PACIFIC', 5],
  ['AUS', 'ASIA-PACIFIC', 5],
];
export interface Site {
  SITEID: string;
  COUNTRY: string;
  REGION: string;
}
export const SITES: readonly Site[] = (() => {
  const out: Site[] = [];
  let id = 101;
  for (const [COUNTRY, REGION, n] of COUNTRY_SITES) {
    for (let i = 0; i < n; i += 1) out.push({ SITEID: String(id++), COUNTRY, REGION });
  }
  return out;
})();

/** Race / ethnicity mixes by country group (design choice; CT C74457 / C66790 subsets). */
export const RACE_BY_GROUP: Readonly<Record<string, readonly (readonly [string, number])[]>> = {
  NA: [
    ['WHITE', 0.72],
    ['BLACK OR AFRICAN AMERICAN', 0.13],
    ['ASIAN', 0.07],
    ['OTHER', 0.04],
    ['NOT REPORTED', 0.04],
  ],
  EU: [
    ['WHITE', 0.9],
    ['BLACK OR AFRICAN AMERICAN', 0.02],
    ['ASIAN', 0.02],
    ['OTHER', 0.02],
    ['NOT REPORTED', 0.04],
  ],
  EAST_ASIA: [
    ['ASIAN', 0.98],
    ['NOT REPORTED', 0.02],
  ],
  AUS: [
    ['WHITE', 0.74],
    ['ASIAN', 0.18],
    ['OTHER', 0.04],
    ['NOT REPORTED', 0.04],
  ],
};
export const raceGroup = (country: string): string =>
  country === 'USA' || country === 'CAN'
    ? 'NA'
    : country === 'JPN' || country === 'KOR'
      ? 'EAST_ASIA'
      : country === 'AUS'
        ? 'AUS'
        : 'EU';

/** Eligibility criteria (study-design §1.1), recorded on F03 only when not met. */
export const CRITERIA: Readonly<Record<string, { cat: 'INCLUSION' | 'EXCLUSION'; text: string }>> =
  {
    IN01: { cat: 'INCLUSION', text: 'Age 18 years or older' },
    IN02: {
      cat: 'INCLUSION',
      text: 'Histologically confirmed metastatic adenocarcinoma of the colon or rectum, not amenable to curative resection',
    },
    IN03: {
      cat: 'INCLUSION',
      text: 'No prior systemic therapy for metastatic disease; adjuvant therapy completed more than 6 months before recurrence',
    },
    IN04: { cat: 'INCLUSION', text: 'At least one measurable lesion per RECIST 1.1' },
    IN05: { cat: 'INCLUSION', text: 'ECOG performance status 0 or 1' },
    IN06: {
      cat: 'INCLUSION',
      text: 'Known RAS, BRAF V600E and MMR / MSI status from tumour testing',
    },
    IN07: { cat: 'INCLUSION', text: 'Adequate organ function' },
    EX01: { cat: 'EXCLUSION', text: 'dMMR / MSI-H tumour' },
    EX02: { cat: 'EXCLUSION', text: 'Active brain metastases' },
    EX03: { cat: 'EXCLUSION', text: 'Major surgery within 4 weeks' },
    EX04: {
      cat: 'EXCLUSION',
      text: 'Uncontrolled hypertension or other significant uncontrolled illness',
    },
    EX05: { cat: 'EXCLUSION', text: 'Prior treatment with an agent of the same class' },
  };

/** Screen-failure reasons among the screened (study-design §5.1; design choice). */
export const SCREEN_FAILURE_RATE = 0.215;
export type FailReason =
  'MSI' | 'NO_MEASURABLE' | 'ECOG' | 'ORGAN' | 'WITHDREW' | 'BRAIN' | 'SURGERY' | 'ILLNESS';
export const FAIL_MIX: readonly (readonly [FailReason, number])[] = [
  ['MSI', 0.21], // ~4.5% of all screened, the dMMR / MSI-H prevalence in stage IV CRC
  ['NO_MEASURABLE', 0.2],
  ['ECOG', 0.17],
  ['ORGAN', 0.18],
  ['WITHDREW', 0.09],
  ['BRAIN', 0.06],
  ['SURGERY', 0.04],
  ['ILLNESS', 0.05],
];
export const FAIL_CRITERION: Readonly<Record<FailReason, string | null>> = {
  MSI: 'EX01',
  NO_MEASURABLE: 'IN04',
  ECOG: 'IN05',
  ORGAN: 'IN07',
  WITHDREW: null,
  BRAIN: 'EX02',
  SURGERY: 'EX03',
  ILLNESS: 'EX04',
};

/** Primary site (C74456) with side. Right ~27%, rectum ~30% of all (study-design §5.1). */
export const RIGHT_SITES: readonly (readonly [string, number])[] = [
  ['CECUM', 0.3],
  ['COLON, ASCENDING', 0.35],
  ['COLON, HEPATIC FLEXURE', 0.1],
  ['COLON, TRANSVERSE', 0.25],
];
export const LEFT_SITES: readonly (readonly [string, number])[] = [
  ['COLON, SPLENIC FLEXURE', 0.05],
  ['COLON, DESCENDING', 0.1],
  ['COLON, SIGMOID', 0.34],
  ['RECTOSIGMOID JUNCTION', 0.1],
  ['RECTUM', 0.41],
];

/** ECOG101 descriptors (CT C179943), indexed by score. */
export const ECOG_TEXT: readonly string[] = [
  'Fully active, able to carry on all pre-disease performance without restriction',
  'Restricted in physically strenuous activity but ambulatory and able to carry out work of a light or sedentary nature, e.g., light house work, office work',
];

/** Metastatic organ sites (C74456). Targets are non-nodal only (study-design §5.3). */
export const TARGET_ORGANS = ['LIVER', 'LUNG', 'PERITONEUM', 'ADRENAL GLAND'] as const;
export const SINGLE_SITE_MIX: readonly (readonly [string, number])[] = [
  ['LIVER', 0.53],
  ['LUNG', 0.22],
  ['PERITONEUM', 0.2],
  ['ADRENAL GLAND', 0.05],
];
export const MULTI_SITE_WEIGHTS: readonly (readonly [string, number])[] = [
  ['LIVER', 0.4],
  ['LUNG', 0.22],
  ['LYMPH NODE', 0.18],
  ['PERITONEUM', 0.12],
  ['BONE', 0.05],
  ['ADRENAL GLAND', 0.03],
];
export const ORGAN_COUNT_MIX: readonly (readonly [number, number])[] = [
  [1, 0.47],
  [2, 0.33],
  [3, 0.15],
  [4, 0.05],
];

/** Study treatment (data-spec F12). */
export const EX_DOSE: Readonly<Record<string, { text: string; unit: string | null }>> = {
  'KVR-3318': { text: '10', unit: 'mg/kg' },
  BEVACIZUMAB: { text: '5', unit: 'mg/kg' },
  CETUXIMAB: { text: '500', unit: 'mg/m2' },
  PANITUMUMAB: { text: '6', unit: 'mg/kg' },
  FOLFOX: { text: '1 CYCLE', unit: null },
  FOLFIRI: { text: '1 CYCLE', unit: null },
};

/** Demo AE dictionary (data-spec §6.2). Rate is the control-arm any-grade incidence. */
export type AeRate = number | { folfox: number; folfiri: number } | { bev: number; egfr: number };
export interface AeTerm {
  code: string;
  term: string;
  rate: AeRate;
  g3: number;
  rr: number;
}
const t = (code: string, term: string, rate: AeRate, g3: number, rr: number): AeTerm => ({
  code,
  term,
  rate,
  g3,
  rr,
});
export const AE_TERMS: readonly AeTerm[] = [
  t('ORV-AE-001', 'Diarrhoea', 0.35, 0.4, 1.5),
  t('ORV-AE-002', 'Nausea', 0.4, 0.12, 1.2),
  t('ORV-AE-003', 'Vomiting', 0.2, 0.12, 1),
  t('ORV-AE-004', 'Constipation', 0.2, 0.05, 1),
  t('ORV-AE-005', 'Mouth sores', 0.15, 0.1, 1),
  t('ORV-AE-006', 'Abdominal pain', 0.12, 0.1, 1),
  t('ORV-AE-007', 'Low neutrophil count', 0.65, 0.7, 1.2),
  t('ORV-AE-008', 'Low neutrophil count with fever', 0.03, 1, 1),
  t('ORV-AE-009', 'Low platelet count', 0.12, 0.15, 1.5),
  t('ORV-AE-010', 'Anaemia', 0.18, 0.1, 1),
  t('ORV-AE-011', 'Tiredness', 0.45, 0.18, 1.2),
  t('ORV-AE-012', 'Fever', 0.03, 0.05, 1),
  t('ORV-AE-013', 'Swelling of the legs or arms', 0.025, 0.05, 1),
  t(
    'ORV-AE-014',
    'Tingling or numbness in hands and feet',
    { folfox: 0.5, folfiri: 0.04 },
    0.35,
    1,
  ),
  t('ORV-AE-015', 'Change in taste', 0.03, 0, 1),
  t('ORV-AE-016', 'Headache', 0.03, 0.05, 1),
  t('ORV-AE-017', 'Skin rash (other)', 0.025, 0.1, 1),
  t('ORV-AE-018', 'Hair loss', { folfox: 0.04, folfiri: 0.2 }, 0, 1),
  t('ORV-AE-019', 'Hand–foot skin reaction', 0.025, 0.1, 1),
  t('ORV-AE-020', 'Decreased appetite', 0.22, 0.08, 1.3),
  t('ORV-AE-021', 'Weight loss', 0.03, 0.05, 1),
  t('ORV-AE-022', 'Low blood potassium', 0.03, 0.3, 1),
  t('ORV-AE-023', 'Infection', 0.03, 0.3, 1),
  t('ORV-AE-024', 'Urinary infection', 0.02, 0.2, 1),
  t('ORV-AE-025', 'Raised liver enzyme (ALT)', 0.03, 0.15, 2),
  t('ORV-AE-026', 'High blood pressure', { bev: 0.2, egfr: 0.03 }, 0.3, 1),
  t('ORV-AE-027', 'Blood clot in a vein', { bev: 0.05, egfr: 0.03 }, 0.4, 1),
  t('ORV-AE-028', 'Shortness of breath', 0.03, 0.1, 1),
  t('ORV-AE-029', 'Nosebleed', { bev: 0.2, egfr: 0.03 }, 0, 1),
  t('ORV-AE-030', 'Cough', 0.03, 0, 1),
  t('ORV-AE-031', 'Back pain', 0.03, 0.05, 1),
  t('ORV-AE-032', 'Joint pain', 0.025, 0.05, 1),
  t('ORV-AE-033', 'Acne-like rash', { bev: 0.01, egfr: 0.75 }, 0.15, 1),
  t('ORV-AE-034', 'Inflamed skin around the nails', { bev: 0.005, egfr: 0.2 }, 0.05, 1),
  t('ORV-AE-035', 'Low blood magnesium', { bev: 0.02, egfr: 0.25 }, 0.05, 1),
  t('ORV-AE-036', 'Dry, itchy skin', { bev: 0.03, egfr: 0.2 }, 0, 1),
  t('ORV-AE-037', 'Protein in urine', { bev: 0.15, egfr: 0.01 }, 0.1, 1),
  t('ORV-AE-038', 'Infusion reaction', { bev: 0.02, egfr: 0.05 }, 0.1, 3),
];

/** Terms a fatal AE is drawn from (design choice). */
export const FATAL_TERMS = ['ORV-AE-023', 'ORV-AE-008', 'ORV-AE-027', 'ORV-AE-028', 'ORV-AE-001'];
