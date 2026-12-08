'use client';

/**
 * What the Data page shows for a column's name and a cell's value (Step 21 U1). In "Labels" mode
 * a registered field is named from the dictionary (`fields.*`, with its unit) and its categorical
 * values too (`values.*`: "Female", "Control"; a flag's Y / N as the Explore page writes them, a
 * parameter's text by its code, the arm's description by the arm); an ADaM column outside the
 * registry is named from `grid.adamColumns` (Step 22); an SDTM or CDASH column keeps its CDISC
 * label, a value without a name is shown as stored. In "Variable names" mode the codes: the
 * variable and the value as stored. The copy (Ctrl / Cmd + C), the CSV, the cells' `data-v`, the
 * filters and the Inspector always keep the stored values.
 */
import { createContext, useContext } from 'react';
import type { FieldNames } from '../components/useFieldNames';
import type { ColumnMeta, Value } from './columns';
import { cellText } from './model';

export interface GridNames {
  /** The column's name in "Labels" mode (the header shows the variable in the other mode). */
  column: (c: ColumnMeta) => string;
  /** A cell's or a group's value as shown (never null: a missing value is shown apart). */
  value: (c: ColumnMeta, v: Exclude<Value, null>) => string;
}

/** The stored names: the CDISC label and the value as stored. */
export const STORED: GridNames = { column: (c) => c.label, value: (c, v) => cellText(c, v) };

/** A record-level ADaM table's own copy of an ADSL variable under the BDS / OCCDS name: the
 * planned and the actual arm. */
const FROM_ADSL: Readonly<Record<string, string>> = { TRTP: 'TRT01P', TRTA: 'TRT01A' };

/** The field a column is named by: its own, or for a column that a record-level ADaM table
 * copies from ADSL (`TRTP`, `TRTA`; `USUBJID`, the stratification) the ADSL field, so the arm
 * reads the same in every table and in the case report. A name the dictionary lacks is null
 * there, and the column keeps its label. */
const fieldOf = (c: ColumnMeta): string | null =>
  c.registered ??
  (c.layer === 'adam' && c.table !== 'ADSL' ? `ADSL.${FROM_ADSL[c.name] ?? c.name}` : null);

/** Columns whose stored values are those of another field, so their values take its names (the
 * column keeps its own heading): the arm's description (ARM, ACTARM) holds the same text as
 * TRT01P / TRT01A. */
const VALUES_OF: Readonly<Record<string, string>> = { ARM: 'ADSL.TRT01P', ACTARM: 'ADSL.TRT01A' };

/** What "Labels" mode needs besides the dictionary's fields and values. */
export interface ReaderExtras {
  /** "Yes (Y)" / "No (N)", as the Explore page writes a flag's two values. */
  yes: string;
  no: string;
  /** A parameter's text (`PARAM`) to its code (`PARAMCD`) in a table, read from its rows: PARAM
   * is named by its row's PARAMCD (ADTTE, ADRS, ADTR). */
  paramCode: (table: string, param: string) => string | null;
  /** The name of an ADaM variable that the dictionary's fields do not name (STUDYID, AGEU, the
   * numeric codes, SRCSEQ, ...: `grid.adamColumns`), or null: such a column keeps its label. */
  adamColumn: (name: string) => string | null;
}

/** A flag column (registered or drawn as one) whose values are Y / N. */
const isFlag = (c: ColumnMeta) => c.kind === 'flag' || c.render === 'flag';

/** Names in the reader's language for "Labels" mode. */
export function readerNames(names: FieldNames, extras: ReaderExtras): GridNames {
  return {
    column: (c) => {
      const f = fieldOf(c);
      return (
        (f ? names.heading(f) : null) ??
        (c.layer === 'adam' ? extras.adamColumn(c.name) : null) ??
        c.label
      );
    },
    value: (c, v) => {
      if (isFlag(c) && (v === 'Y' || v === 'N')) return v === 'Y' ? extras.yes : extras.no;
      if (c.name === 'PARAM' && c.layer === 'adam' && typeof v === 'string') {
        const code = extras.paramCode(c.table, v);
        const named = code === null ? null : names.value(`${c.table}.PARAMCD`, code);
        if (named !== null) return named;
      }
      const f = VALUES_OF[c.name] ?? fieldOf(c);
      return (f ? names.value(f, v) : null) ?? cellText(c, v);
    },
  };
}

const Ctx = createContext<GridNames>(STORED);
export const GridNamesProvider = Ctx.Provider;
export const useGridNames = () => useContext(Ctx);
