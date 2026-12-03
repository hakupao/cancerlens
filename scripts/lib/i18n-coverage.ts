/**
 * Translation coverage, enumerated from the data rather than from the `t()` calls: every field of
 * the registry (spec/fields.json, through src/engine/fields.ts) needs a name (`fields.<id>`), and
 * every category value the charts label through `values.<field>.<value>` (src/ui/charts/labels.ts
 * `makeLabels`) needs a translation, in every language. The values are the registry's list plus
 * every value present in the published datasets. What is shown as stored on purpose is on an
 * explicit allow-list with its reason. A missing translation is reported, never filled here:
 * adding one changes what the site shows.
 */

/** The dictionary key of a field id or a value, as src/ui/charts/labels.ts `msgKey` writes it
 * (`ADSL.SEX` -> `ADSL_SEX`); a unit test keeps the two equal. */
export const msgKey = (s: string): string => s.replace(/\./g, '_');

export interface FieldLike {
  id: string;
  kind: 'category' | 'ordinal' | 'flag' | 'number' | 'date';
  values?: readonly unknown[];
  open?: boolean;
  dataset?: string;
  variable?: string;
}

export interface Missing {
  language: string;
  /** `fields` (a field's name) or `values.<field id>` (that field's category values). */
  family: string;
  key: string;
}

export interface CoverageResult {
  inspected: { languages: number; fields: number; valueFields: number; values: number };
  /** Field ids whose values are shown as stored on purpose, with the reason (from the allow-list). */
  allowed: { id: string; reason: string }[];
  missing: Missing[];
}

/**
 * Fields whose category values are shown as stored on purpose. Identifiers (a registry field with
 * `open: true`: USUBJID, SUBJID, SITEID) are allowed by that attribute, not listed here.
 */
export const SHOWN_AS_STORED: Readonly<Record<string, string>> = {
  // a CTCAE grade is the number itself in every language ("3"); the field name says "grade"
  'ADAE.ATOXGRN': 'CTCAE grade, a number in every language',
  'DERIVED.AEWORST': 'worst CTCAE grade, a number in every language',
};

type Dict = Record<string, unknown>;
const table = (d: Dict, ns: string) => (d[ns] ?? null) as Record<string, unknown> | null;

export function i18nCoverage(
  dicts: Readonly<Record<string, Dict>>,
  fields: readonly FieldLike[],
  datasets: Readonly<Record<string, readonly Record<string, unknown>[]>>,
  shownAsStored: Readonly<Record<string, string>> = SHOWN_AS_STORED,
): CoverageResult {
  const missing: Missing[] = [];
  const allowed: { id: string; reason: string }[] = [];
  let valueFields = 0;
  let values = 0;
  const langs = Object.keys(dicts);
  for (const l of langs) {
    // a namespace that is not there at all is one finding, not silence
    for (const ns of ['fields', 'values', 'chart'])
      if (!table(dicts[l]!, ns)) missing.push({ language: l, family: ns, key: '(namespace)' });
    // a flag's Y / N falls back to chart.yes / chart.no (labels.ts)
    for (const k of ['yes', 'no'])
      if (typeof table(dicts[l]!, 'chart')?.[k] !== 'string')
        missing.push({ language: l, family: 'chart', key: k });
  }
  for (const f of fields) {
    for (const l of langs)
      if (typeof table(dicts[l]!, 'fields')?.[msgKey(f.id)] !== 'string')
        missing.push({ language: l, family: 'fields', key: f.id });
    if (f.kind !== 'category' && f.kind !== 'ordinal' && f.kind !== 'flag') continue;
    if (f.open) {
      allowed.push({ id: f.id, reason: 'identifier (open: true in spec/fields.json)' });
      continue;
    }
    if (f.id in shownAsStored) {
      allowed.push({ id: f.id, reason: shownAsStored[f.id]! });
      continue;
    }
    const seen = new Set<string>((f.values ?? []).map(String));
    if (f.dataset && f.variable)
      for (const r of datasets[f.dataset] ?? []) {
        const v = r[f.variable];
        if (v !== null && v !== undefined && v !== '') seen.add(String(v));
      }
    valueFields += 1;
    for (const v of seen) {
      if (f.kind === 'flag' && (v === 'Y' || v === 'N')) continue;
      values += 1;
      for (const l of langs) {
        const own = table(dicts[l]!, 'values')?.[msgKey(f.id)] as
          Record<string, unknown> | undefined;
        if (typeof own?.[msgKey(v)] !== 'string')
          missing.push({ language: l, family: `values.${f.id}`, key: v });
      }
    }
  }
  return {
    inspected: { languages: langs.length, fields: fields.length, valueFields, values },
    allowed,
    missing,
  };
}

/** Missing entries counted by family and language: `{ "values.ADSL.COUNTRY": { ja: 10, ... } }`. */
export function countByFamily(missing: readonly Missing[]): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const m of missing) {
    const row = (out[m.family] ??= {});
    row[m.language] = (row[m.language] ?? 0) + 1;
  }
  return out;
}
