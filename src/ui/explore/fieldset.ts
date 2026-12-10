/**
 * The fields a condition builder offers, from a field registry: the trial's (spec/fields.json,
 * `fields.ts`) or the cohort's (spec/rwd-fields.json, `rwd/fields.ts`). Pure, and free of either
 * registry, so a page loads only its own: the trial's pages never the cohort's fields, the
 * cohort's never the trial's (field ids such as `ADSL.AGE` exist in both with other meanings,
 * so nothing here is keyed by id across registries).
 */
import type { Kind, Registry, Value } from '../../engine/fields.ts';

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

export interface FieldSection {
  /** `common`, a dataset name, or `DERIVED`. */
  id: string;
  fields: PickField[];
}

/** A field by its id, in one registry. */
export type FieldLookup = (id: string) => PickField | null;

/** One registry's fields as a builder offers them. */
export interface FieldSet {
  /** Every field, subject level first (the registry's order), then the derived ones. */
  all: readonly PickField[];
  pick: FieldLookup;
  /** The picker's sections. Outside `exists`: common, the subject dataset, the derived fields
   * (when the registry has any). Inside an `exists` of a dataset: that dataset's fields only. */
  sections: (scope: string | null) => FieldSection[];
  /** The datasets whose records `exists` can ask about (none: the builder offers no `exists`). */
  recordDatasets: readonly string[];
}

/** A registry's field set. `labelOf` gives a variable's label (`<DATASET>.<VARIABLE>`; a trailing
 * " (N)" is left out); `common` the ids of the "Common" section, in order. */
export function makeFieldSet(
  registry: Registry,
  labelOf: (id: string) => string | undefined,
  common: readonly string[],
): FieldSet {
  const subjects = registry.subjects.dataset;
  const all: PickField[] = [
    ...registry.fields.map((f): PickField => ({
      id: f.id,
      dataset: f.dataset,
      table: f.dataset === subjects ? null : f.dataset,
      variable: f.variable,
      label: labelOf(f.id)?.replace(/ \(N\)$/, '') ?? f.variable,
      kind: f.kind,
      values: f.values ?? null,
      open: f.open === true,
      unit: f.unit ?? null,
      no: f.kind === 'flag' ? (f.no ?? null) : null,
    })),
    ...registry.derived.map((f): PickField => ({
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
  const byId = new Map(all.map((f) => [f.id, f]));
  const commonFields = common.map((id) => byId.get(id)!).filter(Boolean);
  return {
    all,
    pick: (id) => byId.get(id) ?? null,
    sections: (scope) => {
      if (scope !== null) return [{ id: scope, fields: all.filter((f) => f.table === scope) }];
      const derived = all.filter((f) => f.dataset === 'DERIVED');
      return [
        { id: 'common', fields: commonFields },
        { id: subjects, fields: all.filter((f) => f.dataset === subjects) },
        ...(derived.length ? [{ id: 'DERIVED', fields: derived }] : []),
      ];
    },
    recordDatasets: registry.datasets.filter((d) => d !== subjects),
  };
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
