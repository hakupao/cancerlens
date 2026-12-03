/**
 * The specifications as the pipeline page shows them and exports them. The objects are the ones
 * the engines execute: `SDTM_SPEC` is what `toSdtm` maps with, `ADAM_SPEC` what `toAdam` derives
 * with (both imported from their engine modules, never copied). `CDASH_META` is not executed: it
 * describes the forms the generator fills (`src/pipeline/meta.ts`; the generation path does not
 * read it), and `scripts/tests/cdash-meta.test.ts` checks it against the generated data. Every cell is text taken from them; nothing here is translated, invented
 * or computed beyond joining. Structured values (params, per-form or per-kind overrides,
 * conditions) are written as compact JSON, exactly as in the file.
 *
 * Pure: no DOM. The page imports it with the page; the workbook (`workbook.ts`) is built from it.
 */
import { ADAM_SPEC } from '../../pipeline/adam/index.ts';
import type { AdamSpec, Rule as AdamRule } from '../../pipeline/adam/types.ts';
import { CDASH_META, type CdashMeta } from '../../pipeline/meta.ts';
import { SDTM_SPEC } from '../../pipeline/sdtm/index.ts';
import type { Rule as SdtmRule, SdtmSpec, Source } from '../../pipeline/sdtm/types.ts';
import type { LayerId } from './address.ts';

/** The CDASH form metadata with the title and source its file also has. */
type CdashSpec = CdashMeta & { title: string; source: string };

/** The three specifications, by layer: for SDTM and ADaM the very objects the engines run, for
 * CDASH the checked description of the forms (a type is added, the objects are the same). */
export const SPECS: { cdash: CdashSpec; sdtm: SdtmSpec; adam: AdamSpec } = {
  cdash: CDASH_META as CdashSpec,
  sdtm: SDTM_SPEC,
  adam: ADAM_SPEC,
};

/** The variable-level columns of each layer, in order. Headers are translated on the page; the
 * workbook uses `HEADERS`. */
export const COLUMNS = {
  cdash: ['field', 'label', 'type'],
  sdtm: [
    'variable',
    'label',
    'type',
    'core',
    'op',
    'source',
    'params',
    'byForm',
    'ct',
    'ctWhere',
    'rule',
    'description',
  ],
  adam: [
    'variable',
    'label',
    'type',
    'core',
    'op',
    'source',
    'params',
    'when',
    'byKind',
    'rule',
    'description',
  ],
} as const satisfies Record<LayerId, readonly string[]>;
export type ColumnKey = (typeof COLUMNS)[LayerId][number];

export const json = (v: unknown) => (v === undefined ? '' : JSON.stringify(v));

/** A CDASH source: `F12.EXSTDAT`, `F16/F17.DSSTDAT`, a field of the record's own form, or an
 * SDTM variable of the same record. */
export function sdtmSource(s: Source | undefined): string {
  if (!s) return '';
  if ('variable' in s) return s.variable;
  const form = Array.isArray(s.form) ? s.form.join('/') : s.form;
  return form ? `${form}.${s.field}` : s.field;
}

/** ADaM sources: `DM.SEX`, `ADSL.TRT01P`, joined with commas. */
export const adamSource = (refs: AdamRule['source']): string =>
  refs.map((r) => `${'domain' in r ? r.domain : r.dataset}.${r.variable}`).join(', ');

/** Codelist codes with their names from the specification: `C66731 (Sex)`. */
export const ctCell = (ct: string[] | null): string =>
  (ct ?? []).map((c) => (SPECS.sdtm.ct[c] ? `${c} (${SPECS.sdtm.ct[c]!.name})` : c)).join(', ');

export const sdtmRow = (r: SdtmRule): string[] => [
  r.variable,
  r.label,
  r.type,
  r.core,
  r.op,
  sdtmSource(r.source),
  json(r.params),
  json(r.byForm),
  ctCell(r.ct),
  json(r.ctWhere),
  r.rule ?? '',
  r.description,
];

export const adamRow = (r: AdamRule): string[] => [
  r.variable,
  r.label,
  r.type,
  r.core,
  r.op,
  adamSource(r.source),
  json(r.params),
  json(r.when),
  json(r.byKind),
  r.rule ?? '',
  r.description,
];

/** One dataset of a layer: CDASH form, SDTM domain or ADaM dataset. */
export interface SpecDataset {
  id: string;
  label: string;
  /** Facts about the dataset as a whole: [column key, text]. */
  about: [string, string][];
  /** Variable rows, cells in `COLUMNS[layer]` order. */
  rows: string[][];
}

/** The datasets of a layer, in the specification's order, with their variable rows. */
export function specDatasets(layer: LayerId): SpecDataset[] {
  if (layer === 'cdash')
    return SPECS.cdash.forms.map((f) => ({
      id: f.form,
      label: f.name,
      about: [['byVisit', f.byVisit ? 'Y' : 'N']],
      rows: f.fields.map((x) => [x.name, x.label, x.type]),
    }));
  if (layer === 'sdtm')
    return SPECS.sdtm.domains.map((d) => ({
      id: d.domain,
      label: d.label,
      about: [
        ['class', d.class],
        ['structure', d.structure],
        ['keys', d.keys.join(', ')],
        ['records', json(d.records)],
      ],
      rows: SPECS.sdtm.rules.filter((r) => r.domain === d.domain).map(sdtmRow),
    }));
  return SPECS.adam.datasets.map((d) => ({
    id: d.dataset,
    label: d.label,
    about: [
      ['class', d.class],
      ['structure', d.structure],
      ['keys', d.keys.join(', ')],
      ['records', d.records.description],
      ['parameters', (d.parameters ?? []).map((p) => `${p.PARAMCD} (${p.PARAM})`).join(', ')],
    ],
    rows: SPECS.adam.rules.filter((r) => r.dataset === d.dataset).map(adamRow),
  }));
}

/** Rows whose cells contain `text` (any case; plain substring, no pattern). */
export function searchRows(rows: string[][], text: string): string[][] {
  const q = text.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((r) => r.some((c) => c.toLowerCase().includes(q)));
}
