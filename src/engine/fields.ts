/** The field registry (spec/fields.json, shape checked by spec/fields.schema.json). */
import FIELDS_JSON from '../../spec/fields.json' with { type: 'json' };
import type { Value } from '../pipeline/adam/types.ts';

export type { Value };

export type Kind = 'category' | 'ordinal' | 'flag' | 'number' | 'date';

/** Where a values list (and its order) comes from. Exactly one of ct / lookup / parameters / study
 * (the trial's registry) or rwd / study (the cohort's, spec/rwd-fields.json). */
export interface ValuesSource {
  rwd?: 'cancers' | 'histology';
  ct?: string;
  lookup?: string;
  part?: 'keys' | 'values' | 'decod' | 'bodsys';
  parameters?: string;
  study?: string;
  asNumber?: boolean;
  omit?: Value[];
  extra?: Value[];
  note?: string;
}

interface Common {
  id: string;
  kind: Kind;
  /** category / ordinal: the allowed values in display order (absent for an open category). */
  values?: Value[];
  /** category only: any value of the right type is allowed (identifiers). */
  open?: boolean;
  source?: ValuesSource;
  /** flag only: how "no" is written, "N" or null. */
  no?: 'N' | null;
  /** number only. */
  unit?: string;
}

/** A variable of one dataset, named `<DATASET>.<VARIABLE>`. */
export interface FieldDef extends Common {
  dataset: string;
  variable: string;
}

/** A subject-level value computed from the records of one dataset. */
export interface DerivedDef extends Common {
  label: string;
  description: string;
  from: {
    dataset: string;
    /** A condition on that dataset's fields (the same grammar as a group condition). */
    where: unknown;
    variable: string;
    /** first: the first matching record in dataset order; max / min: by `values` order for an
     * ordinal, numerically otherwise. Null values are skipped; no value left -> missing. */
    reduce: 'first' | 'max' | 'min';
    /** Optional recoding of the value (keys are the value as text). */
    map?: Record<string, Value>;
  };
}

export interface Registry {
  subjects: { dataset: string; key: string };
  /** Population name -> a condition on subject-level fields. */
  populations: Record<string, unknown>;
  datasets: string[];
  fields: FieldDef[];
  derived: DerivedDef[];
  notRegistered: { variables: string[]; reason: string }[];
}

/** The committed registry (spec/fields.json). */
export const FIELDS = FIELDS_JSON as unknown as Registry;
