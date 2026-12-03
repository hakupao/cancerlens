/**
 * The xlsx workbook of the specifications: which sheets, which columns, which cells. The bytes
 * are written by `xlsx.ts`; this module only lays the cells out.
 */
import { refTables, type RefKind, type RefPart } from './refdata.ts';
import { adamRow, adamSource, COLUMNS, json, sdtmRow, SPECS } from './spec.ts';

/** English column headers of the workbook. */
export const HEADERS: Record<string, string> = {
  form: 'Form',
  formName: 'Form name',
  byVisit: 'By visit',
  field: 'Field',
  domain: 'Domain',
  dataset: 'Dataset',
  variable: 'Variable',
  label: 'Label',
  type: 'Type',
  core: 'Core',
  op: 'Operation',
  source: 'Source',
  params: 'Parameters',
  byForm: 'Per form',
  ct: 'Codelist',
  ctWhere: 'Codelist applies where',
  when: 'Applies when',
  byKind: 'Per record kind',
  rule: 'Data-spec rule',
  description: 'Description',
  class: 'Class',
  structure: 'Structure',
  keys: 'Keys',
  records: 'Records',
  sortBy: 'Sort order',
  recordSource: 'Record source',
  parameters: 'Parameters (PARAMCD)',
  codelist: 'Codelist',
  name: 'Name',
  sponsor: 'Sponsor extension',
  version: 'CT version',
  retired: 'Retired in',
  values: 'Values',
  note: 'Note',
  item: 'Item',
  value: 'Value',
  visit: 'Visit',
  visitnum: 'VISITNUM',
  key: 'Key',
  lookup: 'Lookup',
};

const PART: Record<RefPart, string> = { sdtm: 'SDTM', adam: 'ADaM' };
/** English names of the reference tables (the workbook's About sheet). */
const TITLE: Record<RefKind, string> = {
  ops: 'operations',
  lookup: 'lookup',
  ct: 'codelists',
  visits: 'visits',
  reference: 'reference dates',
  unmapped: 'unmapped fields',
  constants: 'constants',
  schedule: 'schedule',
};

export interface Sheet {
  name: string;
  /** Column widths in characters. */
  widths: number[];
  header: string[];
  rows: string[][];
}

const W: Record<string, number> = {
  description: 80,
  label: 36,
  params: 40,
  byForm: 40,
  byKind: 40,
  ctWhere: 24,
  when: 24,
  source: 28,
  ct: 28,
  structure: 40,
  records: 60,
  recordSource: 40,
  parameters: 50,
  values: 80,
  note: 60,
  value: 100,
  name: 32,
  formName: 32,
  sortBy: 28,
};
const sheet = (name: string, keys: string[], rows: string[][]): Sheet => ({
  name,
  widths: keys.map((k) => W[k] ?? 14),
  header: keys.map((k) => HEADERS[k] ?? k),
  rows,
});

/** The file name of the workbook: both specification versions. */
export const workbookName = (): string =>
  `cancerlens-spec-v${SPECS.sdtm.specVersion}-${SPECS.adam.specVersion}.xlsx`;

/**
 * The workbook: an About sheet, then one sheet per part of the specifications (CDASH fields;
 * SDTM domains, variables, operations, reference dates, visits, lookups, codelists and unmapped
 * fields; ADaM datasets, variables, operations, constants, schedule and lookups). Every cell
 * comes from `SPECS` (through `refTables` for the reference data); nothing depends on the date,
 * the language or the data.
 */
export function workbookSheets(): Sheet[] {
  const { cdash, sdtm, adam } = SPECS;
  const refs = [...refTables('sdtm'), ...refTables('adam')];
  const one = (part: RefPart, kind: RefKind, name: string) => {
    const t = refs.find((x) => x.part === part && x.kind === kind)!;
    return sheet(name, t.header, t.rows);
  };
  // the lookup tables of a part in one sheet: the lookup's name, then its rows
  const lookups = (part: RefPart, name: string) =>
    sheet(
      name,
      ['lookup', 'key', 'value', 'codelist'],
      refs
        .filter((t) => t.part === part && t.kind === 'lookup')
        .flatMap((t) =>
          t.rows.map((r) => [t.name!, r[0]!, r[1]!, t.header.includes('codelist') ? r[2]! : '']),
        ),
    );
  const about: string[][] = [
    ['CancerLens', 'Mapping and derivation specifications of a fictional trial. Synthetic data.'],
    ['CDASH forms', cdash.title],
    ['CDASH source', cdash.source],
    ['SDTM specification', sdtm.title],
    ['SDTM standard', sdtm.standard],
    ['SDTM specification version', String(sdtm.specVersion)],
    ['SDTM source', sdtm.source],
    ...sdtm.notes.map((n) => ['SDTM note', n]),
    ['ADaM specification', adam.title],
    ['ADaM standard', adam.standard],
    ['ADaM specification version', String(adam.specVersion)],
    ['ADaM source', adam.source],
    ...adam.notes.map((n) => ['ADaM note', n]),
    ...refs
      .map((t) => [`${PART[t.part]} ${TITLE[t.kind]}${t.name ? `: ${t.name}` : ''}`, t.description])
      .filter((r) => r[1] !== ''),
  ];
  return [
    sheet('About', ['item', 'value'], about),
    sheet(
      'CDASH fields',
      ['form', 'formName', 'byVisit', 'field', 'label', 'type'],
      cdash.forms.flatMap((f) =>
        f.fields.map((x) => [f.form, f.name, f.byVisit ? 'Y' : 'N', x.name, x.label, x.type]),
      ),
    ),
    sheet(
      'SDTM domains',
      ['domain', 'label', 'class', 'structure', 'keys', 'records'],
      sdtm.domains.map((d) => [
        d.domain,
        d.label,
        d.class,
        d.structure,
        d.keys.join(', '),
        json(d.records),
      ]),
    ),
    sheet(
      'SDTM variables',
      ['domain', ...COLUMNS.sdtm],
      sdtm.rules.map((r) => [r.domain, ...sdtmRow(r)]),
    ),
    one('sdtm', 'ops', 'SDTM operations'),
    one('sdtm', 'reference', 'SDTM reference dates'),
    one('sdtm', 'visits', 'SDTM visits'),
    lookups('sdtm', 'SDTM lookups'),
    one('sdtm', 'ct', 'SDTM codelists'),
    one('sdtm', 'unmapped', 'SDTM unmapped fields'),
    sheet(
      'ADaM datasets',
      [
        'dataset',
        'label',
        'class',
        'structure',
        'keys',
        'sortBy',
        'records',
        'recordSource',
        'parameters',
      ],
      adam.datasets.map((d) => [
        d.dataset,
        d.label,
        d.class,
        d.structure,
        d.keys.join(', '),
        d.sortBy.join(', '),
        d.records.description,
        adamSource(d.records.source),
        (d.parameters ?? []).map((p) => `${p.PARAMCD} (${p.PARAM})`).join(', '),
      ]),
    ),
    sheet(
      'ADaM variables',
      ['dataset', ...COLUMNS.adam],
      adam.rules.map((r) => [r.dataset, ...adamRow(r)]),
    ),
    one('adam', 'ops', 'ADaM operations'),
    one('adam', 'constants', 'ADaM constants'),
    one('adam', 'schedule', 'ADaM schedule'),
    lookups('adam', 'ADaM lookups'),
  ];
}
