/**
 * The lookup tables and reference data of the two specifications, as tables: the operations,
 * the lookup tables, the codelists, the visit numbering, the reference dates and the CRF fields
 * left unmapped (SDTM); the operations, the constants, the date convention, the assessment
 * schedule and the lookup tables (ADaM). Every cell is read from `SPECS`, the objects the
 * engines run (the SDTM engine reads `lookups`, `visits` and `reference` from it; the ADaM engine
 * `lookups`, `schedule` and `constants`).
 *
 * `cellRefs` finds the references a rule cell makes (a lookup table, a codelist, an operation),
 * and `refTarget` names the table that answers each; the page turns them into links, and a test
 * requires every one of them to resolve. Pure: no DOM.
 */
import type { LayerId } from './address.ts';
import { SPECS } from './spec.ts';

export type RefPart = Exclude<LayerId, 'cdash'>;
export type RefKind =
  'ops' | 'lookup' | 'ct' | 'visits' | 'reference' | 'unmapped' | 'constants' | 'schedule';

export interface RefTable {
  /** Anchor of the table on the page: `ref-sdtm-lookup-arm`. */
  id: string;
  part: RefPart;
  kind: RefKind;
  /** The table's name in the specification (a lookup or codelist name), null for one of a kind. */
  name: string | null;
  /** Text of the specification about it (English), or ''. */
  description: string;
  /** Header keys (translated on the page, English in the workbook: spec.ts HEADERS). */
  header: string[];
  rows: string[][];
}

const json = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
export const refId = (part: RefPart, kind: RefKind, name: string | null = null) =>
  `ref-${part}-${kind}${name === null ? '' : `-${name}`}`;

/** The reference tables of a part, in a fixed order. */
export function refTables(part: RefPart): RefTable[] {
  const t = (
    kind: RefKind,
    name: string | null,
    description: string,
    header: string[],
    rows: string[][],
  ): RefTable => ({ id: refId(part, kind, name), part, kind, name, description, header, rows });
  if (part === 'sdtm') {
    const s = SPECS.sdtm;
    return [
      t(
        'ops',
        null,
        '',
        ['op', 'description'],
        Object.entries(s.ops).map(([k, v]) => [k, v]),
      ),
      t(
        'reference',
        null,
        s.reference.description,
        ['item', 'source', 'note'],
        [
          ...(['consent', 'randomization', 'exposureStart', 'exposureEnd'] as const).map((k) => [
            k,
            `${s.reference[k].form}.${s.reference[k].field}`,
            '',
          ]),
          ...s.reference.lastContactSkip.map((x) => [
            'lastContactSkip',
            `${x.form} ${json(x.where)}`,
            x.why,
          ]),
        ],
      ),
      t(
        'visits',
        null,
        s.visits.description,
        ['visit', 'visitnum'],
        [
          ...Object.entries(s.visits.exact).map(([k, v]) => [k, String(v)]),
          ...s.visits.patterns.map((p) => [`${p.prefix}n${p.suffix}`, `${p.base} + n`]),
        ],
      ),
      ...Object.entries(s.lookups).map(([name, l]) =>
        t(
          'lookup',
          name,
          l.description,
          ['key', 'value', ...(l.codelist ? ['codelist'] : [])],
          Object.entries(l.map).map(([k, v]) => [
            k,
            v === null ? '' : json(v),
            ...(l.codelist ? [l.codelist] : []),
          ]),
        ),
      ),
      t(
        'ct',
        null,
        '',
        ['codelist', 'name', 'sponsor', 'version', 'retired', 'values', 'note'],
        Object.entries(s.ct).map(([code, c]) => [
          code,
          c.name,
          c.sponsor ? 'Y' : 'N',
          c.version ?? '',
          c.retired ?? '',
          c.values.join(', '),
          c.note ?? '',
        ]),
      ),
      t(
        'unmapped',
        null,
        '',
        ['form', 'field', 'note'],
        s.unmapped.map((u) => [u.form, u.field, u.why]),
      ),
    ];
  }
  const a = SPECS.adam;
  return [
    t(
      'ops',
      null,
      '',
      ['op', 'description'],
      Object.entries(a.ops).map(([k, v]) => [k, v]),
    ),
    t(
      'constants',
      null,
      a.constants.description,
      ['item', 'value'],
      [
        ['DCUTDT', a.constants.DCUTDT],
        ['dates', a.dates],
      ],
    ),
    t(
      'schedule',
      null,
      a.schedule.description,
      ['item', 'value'],
      [
        ['firstDays', a.schedule.firstDays.join(', ')],
        ['thenEvery', String(a.schedule.thenEvery)],
        ['window', String(a.schedule.window)],
        ['unscheduled', String(a.schedule.unscheduled)],
      ],
    ),
    ...Object.entries(a.lookups).map(([name, l]) =>
      t(
        'lookup',
        name,
        l.description,
        ['key', 'value'],
        Object.entries(l.map).map(([k, v]) => [k, v === null ? '' : String(v)]),
      ),
    ),
  ];
}

/** A reference a rule cell makes. */
export interface CellRef {
  kind: 'lookup' | 'ct' | 'ops';
  name: string;
  /** Where the reference sits in the cell text: [start, end). */
  at: [number, number];
}

const LOOKUP = /"lookup":"([^"]+)"/g;

/** The references in one cell of a variable row (`COLUMNS[layer]` key and text). */
export function cellRefs(column: string, text: string): CellRef[] {
  if (column === 'params' || column === 'byForm' || column === 'byKind')
    return [...text.matchAll(LOOKUP)].map((m) => {
      const start = m.index + m[0].indexOf(':') + 2;
      return { kind: 'lookup', name: m[1]!, at: [start, start + m[1]!.length] };
    });
  if (column === 'ct') {
    const out: CellRef[] = [];
    let i = 0;
    for (const part of text.split(', ')) {
      const code = part.split(' (')[0]!;
      if (code) out.push({ kind: 'ct', name: code, at: [i, i + code.length] });
      i += part.length + 2;
    }
    return out;
  }
  if (column === 'op' && text) {
    // a named derivation is described by the "derive" operation
    const name = text.startsWith('derive:') ? 'derive' : text;
    return [{ kind: 'ops', name, at: [0, text.length] }];
  }
  return [];
}

/** The anchor of the table that answers a reference of `part`, or null when there is none. */
export function refTarget(part: RefPart, ref: Pick<CellRef, 'kind' | 'name'>): string | null {
  const spec = SPECS[part];
  if (ref.kind === 'lookup')
    return Object.hasOwn(spec.lookups, ref.name) ? refId(part, 'lookup', ref.name) : null;
  if (ref.kind === 'ops') return Object.hasOwn(spec.ops, ref.name) ? refId(part, 'ops') : null;
  // codelists belong to the SDTM specification
  return part === 'sdtm' && Object.hasOwn(SPECS.sdtm.ct, ref.name) ? refId('sdtm', 'ct') : null;
}

/** The row of a reference table that a reference points at (the first cell equals the name). */
export const refRowId = (tableId: string, key: string) =>
  `${tableId}--${key.replace(/[^A-Za-z0-9_-]/g, '_')}`;
