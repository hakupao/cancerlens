import type { AdamData } from '../adam/types.ts';
import type { CdashData } from '../generate/index.ts';
import type { Row, SdtmData, Value } from '../sdtm/types.ts';

export type { Row, Value };

/** The layer whose data a rule reads. CROSS compares two layers. */
export type Layer = 'CDASH' | 'SDTM' | 'ADaM' | 'CROSS';
export type Severity = 'ERROR' | 'WARNING' | 'INFO';

/** What the conformance check reads: the output of runPipeline(). A rule runs only when every
 * layer it needs is present, so a single layer can be checked on its own. */
export interface ConformanceInput {
  cdash?: CdashData;
  sdtm?: SdtmData;
  adam?: AdamData;
}

/** One finding. Every field is plain JSON (null when it does not apply). */
export interface Issue {
  rule: string;
  /** CDASH form (F01...), SDTM domain or ADaM dataset; null for a study-level finding. */
  dataset: string | null;
  usubjid: string | null;
  /** The record's key within the dataset (e.g. `AESEQ=3`, `PARAMCD=PFS`, `VISIT=...`). */
  key: string | null;
  variable: string | null;
  value: Value;
  message: string;
}

/** A finding as a check reports it; the runner adds the rule id. */
export type Finding = Omit<Issue, 'rule'>;

export interface RuleDef {
  /** CL-<layer letter><3 digits>: C = CDASH, S = SDTM, A = ADaM, X = across layers. */
  id: string;
  layer: Layer;
  severity: Severity;
  /** One sentence, English. */
  description: string;
  /** Reserved dictionary key for the translated description. */
  i18nKey: string;
  /** Where the rule comes from: data-spec sections and assertion ids, study-design sections. */
  basis: string[];
  /** The data-spec §5.5 assertions this rule implements (all or part of). */
  assertions: string[];
  /** Pure: reads the input, returns findings. Never throws on dirty data. */
  check: (input: Required<ConformanceInput>, ctx: Context) => Finding[];
  /** The layers the rule needs. */
  needs: ('cdash' | 'sdtm' | 'adam')[];
}

/** Shared, lazily built indexes; see context.ts. */
export interface Context {
  sdtmSubjects: () => SdtmSubject[];
  adamSubjects: () => AdamSubject[];
  cdashSubjects: () => CdashSubject[];
  /** Every non-empty SDTM date value (--DTC, AEENTPT, CMENTPT), read once for all rules. */
  sdtmDates: () => DateCell[];
  /** The same, for one subject. */
  sdtmDatesOf: (usubjid: string) => DateCell[];
  /** Every CRF date field (--DAT) of one subject, also the empty ones. */
  cdashDates: (s: CdashSubject) => DateCell[];
}

/** One date field of one record, with the days it stands for (null if not a full valid date). */
export interface DateCell {
  dataset: string;
  r: Row;
  k: string;
  v: Value;
  days: number | null;
}

export interface SdtmSubject {
  u: string;
  dm: Row;
  /** RANDOMIZED disposition date, in days. */
  rand: number | null;
  rows: (domain: string) => Row[];
}

export interface AdamSubject {
  u: string;
  adsl: Row;
  ds: (dataset: string) => Row[];
  sd: (domain: string) => Row[];
  param: (dataset: string, paramcd: string) => Row | undefined;
}

export interface CdashSubject {
  /** SITEID-SUBJID */
  key: string;
  /** The USUBJID the SDTM mapping gives this subject. */
  u: string;
  forms: Map<string, Row[]>;
  rows: (form: string) => Row[];
  rand: Row | null;
  randDate: number | null;
  doses: number[];
  firstDose: number | null;
  lastDose: number | null;
  death: number | null;
}

export interface RuleResult {
  id: string;
  layer: Layer;
  severity: Severity;
  description: string;
  /** false when a layer the rule needs was not given. */
  ran: boolean;
  issues: number;
  /** The rule itself failed on this input (a bug, reported as one ERROR issue). */
  crashed: boolean;
}

export interface ConformanceResult {
  rules: RuleResult[];
  issues: Issue[];
  totals: Record<Severity, number>;
}
