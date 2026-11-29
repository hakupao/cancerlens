/**
 * Column metadata of the data table, generated from the specifications: for every table of the
 * three layers and every column, its name, label, type, Core, layer and table, how it is drawn,
 * its controlled terminology and whether the field registry lists it. Pure: the specifications
 * and the data are passed in, nothing is read from anywhere else.
 *
 * Render kinds (one rule per layer, so every column gets exactly one):
 * - `subject`: the subject key (USUBJID; on CDASH forms SITEID and SUBJID). Pinned on the left.
 * - `category` / `ordinal` / `flag`: from the registry kind (ADaM); SDTM `--FL` variables with
 *   the No Yes codelist are flags, other SDTM variables with a codelist are categories.
 * - `date`: ADaM `*DT` numbers (days since 1970-01-01, shown as ISO dates), SDTM `--DTC` and CDASH
 *   `Date` fields (text as stored).
 * - `quantity`: a registered ADaM `number` other than a study day; an SDTM number with a unit
 *   variable beside it that holds one unit (AGE / AGEU, TRSTRESN / TRSTRESU). Only quantities
 *   get length bars and group means.
 * - `code`: every other number (sequence and visit numbers, study days, numeric codes such as
 *   TRT01PN, AGEGR1N, PARAMN, AVISITN, CNSR is a registered category and stays one).
 * - `text`: every other character variable.
 *
 * Joined columns: every record-level ADaM table (ADTTE, ADRS, ADTR, ADAE) can show the registered
 * ADSL fields (all but USUBJID) joined by USUBJID (docs/data-spec.md §5.0). Their metadata is the
 * ADSL column's, so they are drawn as in ADSL, with `name` set to the field id (`ADSL.SEX`), which
 * no column of the table itself can have, and `table` set to the table they are shown on.
 */
import { ARM_CODE_FIELDS, hasFixedColours } from '../charts/tokens.ts';

import type { LayerId } from './layers.ts';
export { DEFAULT_TABLE, LAYER_IDS, type LayerId } from './layers.ts';
export type RenderKind =
  'subject' | 'category' | 'ordinal' | 'flag' | 'date' | 'quantity' | 'code' | 'text';
export type Value = string | number | null;
export type Row = Record<string, Value>;

export interface Codelist {
  id: string;
  name: string;
  values: Value[];
  sponsor: boolean;
}

export interface ColumnMeta {
  /** `<TABLE>.<NAME>`: `ADSL.TRT01P`, `DM.ARM`, `F08.ARMCD` (a joined column: its ADSL id). */
  id: string;
  layer: LayerId;
  table: string;
  name: string;
  label: string;
  type: 'Char' | 'Num' | 'Date';
  /** Req / Exp / Perm (SDTM, ADaM; this study's Core where it departs); null on CDASH forms. */
  core: string | null;
  render: RenderKind;
  /** How a date is stored: whole days (ADaM), ISO 8601 text (SDTM), CRF text (CDASH). */
  dateStorage: 'days' | 'iso' | 'crf' | null;
  /** Controlled terminology (SDTM codelists of the mapping rule). */
  codelists: Codelist[];
  /** The registry field id (ADaM), or null when the variable is not registered. */
  registered: string | null;
  /** Registry kind, when registered. */
  kind: string | null;
  /** Allowed values in display order, from the registry (null: none listed). */
  values: Value[] | null;
  /** A registered flag that writes "no" as null (DTHFL, TRTEMFL): null is its "no", so it has
   * no missing value (docs/request-protocol.md §1.3). */
  nullIsNo: boolean;
  /** Values have fixed colours (arms and the categories of the colour map). */
  coloured: boolean;
  /** Arm codes of this column, to the arm they stand for (DM.ARMCD, F08.ARMCD). */
  armCodes: Record<string, string> | null;
  /** The specification's one-sentence description of the rule, or null. */
  rule: string | null;
  /** The data-spec rule group or derivation op (`M-DTC`, `derive:timeToEvent`). */
  op: string | null;
  /** A column joined from ADSL: the ADSL variable (`SEX`); null for a table's own column. */
  joined: string | null;
}

export interface TableMeta {
  layer: LayerId;
  /** `ADSL`, `DM`, `F01`. */
  table: string;
  /** Dataset label (`Subject-Level Analysis Dataset`) or form name. */
  label: string;
  /** What a row is, as the specification says. */
  structure: string;
  /** Key variables. */
  keys: string[];
  /** Columns in display order: the subject key first, then the dataset's own order. */
  columns: ColumnMeta[];
  /** The subject key columns (pinned). */
  subjectKey: string[];
  /** Forms only: collected per visit. */
  byVisit: boolean;
  /** The columns that can be joined from ADSL, in registry order (none on ADSL, SDTM, CDASH). */
  joinable: ColumnMeta[];
}

/** The parts of the specifications this module reads. */
export interface ColumnSpecs {
  cdash: {
    forms: {
      form: string;
      name: string;
      byVisit: boolean;
      fields: { name: string; label: string; type: 'Char' | 'Num' | 'Date' }[];
    }[];
  };
  sdtmig: {
    domainOrder: string[];
    variables: { domain: string; variable: string; label: string; type: string; core: string }[];
  };
  adamMeta: {
    datasetOrder: string[];
    variables: {
      dataset: string;
      variable: string;
      label: string;
      type: string;
      core: string;
      studyCore?: string;
    }[];
  };
  sdtm: {
    domains: {
      domain: string;
      label: string;
      structure: string;
      keys?: string[];
      records?: { skip?: { form: string; where: Record<string, Value> }[] };
    }[];
    rules: {
      domain: string;
      variable: string;
      op: string;
      rule?: string | null;
      ct?: string[] | null;
      description?: string;
    }[];
    ct: Record<string, { name: string; sponsor?: boolean; values?: Value[] }>;
    lookups: Record<string, { map?: Record<string, string> }>;
  };
  adam: {
    datasets: { dataset: string; label: string; structure: string; keys?: string[] }[];
    rules: {
      dataset: string;
      variable: string;
      op: string;
      rule?: string | null;
      description?: string;
    }[];
  };
  registry: {
    fields: {
      id: string;
      dataset: string;
      variable: string;
      kind: string;
      values?: Value[];
      no?: 'N' | null;
    }[];
  };
}

/** The tables of the data, by layer and name. */
export interface LayerData {
  cdash: Record<string, Row[]>;
  sdtm: Record<string, Row[]>;
  adam: Record<string, Row[]>;
}

const NO_YES = 'C66742';
/** SDTM numbers that carry a unit variable beside them, in one unit: quantities. EX.EXDOSE is
 * not one: its unit changes with the drug (mg/kg, mg/m2), so a common scale or mean would be
 * meaningless; it is a code. */
export const SDTM_UNIT: Record<string, string> = { AGE: 'AGEU', TRSTRESN: 'TRSTRESU' };

/** Columns of a table in the data's own order (every row has the same keys). */
const dataColumns = (rows: Row[] | undefined): string[] => (rows?.[0] ? Object.keys(rows[0]) : []);

/** Subject key first, then the rest in dataset order. */
function pinFirst(columns: ColumnMeta[], key: string[]): ColumnMeta[] {
  const pinned = key.map((k) => columns.find((c) => c.name === k)).filter((c) => c !== undefined);
  return [...pinned, ...columns.filter((c) => !key.includes(c.name))];
}

export class MetadataError extends Error {}

export function buildTables(specs: ColumnSpecs, data: LayerData): TableMeta[] {
  const out: TableMeta[] = [];
  const missing = (what: string) => {
    throw new MetadataError(`no metadata for ${what}`);
  };

  // CDASH
  for (const f of specs.cdash.forms) {
    const names = dataColumns(data.cdash[f.form]);
    const columns = names.map((n): ColumnMeta => {
      const x = f.fields.find((y) => y.name === n) ?? missing(`${f.form}.${n}`);
      const id = `${f.form}.${n}`;
      const subject = n === 'SITEID' || n === 'SUBJID';
      return {
        id,
        layer: 'cdash',
        table: f.form,
        name: n,
        label: x.label,
        type: x.type,
        core: null,
        render: subject
          ? 'subject'
          : x.type === 'Date'
            ? 'date'
            : x.type === 'Num'
              ? 'code'
              : 'text',
        dateStorage: x.type === 'Date' ? 'crf' : null,
        codelists: [],
        registered: null,
        kind: null,
        values: null,
        nullIsNo: false,
        coloured: hasFixedColours(id),
        armCodes: ARM_CODE_FIELDS.has(id) ? (specs.sdtm.lookups['arm']?.map ?? null) : null,
        rule: null,
        op: null,
        joined: null,
      };
    });
    const key = ['SITEID', 'SUBJID'];
    out.push({
      layer: 'cdash',
      table: f.form,
      label: f.name,
      structure: f.byVisit ? 'visit' : 'subject',
      keys: f.byVisit ? [...key, 'VISIT'] : key,
      columns: pinFirst(columns, key),
      subjectKey: key,
      byVisit: f.byVisit,
      joinable: [],
    });
  }

  // SDTM
  const igVar = new Map(specs.sdtmig.variables.map((v) => [`${v.domain}.${v.variable}`, v]));
  const sdtmRule = new Map(specs.sdtm.rules.map((r) => [`${r.domain}.${r.variable}`, r]));
  for (const domain of specs.sdtmig.domainOrder) {
    const d = specs.sdtm.domains.find((x) => x.domain === domain) ?? missing(domain);
    const names = dataColumns(data.sdtm[domain]);
    const columns = names.map((n): ColumnMeta => {
      const id = `${domain}.${n}`;
      const v = igVar.get(id) ?? missing(id);
      const r = sdtmRule.get(id);
      const codelists = (r?.ct ?? []).map((c) => ({
        id: c,
        name: specs.sdtm.ct[c]?.name ?? c,
        values: specs.sdtm.ct[c]?.values ?? [],
        sponsor: specs.sdtm.ct[c]?.sponsor ?? false,
      }));
      const num = v.type === 'Num';
      const render: RenderKind =
        n === 'USUBJID'
          ? 'subject'
          : num
            ? SDTM_UNIT[n] && names.includes(SDTM_UNIT[n]!)
              ? 'quantity'
              : 'code'
            : /DTC$/.test(n)
              ? 'date'
              : /FL$/.test(n) && codelists.some((c) => c.id === NO_YES)
                ? 'flag'
                : codelists.length
                  ? 'category'
                  : 'text';
      return {
        id,
        layer: 'sdtm',
        table: domain,
        name: n,
        label: v.label,
        type: num ? 'Num' : 'Char',
        core: v.core,
        render,
        dateStorage: render === 'date' ? 'iso' : null,
        codelists,
        registered: null,
        kind: null,
        values: null,
        nullIsNo: false,
        coloured: hasFixedColours(id),
        armCodes: ARM_CODE_FIELDS.has(id) ? (specs.sdtm.lookups['arm']?.map ?? null) : null,
        rule: r?.description ?? null,
        op: r?.rule ?? r?.op ?? null,
        joined: null,
      };
    });
    const key = names.includes('USUBJID') ? ['USUBJID'] : [];
    out.push({
      layer: 'sdtm',
      table: domain,
      label: d.label,
      structure: d.structure,
      keys: d.keys ?? [],
      columns: pinFirst(columns, key),
      subjectKey: key,
      byVisit: false,
      joinable: [],
    });
  }

  // ADaM
  const adamVar = new Map(specs.adamMeta.variables.map((v) => [`${v.dataset}.${v.variable}`, v]));
  const adamRule = new Map(specs.adam.rules.map((r) => [`${r.dataset}.${r.variable}`, r]));
  const registered = new Map(specs.registry.fields.map((f) => [f.id, f]));
  for (const ds of specs.adamMeta.datasetOrder) {
    const d = specs.adam.datasets.find((x) => x.dataset === ds) ?? missing(ds);
    const names = dataColumns(data.adam[ds]);
    const columns = names.map((n): ColumnMeta => {
      const id = `${ds}.${n}`;
      const v = adamVar.get(id) ?? missing(id);
      const r = adamRule.get(id);
      const f = registered.get(id) ?? null;
      const num = v.type === 'Num';
      const date = num && /DT$/.test(n);
      const render: RenderKind =
        n === 'USUBJID'
          ? 'subject'
          : date
            ? 'date'
            : f?.kind === 'number'
              ? /DY$/.test(n)
                ? 'code'
                : 'quantity'
              : f?.kind === 'category' || f?.kind === 'ordinal' || f?.kind === 'flag'
                ? f.kind
                : num
                  ? 'code'
                  : 'text';
      return {
        id,
        layer: 'adam',
        table: ds,
        name: n,
        label: v.label,
        type: num ? 'Num' : 'Char',
        core: v.studyCore ?? v.core,
        render,
        dateStorage: date ? 'days' : null,
        codelists: [],
        registered: f ? f.id : null,
        kind: f?.kind ?? null,
        values: f?.values ?? (f?.kind === 'flag' ? ['Y', 'N'] : null),
        nullIsNo: f?.kind === 'flag' && (f.no ?? null) === null,
        coloured: hasFixedColours(id),
        armCodes: null,
        rule: r?.description ?? null,
        op: r?.rule ?? r?.op ?? null,
        joined: null,
      };
    });
    out.push({
      layer: 'adam',
      table: ds,
      label: d.label,
      structure: d.structure,
      keys: d.keys ?? [],
      columns: pinFirst(columns, ['USUBJID']),
      subjectKey: ['USUBJID'],
      byVisit: false,
      joinable: [],
    });
  }

  // ADSL fields joined onto the record-level ADaM tables
  const adsl = out.find((t) => t.layer === 'adam' && t.table === 'ADSL') ?? missing('ADSL');
  const fromAdsl = specs.registry.fields
    .filter((f) => f.dataset === 'ADSL' && f.variable !== 'USUBJID')
    .map((f) => adsl.columns.find((c) => c.name === f.variable) ?? missing(f.id));
  for (const t of out)
    if (t.layer === 'adam' && t.table !== 'ADSL')
      t.joinable = fromAdsl.map((c) => ({ ...c, name: c.id, table: t.table, joined: c.name }));
  return out;
}
