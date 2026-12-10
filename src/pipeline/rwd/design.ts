/**
 * Design values of the OSKELAN-RW cohort (docs/rwd-data-spec.md §2-§5). Every number is a design
 * choice of this project: rounded values that look plausible, not taken from any study, registry
 * or population. The vocabulary, the regimen classes and the mapping tables are data
 * (spec/rwd.json); this file holds the distributions the generator draws from.
 */
import SPEC_JSON from '../../../spec/rwd.json' with { type: 'json' };
import { daysFromCivil } from '../generate/dates.ts';

export const RWD_STUDYID = 'OSKELAN-RW';
/** Data cut-off (a constant: no clock in the generation path). */
export const RWD_DCUTDT = daysFromCivil(2025, 6, 30);
export const RWD_N = 2600;
/** Bump on every intended change to the generated data. */
export const RWD_GENERATOR_VERSION = 1;
export const MONTH = 30.4375; // days per month

export type Cancer = 'NSCLC' | 'BREAST' | 'PROSTATE' | 'RCC';
export const CANCERS: readonly Cancer[] = ['NSCLC', 'BREAST', 'PROSTATE', 'RCC'];
/** Shares in % (exact counts at N = 2,600: 910 / 650 / 520 / 520). */
export const CANCER_SHARE: Readonly<Record<Cancer, number>> = {
  NSCLC: 35,
  BREAST: 25,
  PROSTATE: 20,
  RCC: 20,
};
/** Index (advanced diagnosis) year weights, 2017-2023. */
export const INDEX_YEARS: readonly (readonly [number, number])[] = [
  [2017, 8],
  [2018, 10],
  [2019, 12],
  [2020, 14],
  [2021, 16],
  [2022, 18],
  [2023, 22],
];
export const SYSTEM_A_SHARE = 0.55;
/** Entry rule: at least one visit on the index date or in the 75 days before it. */
export const ENTRY_LOOKBACK = 75;

export const AGE_MEDIAN: Readonly<Record<Cancer, number>> = {
  NSCLC: 68,
  BREAST: 60,
  PROSTATE: 72,
  RCC: 64,
};
export const AGE_SD = 10;
export const AGE_MIN = 30;
export const AGE_MAX = 89;
/** Probability of male sex. */
export const MALE: Readonly<Record<Cancer, number>> = {
  NSCLC: 0.6,
  BREAST: 0.01,
  PROSTATE: 1,
  RCC: 0.65,
};

export type Smoking = 'CURRENT' | 'FORMER' | 'NEVER' | null;
export const SMOKING: Readonly<Record<Cancer, readonly (readonly [Smoking, number])[]>> = {
  NSCLC: [
    ['CURRENT', 25],
    ['FORMER', 50],
    ['NEVER', 15],
    [null, 10],
  ],
  BREAST: [
    ['CURRENT', 15],
    ['FORMER', 30],
    ['NEVER', 25],
    [null, 30],
  ],
  PROSTATE: [
    ['CURRENT', 15],
    ['FORMER', 30],
    ['NEVER', 25],
    [null, 30],
  ],
  RCC: [
    ['CURRENT', 15],
    ['FORMER', 30],
    ['NEVER', 25],
    [null, 30],
  ],
};

export type StageGroup = 'I' | 'II' | 'III' | 'IV' | null;
/** Stage at initial diagnosis, % of the cancer's patients (null = not recorded). */
export const STAGE: Readonly<Record<Cancer, readonly (readonly [StageGroup, number])[]>> = {
  NSCLC: [
    ['I', 10],
    ['II', 7],
    ['III', 18],
    ['IV', 55],
    [null, 10],
  ],
  BREAST: [
    ['I', 18],
    ['II', 27],
    ['III', 15],
    ['IV', 30],
    [null, 10],
  ],
  PROSTATE: [
    ['I', 8],
    ['II', 22],
    ['III', 20],
    ['IV', 40],
    [null, 10],
  ],
  RCC: [
    ['I', 18],
    ['II', 7],
    ['III', 25],
    ['IV', 40],
    [null, 10],
  ],
};
/** NSCLC stage III that is unresectable at diagnosis: 6 of the 18 points (index = initial). */
export const NSCLC_III_UNRESECTABLE = 6 / 18;
/** Stage not recorded: share whose initial diagnosis is the index date. */
export const UNKNOWN_STAGE_SAME_DAY = 0.5;
/** Initial diagnosis before a later advanced diagnosis: 180-1,460 days earlier. */
export const RECURRENCE_DAYS: readonly [number, number] = [180, 1460];
/** Sub-stage letter written by the source systems (stage groups I-IV only are analysed). */
export const SUBSTAGE: readonly (readonly [string, number])[] = [
  ['', 50],
  ['A', 25],
  ['B', 25],
];

export const HISTOLOGY: Readonly<Record<Cancer, readonly (readonly [string, number])[]>> = {
  NSCLC: [
    ['OSK-HI-L-ADENO', 65],
    ['OSK-HI-L-SQUAM', 25],
    ['OSK-HI-L-OTHER', 10],
  ],
  BREAST: [
    ['OSK-HI-B-DUCTAL', 80],
    ['OSK-HI-B-LOBULAR', 15],
    ['OSK-HI-B-OTHER', 5],
  ],
  PROSTATE: [['OSK-HI-P-ADENO', 100]],
  RCC: [
    ['OSK-HI-K-CLEAR', 80],
    ['OSK-HI-K-PAPILL', 10],
    ['OSK-HI-K-OTHER', 10],
  ],
};

/** Metastasis sites recorded at the index date: each site independently (%). */
export const METASTASES: Readonly<Record<Cancer, readonly (readonly [string, number])[]>> = {
  NSCLC: [
    ['OSK-MET-BRAIN', 25],
    ['OSK-MET-BONE', 40],
    ['OSK-MET-LIVER', 20],
    ['OSK-MET-ADRENAL', 20],
  ],
  BREAST: [
    ['OSK-MET-BONE', 60],
    ['OSK-MET-LIVER', 30],
    ['OSK-MET-LUNG', 30],
  ],
  PROSTATE: [
    ['OSK-MET-BONE', 60],
    ['OSK-MET-NODE', 40],
    ['OSK-MET-LIVER', 20],
  ],
  RCC: [
    ['OSK-MET-LUNG', 50],
    ['OSK-MET-BONE', 30],
    ['OSK-MET-LIVER', 20],
    ['OSK-MET-BRAIN', 20],
  ],
};

/** Testing rate rising linearly from 2017 to 2023 (index year). */
export const RATE_EGFR_ALK: readonly [number, number] = [0.7, 0.9];
export const RATE_PDL1: readonly [number, number] = [0.6, 0.9];
export const RATE_HRR: readonly [number, number] = [0.2, 0.5];
export const RATE_RECEPTOR = 0.95;
/** EGFR positive among tested, by histology (overall 0.65*20 + 0.25*2 + 0.10*15 = 15%). */
export const EGFR_POS: Readonly<Record<string, number>> = {
  'OSK-HI-L-ADENO': 0.2,
  'OSK-HI-L-SQUAM': 0.02,
  'OSK-HI-L-OTHER': 0.15,
};
/** ALK positive: 5% of the tested overall, never together with EGFR (so 5 / 85 of EGFR-negative). */
export const ALK_POS_GIVEN_EGFR_NEG = 0.05 / 0.85;
export type Pdl1 = 'LT1' | '1TO49' | 'GE50';
export const PDL1: readonly (readonly [Pdl1, number])[] = [
  ['LT1', 35],
  ['1TO49', 35],
  ['GE50', 30],
];
export type Receptor = 'HRPOS' | 'HER2POS' | 'TNEG';
export const RECEPTOR: readonly (readonly [Receptor, number])[] = [
  ['HRPOS', 65],
  ['HER2POS', 20],
  ['TNEG', 15],
];
export const HORMONE_SENSITIVE = 0.6;
export const HRR_ALTERED = 0.2;
export type Risk = 'GOOD' | 'INTER' | 'POOR';
export const RISK_RECORDED = 0.8;
export const RISK: readonly (readonly [Risk, number])[] = [
  ['GOOD', 25],
  ['INTER', 55],
  ['POOR', 20],
];
export const ECOG_MISSING = 0.35;
/** ECOG 0 / 1 / 2 / 3 or more (3: 5 points, 4: 2 points). */
export const ECOG: readonly (readonly [number, number])[] = [
  [0, 30],
  [1, 45],
  [2, 18],
  [3, 5],
  [4, 2],
];

/** rwOS model: Weibull median (months) by cancer and key subgroup, shape by cancer. */
export const OS_SHAPE: Readonly<Record<Cancer, number>> = {
  NSCLC: 1.1,
  BREAST: 1.2,
  PROSTATE: 1.3,
  RCC: 1.0,
};
export const OS_MEDIAN = {
  NSCLC: { driver: 30, other: 14 },
  BREAST: { HRPOS: 48, HER2POS: 50, TNEG: 18 },
  PROSTATE: { HS: 54, CR: 30 },
  RCC: { GOOD: 48, INTER: 30, POOR: 12 },
} as const;
/** Transfer out (no further records in either system): exponential, 6% a year. */
export const TRANSFER_PER_YEAR = 0.06;
/** Share of deaths that reach a hospital record. */
export const DEATH_RECORDED = 0.9;

/** Share of patients with a first line, and L1->L2 / L2->L3 / L3->L4 probabilities. */
export const FIRST_LINE: Readonly<Record<Cancer, number>> = {
  NSCLC: 0.85,
  BREAST: 0.95,
  PROSTATE: 0.95,
  RCC: 0.85,
};
export const NEXT_LINE: Readonly<Record<Cancer, readonly number[]>> = {
  NSCLC: [0.5, 0.4, 0.3],
  BREAST: [0.6, 0.5, 0.4],
  PROSTATE: [0.55, 0.4, 0.25],
  RCC: [0.6, 0.45, 0.3],
};
/** First line starts 7-45 days after the index date; the next line 14-60 days after the last
 * cycle of the one before; line duration is Weibull (shape 1.2) with the class median. */
export const FIRST_LINE_DELAY: readonly [number, number] = [7, 45];
export const LINE_GAP: readonly [number, number] = [14, 60];
export const LINE_SHAPE = 1.2;

type W = readonly (readonly [string, number])[];
/** First-line regimen class by cancer and subgroup. */
export const FIRST_LINE_CHOICE = {
  NSCLC: {
    EGFR: [['EGFR_TKI', 100]] as W,
    ALK: [['ALK_TKI', 100]] as W,
    PDL1HI: [
      ['IO_MONO', 50],
      ['CHEMO_IO', 50],
    ] as W,
    OTHER: [
      ['CHEMO_IO', 70],
      ['PLAT_DOUBLET', 20],
      ['IO_MONO', 10],
    ] as W,
  },
  BREAST: {
    HRPOS: [
      ['CDK_ENDO', 70],
      ['ENDO', 20],
      ['CHEMO', 10],
    ] as W,
    HER2POS: [
      ['HER2_CHEMO', 90],
      ['OTHER', 10],
    ] as W,
    TNEG: [['CHEMO_IO', 100]] as W,
  },
  PROSTATE: {
    HS: [
      ['ADT_ARPI', 60],
      ['ADT', 30],
      ['ADT_CHEMO', 10],
    ] as W,
    CR: [
      ['ARPI', 50],
      ['TAXANE', 40],
      ['OTHER', 10],
    ] as W,
  },
  RCC: {
    GOOD: [
      ['VEGF_TKI', 40],
      ['IO_VEGF', 60],
    ] as W,
    OTHER: [
      ['DUAL_IO', 35],
      ['IO_VEGF', 55],
      ['VEGF_TKI', 10],
    ] as W,
  },
} as const;
/** Later-line pools by cancer and subgroup: a class already used is left out and the weights of
 * the rest renormalised; when nothing is left the line is OTHER (if unused) or none. */
export const LATER_LINE_CHOICE = {
  NSCLC: {
    DRIVER: [
      ['NEXT_TKI', 50],
      ['PLAT_DOUBLET', 30],
      ['SINGLE_CHEMO', 10],
      ['OTHER', 10],
    ] as W,
    OTHER: [
      ['PLAT_DOUBLET', 40],
      ['SINGLE_CHEMO', 40],
      ['OTHER', 20],
    ] as W,
  },
  BREAST: {
    HRPOS: [
      ['ENDO', 30],
      ['ENDO_SWITCH', 25],
      ['ADC', 20],
      ['CHEMO', 20],
      ['OTHER', 5],
    ] as W,
    HER2POS: [
      ['ADC', 50],
      ['CHEMO', 35],
      ['OTHER', 15],
    ] as W,
    TNEG: [
      ['ADC', 45],
      ['CHEMO', 40],
      ['OTHER', 15],
    ] as W,
  },
  PROSTATE: {
    HRR: [
      ['PARP', 30],
      ['TAXANE', 30],
      ['ARPI', 20],
      ['ARPI_SWITCH', 15],
      ['OTHER', 5],
    ] as W,
    OTHER: [
      ['TAXANE', 40],
      ['ARPI', 25],
      ['ARPI_SWITCH', 25],
      ['OTHER', 10],
    ] as W,
  },
  RCC: {
    ALL: [
      ['VEGF_SWITCH', 55],
      ['MTOR', 25],
      ['OTHER', 20],
    ] as W,
  },
} as const;

/** Visits: on treatment one per cycle, 0-5 days late, 5% missed; off treatment every 60-120 days. */
export const CYCLE_JITTER: readonly [number, number] = [0, 5];
export const CYCLE_MISSED = 0.05;
export const OFF_TREATMENT_VISIT: readonly [number, number] = [60, 120];
export const DOSE_REDUCED = 0.1; // share of administrations at 80% of the full dose
/** Long gaps: one stretch of 181-400 days without any record, inside the follow-up: it starts at
 * least 90 days after the index date and ends at least 30 days before the last record. Patients
 * followed for less than 301 days cannot have one; 13% of the others do (about 10% of all). */
export const LONG_GAP = 0.13;
export const LONG_GAP_AFTER_INDEX = 90;
export const LONG_GAP_RETURN = 30;
export const LONG_GAP_LENGTH: readonly [number, number] = [181, 400];
/** Data-quality features of the source exports. */
export const DUPLICATE_VISIT = 0.01;
export const INITIAL_DX_MONTH_ONLY = 0.15;

// ---------------------------------------------------------------- spec/rwd.json

export interface RwdConcept {
  id: number;
  code: string;
  domain: string;
  label: string;
}
export interface RwdRegimen {
  class: string;
  concept: string;
  conceptId: number;
  label: string;
  components: string[];
  cycleDays: number;
  medianMonths: number;
}
export interface RwdSpec {
  description: string;
  specVersion: number;
  vocabulary: { vocabularyId: string; note: string; concepts: RwdConcept[] };
  cancers: Record<
    Cancer,
    {
      components: { code: string; id: number; label: string; route: string }[];
      regimens: RwdRegimen[];
    }
  >;
  src: Record<'A' | 'B', { dates: string; tables: Record<string, string[]> }>;
  cdm: { note: string; tables: Record<string, string[]> };
  mapping: {
    values: Record<string, Partial<Record<'A' | 'B', Record<string, string | number | null>>>>;
    rules: { id: string; target: string; A: string; B: string; rule: string }[];
  };
  anl: {
    note: string;
    datasets: Record<string, { variable: string; label: string; type: 'Char' | 'Num' }[]>;
  };
}

export const RWD_SPEC = SPEC_JSON as unknown as RwdSpec;

/** Every concept of the demo vocabulary: the shared ones, then each cancer's drug components and
 * regimen classes (kept under their cancer in the spec, so that no flat list of treatment classes
 * exists). */
export const RWD_CONCEPTS: readonly RwdConcept[] = [
  ...RWD_SPEC.vocabulary.concepts,
  ...CANCERS.flatMap((ct) => [
    ...RWD_SPEC.cancers[ct].components.map((c) => ({
      id: c.id,
      code: c.code,
      domain: 'Drug',
      label: c.label,
    })),
    ...RWD_SPEC.cancers[ct].regimens.map((r) => ({
      id: r.conceptId,
      code: r.concept,
      domain: 'Regimen',
      label: r.label,
    })),
  ]),
];
const CONCEPT_BY_CODE = new Map(RWD_CONCEPTS.map((c) => [c.code, c]));
/** The concept id of a demo code; an unknown code is an error, never a silent 0. */
export function conceptId(code: string): number {
  const c = CONCEPT_BY_CODE.get(code);
  if (!c) throw new Error(`rwd: no concept for code ${code}`);
  return c.id;
}
export const conceptByCode = (code: string): RwdConcept | undefined => CONCEPT_BY_CODE.get(code);

export function regimen(cancer: Cancer, cls: string): RwdRegimen {
  const r = RWD_SPEC.cancers[cancer].regimens.find((x) => x.class === cls);
  if (!r) throw new Error(`rwd: no regimen ${cls} for ${cancer}`);
  return r;
}
