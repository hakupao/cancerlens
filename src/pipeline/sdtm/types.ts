/** Types of the mapping specification (spec/sdtm.json, shape checked by spec/sdtm.schema.json). */

export type Value = string | number | null;
export type Row = Record<string, Value>;

/** The CDASH input: the generator's output, or a hand-written fragment of the same shape. */
export interface CdashInput {
  meta: {
    STUDYID: string;
    DCUTDT: string;
    seed?: number;
    generatorVersion?: number;
    sites: readonly { SITEID: string; COUNTRY: string }[];
  };
  forms: Readonly<Record<string, readonly Row[]>>;
}

export type Op =
  | 'const'
  | 'copy'
  | 'usubjid'
  | 'ct_map'
  | 'dtc'
  | 'dy'
  | 'epoch'
  | 'visitnum'
  | 'num'
  | 'seq'
  | `derive:${string}`;

export type Source = { form?: string | string[]; field: string } | { variable: string };
export type Params = Record<string, unknown>;
export type Where = Record<string, string | null>;

export interface Rule {
  domain: string;
  variable: string;
  label: string;
  type: 'Char' | 'Num';
  core: 'Req' | 'Exp' | 'Perm';
  op: Op;
  source?: Source;
  params?: Params;
  byForm?: Record<string, { op?: Op; source?: Source; params?: Params }>;
  ct: string[] | null;
  ctWhere?: Where;
  rule: string | null;
  description: string;
}

export type Records =
  | { kind: 'subject'; form: string }
  | { kind: 'rows'; forms: { form: string; where?: Where; why?: string }[] }
  | { kind: 'visits'; skip: Skip[]; missed?: MissedVisits }
  | { kind: 'static'; rows: Row[] }
  | { kind: 'pivot'; form: string; qualifiers: { QNAM: string; QLABEL: string; field: string }[] };

/** Planned visits that did not happen, recognised from the gaps in a numbered visit series. */
export interface MissedVisits {
  form: string;
  prefix: string;
  suffix: string;
  schedule: { from: number; to?: number; step: number }[];
  why: string;
}

export interface Skip {
  form: string;
  where: Where;
  why: string;
}

export interface DomainSpec {
  domain: string;
  label: string;
  class: string;
  structure: string;
  records: Records;
  keys: string[];
  order?: string[];
}

export interface Lookup {
  description: string;
  codelist?: string;
  columns?: string[];
  map: Record<string, string | null | Record<string, string>>;
}

export interface FieldRef {
  form: string;
  field: string;
}

export interface SdtmSpec {
  title: string;
  standard: string;
  specVersion: number;
  source: string;
  notes: string[];
  reference: {
    description: string;
    consent: FieldRef;
    randomization: FieldRef;
    exposureStart: FieldRef;
    exposureEnd: FieldRef;
    lastContactSkip: Skip[];
  };
  ops: Record<string, string>;
  visits: {
    description: string;
    exact: Record<string, number>;
    patterns: { prefix: string; suffix: string; base: number }[];
  };
  lookups: Record<string, Lookup>;
  ct: Record<
    string,
    {
      name: string;
      sponsor: boolean;
      values: string[];
      note?: string;
      version?: string;
      retired?: string;
    }
  >;
  panel: {
    name: string;
    description: string;
    genes: {
      symbol: string;
      test: 'SNV' | 'SHRTVAR' | 'CPNUMAMP';
      uniprot: string;
      length: number;
      residues: Record<string, string>;
    }[];
  };
  unmapped: { form: string; field: string; why: string }[];
  domains: DomainSpec[];
  rules: Rule[];
}

export interface SdtmData {
  meta: {
    STUDYID: string;
    standard: string;
    specVersion: number;
    cdash: { seed: number | null; generatorVersion: number | null };
    DCUTDT: string;
    domains: string[];
  };
  domains: Record<string, Row[]>;
}
