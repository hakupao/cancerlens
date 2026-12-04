import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * What a Data page cell shows for a stored value (Step 21 U1): in "Labels" mode the value's name
 * from the English dictionary when its column is a registered field that has one (`values.*`,
 * keyed by the table and the column, a joined column by its field id, a record-level ADaM table's
 * copy of an ADSL variable by the ADSL field), else the value as stored;
 * in "Variable names" mode the value as stored. The CSV, the copy and `data-v` keep the stored
 * values; the tests that compare the cells with the CSV read the cells through this.
 */
const VALUES = (
  JSON.parse(readFileSync(new URL('../src/i18n/en.json', import.meta.url), 'utf8')) as {
    values: Record<string, Record<string, string>>;
  }
).values;
const key = (s: string) => s.replace(/\./g, '_');

/** What the cell's own row and element say, for the names that depend on them. */
export interface CellCtx {
  /** The cell is drawn as a flag (its Y / N read as the Explore page writes them). */
  flag: boolean;
  /** Another stored value of the same row (a PARAM is named by its row's PARAMCD). */
  row: (col: string) => string | undefined;
}

const EN = JSON.parse(readFileSync(new URL('../src/i18n/en.json', import.meta.url), 'utf8')) as {
  explore: { builder: { yes: string; no: string } };
};

export async function shownAs(
  page: Page,
): Promise<(col: string, stored: string, cell: CellCtx) => string> {
  const table = await page
    .locator('[role=tab][aria-selected=true][data-table]')
    .getAttribute('data-table');
  const labels =
    (await page
      .getByTestId('header-switch')
      .getByRole('button', { pressed: true })
      .textContent()) === 'Labels';
  return (col, stored, cell) => {
    if (!labels || stored === '') return stored;
    if (cell.flag && (stored === 'Y' || stored === 'N'))
      return stored === 'Y' ? EN.explore.builder.yes : EN.explore.builder.no;
    const adam = /^AD/.test(table!);
    if (col === 'PARAM' && adam) {
      const code = cell.row('PARAMCD');
      const named = code ? VALUES[key(`${table}.PARAMCD`)]?.[key(code)] : undefined;
      if (named) return named;
    }
    // the arm's description by the arm (grid/names.ts)
    const borrowed = ({ ARM: 'ADSL.TRT01P', ACTARM: 'ADSL.TRT01A' } as Record<string, string>)[col];
    const field = borrowed ?? (col.includes('.') ? col : `${table}.${col}`);
    // a record-level ADaM table's copy of an ADSL variable is named as in ADSL (grid/names.ts)
    const adsl =
      !col.includes('.') && adam && table !== 'ADSL'
        ? `ADSL.${({ TRTP: 'TRT01P', TRTA: 'TRT01A' } as Record<string, string>)[col] ?? col}`
        : null;
    return (
      VALUES[key(field)]?.[key(stored)] ??
      (adsl ? VALUES[key(adsl)]?.[key(stored)] : undefined) ??
      stored
    );
  };
}
