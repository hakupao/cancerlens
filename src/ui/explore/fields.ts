/**
 * The fields of the condition builder, from the field registry (spec/fields.json). `label` is the
 * field's ADaM label (a trailing " (N)", the mark of a numeric version, left out; a derived field
 * the registry's label) and `variable` its name, `Age (AGE)`: the second line of the field list
 * and the fallback when the dictionary has no name. The pages show a field and its categorical
 * values by their names in the reader's language (`fields.*`, `values.*` of src/i18n/*.json,
 * `components/useFieldNames.ts`, Step 21 U1); the values stored and sent to the engine stay the
 * codes the data writes.
 */
import { FIELDS, type Kind, type Value } from '../../engine/fields.ts';
import { ADAM_META } from '../../pipeline/meta.ts';

export interface PickField {
  id: string;
  /** The dataset of the variable (`ADSL`, `ADAE`, ...), or `DERIVED`. */
  dataset: string;
  /** The record-level dataset whose `exists` the field must be in, or null (subject level). */
  table: string | null;
  variable: string;
  label: string;
  kind: Kind;
  /** category / ordinal with a closed list: the values in display order. */
  values: readonly Value[] | null;
  /** An open category (identifiers): any string. */
  open: boolean;
  unit: string | null;
  /** flag: how "no" is written. */
  no: 'N' | null;
}

const SUBJECTS = FIELDS.subjects.dataset;
const LABELS = new Map(
  ADAM_META.variables.map((v) => [`${v.dataset}.${v.variable}`, v.label.replace(/ \(N\)$/, '')]),
);

export const PICK_FIELDS: readonly PickField[] = [
  ...FIELDS.fields.map((f): PickField => ({
    id: f.id,
    dataset: f.dataset,
    table: f.dataset === SUBJECTS ? null : f.dataset,
    variable: f.variable,
    label: LABELS.get(f.id) ?? f.variable,
    kind: f.kind,
    values: f.values ?? null,
    open: f.open === true,
    unit: f.unit ?? null,
    no: f.kind === 'flag' ? (f.no ?? null) : null,
  })),
  ...FIELDS.derived.map((f): PickField => ({
    id: f.id,
    dataset: 'DERIVED',
    table: null,
    variable: f.id.slice(f.id.indexOf('.') + 1),
    label: f.label,
    kind: f.kind,
    values: f.values ?? null,
    open: false,
    unit: f.unit ?? null,
    no: f.kind === 'flag' ? (f.no ?? null) : null,
  })),
];

const BY_ID = new Map(PICK_FIELDS.map((f) => [f.id, f]));
export const pickField = (id: string): PickField | null => BY_ID.get(id) ?? null;

/**
 * "Common" fields, first in the picker: the minimum of the explore page in docs/data-spec.md
 * (V17): the ADSL variables of Table 1 (V2) and of the subgroup forest plot (V5), the planned
 * arm, the population flags and death, and the five derived fields. The primary tumour's side
 * and site come right after ECOG, side first, so both are in the list's first screen (U4).
 */
export const COMMON_IDS: readonly string[] = [
  // V2
  'AGE',
  'AGEGR1',
  'SEX',
  'RACE',
  'ETHNIC',
  'REGION1',
  'ECOGBL',
  'PRIMSIDE',
  'PRIMSITE',
  'RASSTAT',
  'BRAFSTAT',
  'STAGEDX',
  'SYNMETFL',
  'LIVMETFL',
  'METORGGR',
  'PRADJFL',
  'CHEMOBB',
  'BIOLOGIC',
  'BSLD',
  // V5 (the rest of it)
  'BIOLCAT',
  // V17
  'TRT01P',
  'ITTFL',
  'SAFFL',
  'DTHFL',
]
  .map((v) => `${SUBJECTS}.${v}`)
  .concat(['BOR', 'CBOR', 'AEWORST', 'PFSEVFL', 'OSEVFL'].map((v) => `DERIVED.${v}`));

/** The datasets whose records `exists` can ask about. */
export const RECORD_DATASETS: readonly string[] = FIELDS.datasets.filter((d) => d !== SUBJECTS);

export interface FieldSection {
  /** `common`, a dataset name, or `DERIVED`. */
  id: string;
  fields: PickField[];
}

/** The picker's sections. Outside `exists`: common, the subject dataset, the derived fields.
 * Inside an `exists` of a dataset: that dataset's fields only. */
export function fieldSections(scope: string | null): FieldSection[] {
  if (scope !== null) return [{ id: scope, fields: PICK_FIELDS.filter((f) => f.table === scope) }];
  return [
    { id: 'common', fields: COMMON_IDS.map((id) => BY_ID.get(id)!).filter(Boolean) },
    { id: SUBJECTS, fields: PICK_FIELDS.filter((f) => f.dataset === SUBJECTS) },
    { id: 'DERIVED', fields: PICK_FIELDS.filter((f) => f.dataset === 'DERIVED') },
  ];
}

/** Sections whose fields match a search (label or variable name, any case); empty sections
 * are left out. */
export function searchFields(sections: FieldSection[], query: string): FieldSection[] {
  const q = query.trim().toLowerCase();
  if (!q) return sections;
  return sections
    .map((s) => ({
      ...s,
      fields: s.fields.filter(
        (f) => f.label.toLowerCase().includes(q) || f.variable.toLowerCase().includes(q),
      ),
    }))
    .filter((s) => s.fields.length > 0);
}
