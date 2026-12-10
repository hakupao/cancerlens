/**
 * The fields of the condition builder, from the field registry (spec/fields.json). `label` is the
 * field's ADaM label (a trailing " (N)", the mark of a numeric version, left out; a derived field
 * the registry's label) and `variable` its name, `Age (AGE)`: the second line of the field list
 * and the fallback when the dictionary has no name. The pages show a field and its categorical
 * values by their names in the reader's language (`fields.*`, `values.*` of src/i18n/*.json,
 * `components/useFieldNames.ts`, Step 21 U1); the values stored and sent to the engine stay the
 * codes the data writes.
 */
import { FIELDS } from '../../engine/fields.ts';
import { ADAM_META } from '../../pipeline/meta.ts';
import { makeFieldSet, type FieldSection, type FieldSet, type PickField } from './fieldset.ts';

export { searchFields, type FieldSection, type FieldSet, type PickField } from './fieldset.ts';

const SUBJECTS = FIELDS.subjects.dataset;
const LABELS = new Map(ADAM_META.variables.map((v) => [`${v.dataset}.${v.variable}`, v.label]));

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

/** The trial's fields as the builders offer them (spec/fields.json). */
export const TRIAL_FIELD_SET: FieldSet = makeFieldSet(FIELDS, (id) => LABELS.get(id), COMMON_IDS);

export const PICK_FIELDS: readonly PickField[] = TRIAL_FIELD_SET.all;
export const pickField = TRIAL_FIELD_SET.pick;

/** The datasets whose records `exists` can ask about. */
export const RECORD_DATASETS: readonly string[] = TRIAL_FIELD_SET.recordDatasets;

/** The picker's sections. Outside `exists`: common, the subject dataset, the derived fields.
 * Inside an `exists` of a dataset: that dataset's fields only. */
export const fieldSections = (scope: string | null): FieldSection[] =>
  TRIAL_FIELD_SET.sections(scope);
