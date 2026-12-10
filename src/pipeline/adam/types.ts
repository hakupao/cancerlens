/** Types of the derivation specification (spec/adam.json, shape checked by spec/adam.schema.json). */
import type { Row, SdtmData, Value } from '../sdtm/types.ts';

export type { Row, SdtmData, Value };

export type Op = 'const' | 'copy' | 'lookup' | 'date' | 'day' | 'param' | `derive:${string}`;

/** Where a value comes from: an SDTM variable, or an ADaM variable (same record, or ADSL). */
export type Ref = { domain: string; variable: string } | { dataset: string; variable: string };
export type Params = Record<string, unknown>;

/** The rule applies only when a variable of the same record has one of these values. */
export interface When {
  variable: string;
  in: (string | null)[];
}

export interface Override {
  op?: Op;
  source?: Ref[];
  params?: Params;
}

export interface Rule {
  dataset: string;
  variable: string;
  label: string;
  type: 'Char' | 'Num';
  core: 'Req' | 'Cond' | 'Perm';
  op: Op;
  source: Ref[];
  params?: Params;
  when?: When;
  byKind?: Record<string, Override>;
  rule: string | null;
  description: string;
}

export interface Parameter {
  PARAMCD: string;
  PARAM: string;
  PARAMN: number;
  kind: string;
  records: string;
}

export interface DatasetSpec {
  dataset: string;
  label: string;
  class: string;
  structure: string;
  records: { builder: string; description: string; source: Ref[]; params?: Params };
  parameters?: Parameter[];
  keys: string[];
  sortBy: string[];
}

export interface Lookup {
  description: string;
  map: Record<string, string | number | null>;
}

export interface AdamSpec {
  title: string;
  standard: string;
  specVersion: number;
  source: string;
  notes: string[];
  constants: { DCUTDT: string; description: string };
  dates: string;
  schedule: {
    description: string;
    firstDays: number[];
    thenEvery: number;
    window: number;
    unscheduled: number;
  };
  /** Cut-offs of the data-maturity replay (the last is constants.DCUTDT). */
  replay: { description: string; cutoffs: string[] };
  ops: Record<string, string>;
  lookups: Record<string, Lookup>;
  datasets: DatasetSpec[];
  rules: Rule[];
}

export interface AdamData {
  meta: {
    STUDYID: string;
    standard: string;
    specVersion: number;
    sdtmSpecVersion: number;
    DCUTDT: string;
    dates: string;
    datasets: string[];
  };
  datasets: Record<string, Row[]>;
}

/** One subject's SDTM records by domain, plus a per-subject cache for derived results. */
export interface Subject {
  USUBJID: string;
  rows: (domain: string) => Row[];
  cache: Map<string, unknown>;
}

export interface AdamRecord {
  /** Which kind of record this is (byKind overrides: OVR / BOR / CBOR, PFS / OS / DOR, ...). */
  kind: string;
  /** The SDTM domain of `src` when the record is one SDTM row (AE, RS), else null. */
  base: string | null;
  src: Row;
  subject: Subject;
}

export interface Engine {
  spec: AdamSpec;
  sdtm: SdtmData;
  subjects: Subject[];
  adsl: Map<string, Row>;
  datasets: Record<string, Row[]>;
  dcutdt: number;
}
