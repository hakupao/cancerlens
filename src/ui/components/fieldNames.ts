/**
 * Field and value names from a dictionary tree with `fields` and `values` (pure): the trial's
 * (`useFieldNames`, the `fields` / `values` namespaces) or the cohort's (`rwd/fields.ts`, its
 * `rwd.fields` / `rwd.values`). Free of any namespace, so a page that imports it names only the
 * dictionaries it passes.
 */
type Tree = Record<string, unknown>;
/** Message keys cannot contain '.', which next-intl uses for nesting (as in charts/labels.ts). */
const key = (s: string) => s.replace(/\./g, '_');

export interface FieldNames {
  /** The field's name (`ADSL.AGE` -> "Age"; without a unit in brackets when the dictionary has
   * a running-text form), or null. */
  field: (id: string) => string | null;
  /** The same with its unit, as a column heading or an axis ("Age (years)"), or null. */
  heading: (id: string) => string | null;
  /** The name of a categorical value of the field (`ADSL.SEX`, `F` -> "Female"), or null. */
  value: (id: string, v: unknown) => string | null;
}

export function fieldNames(messages: Tree): FieldNames {
  const fields = (messages['fields'] ?? {}) as Tree;
  const values = (messages['values'] ?? {}) as Tree;
  return {
    field: (id) => {
      const k = key(id);
      const v = fields[`${k}__text`] ?? fields[k];
      return typeof v === 'string' ? v : null;
    },
    heading: (id) => {
      const v = fields[key(id)];
      return typeof v === 'string' ? v : null;
    },
    value: (id, v) => {
      if (v === null || v === undefined) return null;
      const table = values[key(id)];
      const name = table && typeof table === 'object' ? (table as Tree)[key(String(v))] : undefined;
      return typeof name === 'string' ? name : null;
    },
  };
}

/** The message key of each unit of the field registry (spec/fields.json). */
const UNIT_KEYS: Record<string, string> = {
  years: 'years',
  days: 'days',
  'organ sites': 'organSites',
  mm: 'mm',
  '%': 'percent',
};
/** A unit of the registry in the language shown (`builder.unitNames`, read through the
 * `builder` namespace's `t`); a unit without a name there is shown as written. Used by the
 * Charts page's builder and the Explore page's range inputs. */
export function unitName(unit: string, t: (key: string) => string): string {
  const k = UNIT_KEYS[unit];
  return k ? t(`unitNames.${k}`) : unit;
}
