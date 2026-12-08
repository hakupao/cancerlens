import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { expect, int, RAS_WILD, test, waitForData } from './fixtures';
import { shownAs } from './shown';
import {
  allTables,
  columnsOf,
  csv,
  grouped,
  ittSubjects,
  rowsOf,
  sorted,
  subjectOf,
  text,
  type Layer,
} from './grid-oracle';

/**
 * The data page against the data: counts, columns, CSV files written independently
 * (./grid-oracle.ts), the keyboard path, the subject panel, the address and the languages.
 */

async function open(page: Page, query = '', locale = 'en') {
  await page.goto(`/${locale}/data/${query ? `?${query}` : ''}`);
  await waitForData(page);
  await expect(page.getByTestId('count-line')).toBeVisible({ timeout: 30_000 });
}
async function counts(page: Page) {
  const c = page.getByTestId('count-line');
  return {
    rows: Number(await c.getAttribute('data-rows')),
    subjects: Number(await c.getAttribute('data-subjects')),
    total: Number(await c.getAttribute('data-total')),
  };
}
const headerCols = (page: Page) =>
  page
    .locator('[role=columnheader]')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset['col']));
async function download(page: Page): Promise<Buffer> {
  const [d] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-csv').click(),
  ]);
  return readFileSync((await d.path())!);
}
/** Every rendered record cell equals the CSV field at its row and column. */
async function cellsMatch(page: Page, file: Buffer, cols: string[]) {
  const lines = file.subarray(3).toString('utf8').split('\r\n');
  const parse = (l: string) => {
    const out: string[] = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i]!;
      if (q) {
        if (ch === '"' && l[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') {
        out.push(cur);
        cur = '';
      } else cur += ch;
    }
    out.push(cur);
    return out;
  };
  const rendered = await page.locator('[role=row][data-row]').evaluateAll((rows) =>
    rows.map((r) => ({
      line: Number(r.getAttribute('aria-rowindex')) - 2,
      // the text a reader sees: without the parts for screen readers only and the hidden marks
      cells: [...r.querySelectorAll('[role=gridcell]')].map((c) => {
        const copy = c.cloneNode(true) as HTMLElement;
        for (const x of copy.querySelectorAll('.cl-sr-only, [aria-hidden="true"]')) x.remove();
        return [
          (c as HTMLElement).dataset['col'],
          copy.textContent,
          c.querySelector('.cl-cell__flag') !== null,
        ] as const;
      }),
    })),
  );
  expect(rendered.length).toBeGreaterThan(5);
  const name = await shownAs(page);
  for (const r of rendered) {
    const fields = parse(lines[r.line + 1]!);
    for (const [col, v, flag] of r.cells)
      expect(v, `line ${r.line} ${col}`).toBe(
        name(col!, fields[cols.indexOf(col!)]!, {
          flag,
          row: (n) => fields[cols.indexOf(n)],
        }),
      );
  }
}
async function menu(page: Page, col: string, action: string) {
  await page.locator(`[role=columnheader][data-col="${col}"] .cl-grid__menu`).click();
  await page.getByTestId('column-menu').locator(`[data-action="${action}"]`).click();
}

test.describe('default view and scope', () => {
  test('ADaM / ADSL, current group: 467 rows; all records 591; follows the current group', async ({
    page,
  }) => {
    await open(page);
    await expect(
      page.getByTestId('layer-switch').getByRole('button', { name: 'ADaM' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('tab', { name: /ADSL/ })).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => counts(page)).toEqual({ rows: 467, subjects: 467, total: 591 });
    expect(int(await page.getByTestId('group-current').textContent())).toBe(467);
    await page.getByTestId('scope-switch').getByRole('button', { name: 'All records' }).click();
    await expect.poll(() => counts(page)).toEqual({ rows: 591, subjects: 591, total: 591 });
    await expect(page).toHaveURL(/scope=all/);
    await page.getByTestId('scope-switch').getByRole('button', { name: 'Current group' }).click();
    await page.evaluate(
      (g) =>
        (
          window as unknown as { cancerlens: { group: { set(g: unknown): boolean } } }
        ).cancerlens.group.set(g),
      RAS_WILD,
    );
    await expect(page.getByTestId('group-current')).not.toHaveText('467');
    const n = int(await page.getByTestId('group-current').textContent());
    await expect(page.getByTestId('count-line')).toHaveAttribute('data-subjects', String(n));
    await expect(page.getByTestId('count-line')).toHaveAttribute('data-rows', String(n));
    // record-level tables follow too
    await page.getByRole('tab', { name: /ADAE/ }).click();
    const wild = new Set(
      rowsOf('adam', 'ADSL')
        .filter((r) => r['ITTFL'] === 'Y' && r['RASSTAT'] === 'WILD-TYPE')
        .map((r) => r['USUBJID']),
    );
    await expect
      .poll(() => counts(page))
      .toMatchObject({
        rows: rowsOf('adam', 'ADAE').filter((r) => wild.has(r['USUBJID'] as string)).length,
      });
  });

  test('a table with no record in the current group says why and offers all records', async ({
    page,
  }) => {
    await open(page, 'layer=sdtm&table=IE');
    await expect(page.getByTestId('empty-state')).toBeVisible();
    await expect.poll(() => counts(page)).toEqual({ rows: 0, subjects: 0, total: 109 });
    await page.getByTestId('show-all').click();
    await expect.poll(() => counts(page)).toMatchObject({ rows: 109 });
  });
});

test('every table: no console error, total rows and columns equal the data', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, 'scope=all');
  for (const { layer, table } of allTables()) {
    await page
      .getByTestId('layer-switch')
      .getByRole('button', {
        name: layer === 'cdash' ? 'CDASH' : layer === 'sdtm' ? 'SDTM' : 'ADaM',
      })
      .click();
    await page.locator(`[role=tab][data-table="${table}"]`).click();
    await expect(page.locator('[role=tab][aria-selected=true]')).toHaveAttribute(
      'data-table',
      table,
    );
    await expect(page.getByTestId('count-line')).toHaveAttribute(
      'data-total',
      String(rowsOf(layer, table).length),
    );
    // ADRS shows its results after the parameter (D58 ⑤); every other table, the dataset order
    const order = columnsOf(layer, table);
    if (layer === 'adam' && table === 'ADRS') {
      const rest = order.filter((c) => c !== 'AVALC' && c !== 'AVAL');
      rest.splice(rest.indexOf('PARAM') + 1, 0, 'AVALC', 'AVAL');
      order.splice(0, order.length, ...rest);
    }
    expect(await headerCols(page), `${layer} ${table}`).toEqual(order);
    await expect(page.getByTestId('grid')).toHaveAttribute(
      'aria-colcount',
      String(columnsOf(layer, table).length),
    );
    await expect(page.getByTestId('grid')).toHaveAttribute(
      'aria-rowcount',
      String(rowsOf(layer, table).length + 1),
    );
  }
});

test.describe('CSV equals the data, byte for byte', () => {
  test('ADSL in the current group and with all records', async ({ page }) => {
    await open(page);
    const itt = ittSubjects();
    const adsl = rowsOf('adam', 'ADSL');
    const cols = columnsOf('adam', 'ADSL');
    const file = await download(page);
    expect(
      file.equals(
        csv(
          'adam',
          adsl.filter((r) => itt.has(r['USUBJID'] as string)),
          cols,
        ),
      ),
    ).toBe(true);
    await cellsMatch(page, file, cols);
    await page.getByTestId('scope-switch').getByRole('button', { name: 'All records' }).click();
    expect((await download(page)).equals(csv('adam', adsl, cols))).toBe(true);
  });

  test('EX sorted descending', async ({ page }) => {
    await open(page, 'layer=sdtm&table=EX');
    await menu(page, 'EXSTDTC', 'desc');
    await expect(page.locator('[role=columnheader][data-col=EXSTDTC]')).toHaveAttribute(
      'aria-sort',
      'descending',
    );
    const itt = ittSubjects();
    const cols = columnsOf('sdtm', 'EX');
    const rows = sorted(
      rowsOf('sdtm', 'EX').filter((r) => itt.has(r['USUBJID'] as string)),
      'EXSTDTC',
      'desc',
    );
    const file = await download(page);
    expect(file.equals(csv('sdtm', rows, cols))).toBe(true);
    await cellsMatch(page, file, cols);
  });

  test('ADAE with two columns hidden and one moved', async ({ page }) => {
    await open(page, 'layer=adam&table=ADAE');
    await menu(page, 'AETERM', 'hide');
    await menu(page, 'STUDYID', 'hide');
    await menu(page, 'ATOXGR', 'left');
    await menu(page, 'ATOXGR', 'left');
    const cols = columnsOf('adam', 'ADAE').filter((c) => c !== 'AETERM' && c !== 'STUDYID');
    const at = cols.indexOf('ATOXGR');
    cols.splice(at, 1);
    cols.splice(at - 2, 0, 'ATOXGR');
    expect(await headerCols(page)).toEqual(cols);
    const itt = ittSubjects();
    const file = await download(page);
    expect(
      file.equals(
        csv(
          'adam',
          rowsOf('adam', 'ADAE').filter((r) => itt.has(r['USUBJID'] as string)),
          cols,
        ),
      ),
    ).toBe(true);
    await cellsMatch(page, file, cols);
  });

  test('ADRS: the results after the parameter on screen, the CSV in the dataset order (D58 ⑤)', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADRS');
    const spec = columnsOf('adam', 'ADRS');
    const shown = spec.filter((c) => c !== 'AVALC' && c !== 'AVAL');
    shown.splice(shown.indexOf('PARAM') + 1, 0, 'AVALC', 'AVAL');
    expect(await headerCols(page)).toEqual(shown);
    const itt = ittSubjects();
    const rows = rowsOf('adam', 'ADRS').filter((r) => itt.has(r['USUBJID'] as string));
    const file = await download(page);
    expect(file.equals(csv('adam', rows, spec))).toBe(true);
    // once a column is moved, the CSV follows the screen (joined columns: columnState.test.ts)
    await menu(page, 'ADT', 'left');
    const moved = (await headerCols(page)) as string[];
    expect(moved.indexOf('ADT')).toBe(shown.indexOf('ADT') - 1);
    expect((await download(page)).equals(csv('adam', rows, moved))).toBe(true);
  });

  test('F12 (CDASH) for one subject', async ({ page }) => {
    const subject = 'ORVANTA-301-102-0001';
    await open(page, `layer=cdash&table=F12&subject=${subject}`);
    const of = subjectOf('cdash');
    const rows = rowsOf('cdash', 'F12').filter((r) => of(r) === subject);
    expect(rows.length).toBeGreaterThan(10);
    const file = await download(page);
    expect(file.equals(csv('cdash', rows, columnsOf('cdash', 'F12')))).toBe(true);
    await cellsMatch(page, file, columnsOf('cdash', 'F12'));
  });

  test('F04 (CDASH) sorted by a date, ascending and descending: in time order', async ({
    page,
  }) => {
    await open(page, 'layer=cdash&table=F04&scope=all');
    const rows = rowsOf('cdash', 'F04');
    expect(rows.some((r) => String(r['MHSTDAT']).startsWith('UN-'))).toBe(true);
    const cols = columnsOf('cdash', 'F04');
    for (const dir of ['asc', 'desc'] as const) {
      await menu(page, 'MHSTDAT', dir);
      const file = await download(page);
      expect(file.equals(csv('cdash', sorted(rows, 'MHSTDAT', dir, true), cols)), dir).toBe(true);
      await cellsMatch(page, file, cols);
    }
  });

  test('visit names by their visit number: CYCLE 2 before CYCLE 10 (SDTM SV, CDASH F12, T-11)', async ({
    page,
  }) => {
    // the visit number of each name, from SV: one number per name
    const num = new Map(rowsOf('sdtm', 'SV').map((r) => [r['VISIT'], r['VISITNUM']]));
    const byVisit = (rows: ReturnType<typeof rowsOf>) =>
      sorted(
        rows.map((r) => ({ ...r, K: num.get(r['VISIT']) ?? null })),
        'K',
        'asc',
      );
    for (const [layer, table] of [
      ['sdtm', 'SV'],
      ['cdash', 'F12'],
    ] as const) {
      await open(page, `layer=${layer}&table=${table}&scope=all`);
      await menu(page, 'VISIT', 'asc');
      const rows = byVisit(rowsOf(layer, table));
      const order = [...new Set(rows.map((r) => r['VISIT']))];
      expect(order.indexOf('CYCLE 2 DAY 1')).toBeLessThan(order.indexOf('CYCLE 10 DAY 1'));
      const cols = columnsOf(layer, table);
      expect((await download(page)).equals(csv(layer, rows, cols)), table).toBe(true);
    }
  });

  test('ADTR grouped (collapsed groups are exported, without group lines)', async ({ page }) => {
    await open(page, 'layer=adam&table=ADTR');
    await page.getByTestId('group-by').selectOption('AVISIT');
    const itt = ittSubjects();
    const rows = grouped(
      'adam',
      'ADTR',
      rowsOf('adam', 'ADTR').filter((r) => itt.has(r['USUBJID'] as string)),
      'AVISIT',
    );
    expect((await download(page)).equals(csv('adam', rows, columnsOf('adam', 'ADTR')))).toBe(true);
  });

  test('RELREC: its rows belong to no subject and are shown in the current group', async ({
    page,
  }) => {
    await open(page, 'layer=sdtm&table=RELREC');
    await expect.poll(() => counts(page)).toEqual({ rows: 4, subjects: 0, total: 4 });
    expect(
      (await download(page)).equals(
        csv('sdtm', rowsOf('sdtm', 'RELREC'), columnsOf('sdtm', 'RELREC')),
      ),
    ).toBe(true);
  });
});

test('a header click: a measurement largest first, a code, a key or a text smallest first (D58 ⑦)', async ({
  page,
}) => {
  await open(page, 'layer=adam&table=ADSL');
  const head = (c: string) => page.locator(`[role=columnheader][data-col=${c}]`);
  const click = (c: string) => head(c).locator('.cl-grid__hlabel').click();
  const first = (c: string) =>
    page.locator(`[role=row][aria-rowindex="2"] [role=gridcell][data-col=${c}]`).innerText();
  const ages = rowsOf('adam', 'ADSL')
    .filter((r) => ittSubjects().has(r['USUBJID'] as string))
    .map((r) => r['AGE'] as number);
  // AGE: largest, then smallest, then no sort
  await click('AGE');
  await expect(head('AGE')).toHaveAttribute('aria-sort', 'descending');
  expect(Number(await first('AGE'))).toBe(Math.max(...ages));
  await click('AGE');
  await expect(head('AGE')).toHaveAttribute('aria-sort', 'ascending');
  expect(Number(await first('AGE'))).toBe(Math.min(...ages));
  await click('AGE');
  await expect(head('AGE')).not.toHaveAttribute('aria-sort');
  // the code of a text column, and a text column: smallest first
  for (const c of ['AGEGR1N', 'SEX']) {
    await click(c);
    await expect(head(c)).toHaveAttribute('aria-sort', 'ascending');
  }
});

test.describe('the keyboard alone', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });
  test('end, start, a block copied, sort, hide, move, group, a subject, Escape back', async ({
    page,
  }) => {
    await open(page, 'layer=sdtm&table=EX&scope=all');
    const grid = page.getByTestId('grid');
    const active = async () => {
      const id = await grid.getAttribute('aria-activedescendant');
      return page.locator(`[id="${id}"]`);
    };
    const cols = columnsOf('sdtm', 'EX');
    const ex = rowsOf('sdtm', 'EX');
    const openMenu = async () => {
      await expect(grid).toBeFocused();
      await page.keyboard.press('Shift+F10');
      await expect(page.locator('[data-testid=column-menu]:focus-within')).toHaveCount(1);
    };
    await grid.focus();
    await page.keyboard.press('ControlOrMeta+End');
    let cell = await active();
    await expect(cell).toHaveAttribute('aria-colindex', String(cols.length));
    await expect(cell.locator('xpath=..')).toHaveAttribute('aria-rowindex', String(ex.length + 1));
    await expect(cell).toHaveAttribute(
      'data-v',
      text('sdtm', cols.at(-1)!, ex.at(-1)![cols.at(-1)!]),
    );
    await page.keyboard.press('ControlOrMeta+Home');
    cell = await active();
    await expect(cell).toHaveAttribute('aria-colindex', '1');
    await expect(cell.locator('xpath=..')).toHaveAttribute('aria-rowindex', '2');
    // End and Home within the row: the last and the first column
    await page.keyboard.press('End');
    await expect(await active()).toHaveAttribute(
      'aria-colindex',
      (await grid.getAttribute('aria-colcount')) ?? '',
    );
    await page.keyboard.press('Home');
    await expect(await active()).toHaveAttribute('aria-colindex', '1');
    // scrolled far away, the active cell is still on the page for the screen reader
    await grid.evaluate((g) => (g.scrollTop = 300_000));
    // wait until the rows near the top are gone from the page, then look for the active cell
    await expect(page.locator('[role=row][aria-rowindex="40"]')).toHaveCount(0);
    await expect(page.locator('[role=row][data-row]').last()).not.toHaveAttribute(
      'aria-rowindex',
      /^\d{1,2}$/,
    );
    expect(
      await page.locator(`[id="${await grid.getAttribute('aria-activedescendant')}"]`).count(),
    ).toBe(1);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await expect(cell.locator('xpath=..')).toHaveAttribute('aria-rowindex', '2');
    expect(await grid.evaluate((g) => g.scrollTop)).toBeLessThan(1000);
    // a 2 x 3 block: rows 1-2, columns 2-4
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    await expect(page.locator('[role=gridcell][aria-selected=true]')).toHaveCount(6);
    await page.keyboard.press('ControlOrMeta+c');
    const want = [0, 1]
      .map((i) =>
        cols
          .slice(1, 4)
          .map((c) => text('sdtm', c, ex[i]![c]))
          .join('\t'),
      )
      .join('\n');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(want);
    await page.keyboard.press('Escape');
    await expect(page.locator('[role=gridcell][aria-selected=true]')).toHaveCount(1);
    // the active cell is the block's far corner (column 4); sort that column from its header
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(page.locator('[role=columnheader][aria-sort=ascending]')).toHaveAttribute(
      'data-col',
      cols[3]!,
    );
    // hide the next column, move another left (column menu by keyboard)
    await page.keyboard.press('ArrowRight');
    await openMenu();
    await page.keyboard.press('h');
    await expect(page.locator('[data-testid=column-menu] [data-action=hide]')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator(`[role=columnheader][data-col="${cols[4]}"]`)).toHaveCount(0);
    await expect(grid).toBeFocused();
    await page.keyboard.press('ArrowRight');
    const moved = await (await active()).getAttribute('data-col');
    expect(moved).toBe(cols[6]);
    await openMenu();
    await page.keyboard.press('m');
    await expect(page.locator('[data-testid=column-menu] [data-action=left]')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await headerCols(page))[4]).toBe(moved);
    // group by the active column and open the first group
    await openMenu();
    await page.keyboard.press('g');
    await expect(page.locator('[data-testid=column-menu] [data-action=group]')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('[role=row][aria-expanded]').first()).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('[role=row][aria-expanded]').first()).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    // the first record of that group, its subject key, Enter: the panel; Escape: back to the cell
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Home');
    const opener = await grid.getAttribute('aria-activedescendant');
    await expect(page.locator(`[id="${opener}"]`)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('subject-panel')).toBeVisible();
    await expect(page.getByTestId('subject-panel')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('subject-panel')).toHaveCount(0);
    await expect(grid).toBeFocused();
    expect(await grid.getAttribute('aria-activedescendant')).toBe(opener);
  });
});

test('the site shortcut I works in the grid; Escape then closes the inspector', async ({
  page,
}) => {
  await open(page);
  await page.getByTestId('grid').focus();
  await page.keyboard.press('i');
  await expect(page.getByTestId('inspector-toggle')).toHaveAttribute('aria-expanded', 'true');
  await page.getByTestId('grid').focus();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('inspector-toggle')).toHaveAttribute('aria-expanded', 'false');
  // in the group-by list the letter is typed, not a shortcut
  await page.getByTestId('group-by').focus();
  await page.keyboard.press('i');
  await expect(page.getByTestId('inspector-toggle')).toHaveAttribute('aria-expanded', 'false');
});

test.describe('cells', () => {
  test('the subject key stays on the left when the grid scrolls sideways', async ({ page }) => {
    await open(page);
    const grid = page.getByTestId('grid');
    await grid.evaluate((g) => (g.scrollLeft = 2000));
    const left = async (sel: string) => (await page.locator(sel).first().boundingBox())!.x;
    const gridX = (await grid.boundingBox())!.x;
    expect(await grid.evaluate((g) => g.scrollLeft)).toBeGreaterThan(1000);
    expect(Math.round(await left('[role=columnheader][data-col=USUBJID]'))).toBe(Math.round(gridX));
    expect(Math.round(await left('[role=row][data-row] [data-col=USUBJID]'))).toBe(
      Math.round(gridX),
    );
  });

  test('a missing value is a grey dash read as "missing", not null or 0', async ({ page }) => {
    await open(page);
    const cell = page.locator('[role=row][aria-rowindex="2"] [data-col=ARMNRS]');
    await expect(cell).toHaveAttribute('data-v', '');
    await expect(cell.locator('.cl-cell__na')).toHaveText('—missing');
    await expect(cell).not.toContainText('null');
  });

  test('bars keep the scale of the whole table, whatever the rows shown', async ({ page }) => {
    const width = async () =>
      page
        .locator('[role=row][data-row] [data-col=AGE] .cl-cell__bar > span')
        .first()
        .evaluate((e) => (e as HTMLElement).style.width);
    await open(page);
    const all = await width();
    await open(page, 'subject=ORVANTA-301-101-0001');
    expect(await width()).toBe(all);
    const ages = rowsOf('adam', 'ADSL').map((r) => r['AGE'] as number);
    expect(parseFloat(all)).toBeCloseTo((ages[0]! / Math.max(...ages)) * 100, 3);
  });

  test('About this variable opens from the column menu, with its lineage', async ({ page }) => {
    await open(page, 'layer=sdtm&table=DM');
    await menu(page, 'ARM', 'about');
    const about = page.getByTestId('about-variable');
    await expect(about).toBeVisible();
    await expect(about).toContainText('Description of Planned Arm');
    await expect(about.locator('.cl-lin__id').first()).toHaveText('DM.ARM');
    await page.keyboard.press('Escape');
    await expect(about).toHaveCount(0);
    await expect(page.getByTestId('grid')).toBeFocused();
  });

  for (const locale of ['en', 'zh'])
    test(`the loading skeleton has the size of the loaded page: nothing moves (${locale})`, async ({
      page,
    }) => {
      // hold the worker's answer for a moment, to measure the skeleton
      await page.addInitScript(() => {
        const W = window.Worker;
        window.Worker = class extends W {
          override set onmessage(f: ((e: MessageEvent) => void) | null) {
            super.onmessage = (e: MessageEvent) =>
              e.data?.type === 'ready' ? setTimeout(() => f?.(e), 1500) : f?.(e);
          }
        } as typeof Worker;
      });
      await page.goto(`/${locale}/data/`);
      await expect(page.getByTestId('data-skeleton')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const box = (sel: string) => page.locator(sel).first().boundingBox();
      const before = await box('.cl-grid');
      await expect(page.getByTestId('count-line')).toBeVisible({ timeout: 30_000 });
      expect(await box('.cl-grid')).toEqual(before);
    });
});

test.describe('columns by mouse', () => {
  test('drag a header to reorder; drag its edge to resize; restore the defaults', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADTTE');
    const head = (c: string) => page.locator(`[role=columnheader][data-col=${c}]`);
    // press near the left edge of the header: its box may run past the grid's visible area
    const from = (await head('STRAT2R').boundingBox())!;
    const to = (await head('TRTP').boundingBox())!;
    await page.mouse.move(from.x + 24, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
    await page.mouse.up();
    const cols = columnsOf('adam', 'ADTTE');
    const want = [...cols];
    want.splice(want.indexOf('STRAT2R'), 1);
    want.splice(want.indexOf('TRTP'), 0, 'STRAT2R');
    await expect.poll(() => headerCols(page)).toEqual(want);
    // a drag that ends on its own header neither moves nor sorts the column
    const own = (await head('STUDYID').boundingBox())!;
    await page.mouse.move(own.x + 20, own.y + own.height / 2);
    await page.mouse.down();
    await page.mouse.move(own.x + 60, own.y + own.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(page.locator('[role=columnheader][aria-sort]')).toHaveCount(0);
    expect(await headerCols(page)).toEqual(want);
    const box = (await head('TRTP').boundingBox())!;
    await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width + 60, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect
      .poll(async () => Math.round((await head('TRTP').boundingBox())!.width))
      .toBe(Math.round(box.width + 62));
    // in memory only: the order lasts across tables, and the defaults come back
    await page.locator('[role=tab][data-table=ADSL]').click();
    await page.locator('[role=tab][data-table=ADTTE]').click();
    await expect.poll(() => headerCols(page)).toEqual(want);
    await page.getByTestId('columns-button').click();
    // the subject key can be neither hidden nor moved
    await expect(
      page.locator('[data-testid=columns-popover] input[data-col=USUBJID]'),
    ).toBeDisabled();
    await page.getByTestId('reset-columns').click();
    await page.keyboard.press('Escape');
    await expect.poll(() => headerCols(page)).toEqual(cols);
    await page.locator('[role=columnheader][data-col=USUBJID] .cl-grid__menu').click();
    for (const a of ['hide', 'left', 'right'])
      await expect(page.getByTestId('column-menu').locator(`[data-action=${a}]`)).toHaveAttribute(
        'data-disabled',
        '',
      );
    await page.keyboard.press('Escape');
    await expect
      .poll(async () => Math.round((await head('TRTP').boundingBox())!.width))
      .toBe(Math.round(box.width));
    const keys = await page.evaluate(() => Object.keys(localStorage));
    expect(
      keys.filter((k) => !['cl-group', 'cl-theme', 'cl-lang', 'cl-inspector-height'].includes(k)),
    ).toEqual([]);
  });
});

test.describe('group rows', () => {
  // the 14 columns with length bars, and a column to group each table by
  const QUANTITIES: [string, string, string, string[]][] = [
    ['sdtm', 'DM', 'SEX', ['AGE']],
    ['sdtm', 'TR', 'TRTESTCD', ['TRSTRESN']],
    ['adam', 'ADSL', 'SEX', ['AGE', 'TRTDURD', 'METORGN', 'BSLD']],
    ['adam', 'ADTTE', 'PARAMCD', ['AVAL']],
    ['adam', 'ADTR', 'AVISIT', ['AVAL', 'BASE', 'CHG', 'PCHG', 'NADIR', 'PCHGNAD']],
    ['adam', 'ADAE', 'AESER', ['ADURN']],
  ];
  for (const locale of ['en', 'ja', 'zh'])
    test(`means and n are shown whole at the default widths (${locale})`, async ({ page }) => {
      let checked = 0;
      for (const [layer, table, by, cols] of QUANTITIES) {
        await open(page, `layer=${layer}&table=${table}&scope=all`, locale);
        await page.getByTestId('group-by').selectOption(by);
        await expect(page.locator('.cl-grid__row--group').first()).toBeVisible();
        for (const c of cols) {
          const cells = page.locator(`.cl-grid__row--group [data-col=${c}]`);
          const fits = await cells.evaluateAll((els) =>
            els.map((e) => [e.textContent, e.scrollWidth <= e.clientWidth]),
          );
          expect(fits.length, `${table}.${c}`).toBeGreaterThan(0);
          // a group without a value says so ("no value"); the others show a mean and its n
          expect(
            fits.some(([text]) => /\d.*n\s*[=＝]\s*\d/.test(String(text))),
            `${table}.${c}`,
          ).toBe(true);
          for (const [text, ok] of fits) {
            expect(ok, `${table}.${c}: ${text}`).toBe(true);
            checked++;
          }
        }
      }
      expect(checked).toBeGreaterThan(30);
    });

  test('the group label lies over the edge of the key column and stays at the left when scrolled', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADTR');
    await page.getByTestId('group-by').selectOption('AVISIT');
    const label = page.locator('.cl-grid__group').nth(1);
    const key = page.locator('.cl-grid__row--group').nth(1).locator('[data-col=USUBJID]');
    const edge = (await key.boundingBox())!;
    const lab = (await label.boundingBox())!;
    expect(lab.x + lab.width).toBeGreaterThan(edge.x + edge.width + 20);
    const top = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x!, y!)?.closest('.cl-grid__group') !== null,
      [edge.x + edge.width - 0.5, lab.y + lab.height / 2],
    );
    expect(top).toBe(true);
    // the label hides what is under it: it has the row's own background
    const bg = await label.evaluate((e) => getComputedStyle(e).backgroundColor);
    const rowBg = await key.evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(bg).toBe(rowBg);
    const grid = page.getByTestId('grid');
    await grid.evaluate((g) => (g.scrollLeft = 600));
    expect(Math.round((await label.boundingBox())!.x)).toBe(Math.round(lab.x));
  });
});

test.describe('grouped view', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });
  test('a click on a group keeps the keys working; a copy across group lines takes only records', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADTR');
    await page.getByTestId('group-by').selectOption('AVISIT');
    const grid = page.getByTestId('grid');
    // the second group by mouse: focus stays on the grid, the active line is that group
    await page.locator('.cl-grid__group').nth(1).click();
    await expect(grid).toBeFocused();
    const activeRow = async () =>
      page
        .locator(`[id="${await grid.getAttribute('aria-activedescendant')}"]`)
        .locator('xpath=..');
    await expect(await activeRow()).toHaveAttribute('aria-rowindex', '3');
    await expect(await activeRow()).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(await activeRow()).toHaveAttribute('aria-rowindex', '4');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(page.locator('.cl-grid__row--group').nth(1)).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await page.keyboard.press('Enter');
    // a block from the first group line to the second record of the open group, 3 columns
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('ControlOrMeta+c');
    const itt = ittSubjects();
    const visits = grouped(
      'adam',
      'ADTR',
      rowsOf('adam', 'ADTR').filter((r) => itt.has(r['USUBJID'] as string)),
      'AVISIT',
    );
    const second = visits.filter((r) => r['AVISIT'] === 'WEEK 8 TUMOR ASSESSMENT').slice(0, 2);
    const cols = columnsOf('adam', 'ADTR').slice(0, 3);
    const want = second.map((r) => cols.map((c) => text('adam', c, r[c])).join('\t')).join('\n');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(want);
    await expect(page.getByTestId('grid-live')).toContainText('6');
    // group lines only: nothing is copied, and the page says so
    await page.evaluate(() => navigator.clipboard.writeText('before'));
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+Home');
    await page.keyboard.press('ControlOrMeta+c');
    await expect(page.getByTestId('grid-live')).toHaveText(
      'Only group rows are selected: nothing was copied. Select records to copy them.',
    );
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('before');
  });
});

test.describe('the subject panel stays in its column', () => {
  for (const width of [1440, 1280])
    test(`${width} wide, every visit open: no page overflow and no blank page below`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, 'layer=adam&table=ADTR');
      const size = () =>
        page.evaluate(() => ({
          w: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          h: document.documentElement.scrollHeight,
        }));
      const before = await size();
      await page.locator('.cl-grid__subject').first().click();
      const panel = page.getByTestId('subject-panel');
      await panel.getByRole('button', { name: 'Expand all' }).click();
      await expect(panel.locator('[data-form]').first()).toBeVisible();
      const after = await size();
      expect(after.w).toBe(0);
      // the toolbar may wrap to one more line beside the panel (40px); the defect stretched the
      // page by 1,200 to 4,600px
      expect(after.h).toBeLessThanOrEqual(before.h + 64);
      await page.mouse.move(width / 2, 450);
      for (let i = 0; i < 30; i++) await page.mouse.wheel(0, 2000);
      const foot = await page.locator('.cl-foot').boundingBox();
      const view = await page.evaluate(() => ({
        y: window.scrollY,
        h: window.innerHeight,
        doc: document.documentElement.scrollHeight,
      }));
      // the footer is the last thing on the page: nothing blank below it
      expect(foot!.y + foot!.height).toBeGreaterThanOrEqual(view.h - 48);
      expect(view.y + view.h).toBeLessThanOrEqual(view.doc + 1);
    });
});

test.describe('notes and messages', () => {
  test('"About this variable" closes when the table, the layer or the subject changes', async ({
    page,
  }) => {
    await open(page, 'layer=sdtm&table=DM');
    await menu(page, 'ARM', 'about');
    const about = page.getByTestId('about-variable');
    await expect(about).toBeVisible();
    // its lineage link opens F08 and marks ARMCD: the popover of DM.ARM closes
    await about.locator('.cl-lin__links a').filter({ hasText: 'Data' }).last().click();
    await expect(page.locator('[role=tab][aria-selected=true]')).toHaveAttribute(
      'data-table',
      'F08',
    );
    await expect(about).toHaveCount(0);
    await menu(page, 'ARMCD', 'about');
    await expect(about).toBeVisible();
    await page.getByTestId('layer-switch').getByRole('button', { name: 'ADaM' }).click();
    await expect(about).toHaveCount(0);
    await menu(page, 'AGE', 'about');
    await expect(about).toBeVisible();
    await page.locator('[role=tab][data-table=ADTTE]').click();
    await expect(about).toHaveCount(0);
  });

  test('a very long unknown variable is quoted by its first 40 characters', async ({ page }) => {
    await open(page, `var=${'Q'.repeat(400)}`);
    await expect(page.getByTestId('var-notice')).toContainText(
      `The variable ${'Q'.repeat(40)}… is not`,
    );
    await open(page, 'var=');
    await expect(page.getByTestId('var-notice')).toHaveText(
      'The address names no variable, so the default table is shown.',
    );
  });

  test('an empty current group: no table has rows, and the page does not blame the table', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADAE');
    await page.evaluate(() =>
      (
        window as unknown as { cancerlens: { group: { set(g: unknown): boolean } } }
      ).cancerlens.group.set({
        v: 1,
        population: 'ITT',
        where: { field: 'ADSL.AGE', op: 'between', value: { min: 200 } },
      }),
    );
    await expect(page.getByTestId('group-current')).toHaveText('0');
    await expect(page.getByTestId('empty-state')).toContainText(
      'The current group has no subjects',
    );
    await expect(page.getByTestId('empty-state')).not.toContainText('outside');
  });
});

test.describe('the column menu opens below its header', () => {
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 1440, height: 600 },
  ])
    test(`${vp.width} x ${vp.height}`, async ({ page }) => {
      await page.setViewportSize(vp);
      await open(page);
      for (const c of ['USUBJID', 'AGE', 'SEX', 'DCUTDT']) {
        const head = page.locator(`[role=columnheader][data-col=${c}]`);
        await head.locator('.cl-grid__menu').click();
        const m = page.getByTestId('column-menu');
        await expect(m).toBeVisible();
        const hb = (await head.boundingBox())!;
        const mb = (await m.boundingBox())!;
        expect(mb.y, c).toBeGreaterThanOrEqual(hb.y + hb.height - 0.5);
        expect(mb.y + mb.height, c).toBeLessThanOrEqual(vp.height);
        await page.keyboard.press('Escape');
        await expect(m).toHaveCount(0);
      }
    });
});

test.describe('subjects', () => {
  test('a subject from ADAE: counts of every table, the case report, the visit order', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADAE');
    const link = page.locator('.cl-grid__subject').first();
    const subject = (await link.textContent())!;
    await link.click();
    await expect(page.getByTestId('subject-panel')).toHaveAttribute('data-subject', subject);
    await expect(page).toHaveURL(new RegExp(`subject=${subject}`));
    await expect(page.getByTestId('scope-switch').getByRole('button').first()).toBeDisabled();
    for (const layer of ['cdash', 'sdtm', 'adam'] as Layer[]) {
      await page
        .getByTestId('layer-switch')
        .getByRole('button', {
          name: layer === 'cdash' ? 'CDASH' : layer === 'sdtm' ? 'SDTM' : 'ADaM',
        })
        .click();
      const of = subjectOf(layer);
      for (const { table } of allTables().filter((x) => x.layer === layer))
        await expect(page.locator(`[role=tab][data-table="${table}"]`), table).toHaveAttribute(
          'data-count',
          String(rowsOf(layer, table).filter((r) => of(r) === subject).length),
        );
    }
    // the case report: every form, every record, every field
    const panel = page.getByTestId('subject-panel');
    await panel.getByRole('button', { name: 'Expand all' }).click();
    const of = subjectOf('cdash');
    const shown = await panel.locator('[data-form]').evaluateAll((els) =>
      els.map((e) => ({
        form: (e as HTMLElement).dataset['form']!,
        visit: (e.closest('[data-visit]') as HTMLElement | null)?.dataset['visit'] ?? null,
        values: [...e.querySelectorAll('[data-field]')].map((f) => {
          const v = (f.querySelector('[data-v]') ?? f).cloneNode(true) as HTMLElement;
          for (const x of v.querySelectorAll('.cl-sr-only, [aria-hidden="true"]')) x.remove();
          return [(f as HTMLElement).dataset['field']!, v.textContent];
        }),
      })),
    );
    const own: Record<string, Record<string, unknown>[]> = {};
    for (const { table } of allTables().filter((x) => x.layer === 'cdash'))
      own[table] = rowsOf('cdash', table).filter((r) => of(r) === subject);
    for (const [form, rows] of Object.entries(own)) {
      const blocks = shown.filter((b) => b.form === form);
      const values = blocks.flatMap((b) => b.values);
      const fields = columnsOf('cdash', form).filter(
        (c) => !['SITEID', 'SUBJID', 'VISIT', 'VISDAT'].includes(c),
      );
      const ordered = blocks.flatMap((b) =>
        rows.filter((r) => (r['VISIT'] ?? null) === b.visit || !('VISIT' in r)),
      );
      expect(values.length, form).toBe(rows.length * fields.length);
      expect(values, form).toEqual(
        ordered.flatMap((r) => fields.map((f) => [f, text('cdash', f, r[f] as never)])),
      );
    }
    const sv = rowsOf('sdtm', 'SV')
      .filter((r) => r['USUBJID'] === subject)
      .sort((a, b) => (a['VISITNUM'] as number) - (b['VISITNUM'] as number))
      .map((r) => r['VISIT']);
    const visits = await panel
      .locator('[data-visit]')
      .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset['visit']));
    const inSv = visits.filter((v) => sv.includes(v!));
    expect(inSv).toEqual(sv.filter((v) => visits.includes(v as string)));
    expect(visits.slice(0, inSv.length)).toEqual(inSv);
    // the marker closes the subject filter; the panel's own close keeps it
    await panel.getByTestId('panel-close').click();
    await expect(page.getByTestId('subject-marker')).toBeVisible();
    await page.getByTestId('panel-reopen').click();
    await expect(panel).toBeVisible();
    await page.getByTestId('subject-clear').click();
    await expect(page.getByTestId('subject-panel')).toHaveCount(0);
    await expect(page).not.toHaveURL(/subject=/);
  });

  test('a SUBJID shared with other sites: no record of another site', async ({ page }) => {
    const dm = rowsOf('sdtm', 'DM');
    const shared = dm.find((d) => dm.filter((x) => x['SUBJID'] === d['SUBJID']).length > 3)!;
    await open(page, `layer=cdash&table=F01&scope=all&subject=${shared['USUBJID']}`);
    await expect.poll(() => counts(page)).toMatchObject({ rows: 1 });
    await expect(page.locator('[role=row][data-row] [data-col=SITEID]')).toHaveAttribute(
      'data-v',
      shared['SITEID'] as string,
    );
    const panel = page.getByTestId('subject-panel');
    await expect(panel.locator('[data-form=F01] [data-field=SEX] [data-v]')).toHaveAttribute(
      'data-v',
      rowsOf('cdash', 'F01').find(
        (r) => r['SITEID'] === shared['SITEID'] && r['SUBJID'] === shared['SUBJID'],
      )!['SEX'] as string,
    );
    await page.locator('[role=tab][data-table=F12]').click();
    const f12 = rowsOf('cdash', 'F12').filter(
      (r) => r['SITEID'] === shared['SITEID'] && r['SUBJID'] === shared['SUBJID'],
    ).length;
    await expect.poll(() => counts(page)).toMatchObject({ rows: f12 });
    const sites = await page
      .locator('[role=row][data-row] [data-col=SITEID]')
      .evaluateAll((els) => [...new Set(els.map((e) => (e as HTMLElement).dataset['v']))]);
    expect(sites.length <= 1 && (sites[0] ?? shared['SITEID']) === shared['SITEID']).toBe(true);
  });

  test('a screen failure opens from all records', async ({ page }) => {
    const failed = rowsOf('adam', 'ADSL').find((r) => r['RANDFL'] !== 'Y')!;
    await open(page, 'scope=all');
    await page.locator(`.cl-grid__subject:text-is("${failed['USUBJID']}")`).click();
    const panel = page.getByTestId('subject-panel');
    await expect(panel).toHaveAttribute('data-subject', failed['USUBJID'] as string);
    await expect(panel).toContainText('Not randomized');
    await expect(panel).toContainText(String(failed['SCRFREAS']));
  });
});

test.describe('narrow screens', () => {
  test.use({ viewport: { width: 375, height: 740 } });
  test('375 wide: no sideways page scroll; the panel takes the content area and goes back to the table', async ({
    page,
  }) => {
    await open(page);
    const overflow = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    expect(await overflow()).toBe(0);
    await page.locator('.cl-grid__subject').first().click();
    await expect(page.getByTestId('subject-panel')).toBeVisible();
    await expect(page.getByTestId('grid')).toBeHidden();
    expect(await overflow()).toBe(0);
    await page.getByTestId('panel-back').click();
    await expect(page.getByTestId('subject-panel')).toHaveCount(0);
    await expect(page.getByTestId('grid')).toBeVisible();
    await expect(page.getByTestId('subject-marker')).toBeVisible();
  });

  test('below 640 wide no column is pinned: the key scrolls with the table', async ({ page }) => {
    await open(page);
    const grid = page.getByTestId('grid');
    const head = page.locator('[role=columnheader][data-col=USUBJID]');
    const x0 = (await head.boundingBox())!.x;
    await grid.evaluate((g) => (g.scrollLeft = 300));
    expect((await head.boundingBox())!.x).toBeLessThan(x0 - 200);
    await expect(head).toHaveAttribute('aria-colindex', '1');
    // the keyboard still walks the columns in order
    await grid.focus();
    await page.keyboard.press('ControlOrMeta+Home');
    await page.keyboard.press('ArrowRight');
    const id = await grid.getAttribute('aria-activedescendant');
    await expect(page.locator(`[id="${id}"]`)).toHaveAttribute('aria-colindex', '2');
  });
});

test.describe('headers, address and languages', () => {
  test('header switch: labels, then variable names', async ({ page }) => {
    await open(page);
    const head = page.locator('[role=columnheader][data-col=TRT01P]');
    // "Labels": the field's name from the dictionary (U1), the variable in the title
    await expect(head.locator('.cl-grid__hlabel')).toHaveText('Treatment arm');
    await expect(head).toHaveAttribute('title', 'TRT01P');
    await page.getByTestId('header-switch').getByRole('button', { name: 'Variable names' }).click();
    await expect(head.locator('.cl-grid__hlabel')).toHaveText('TRT01P');
    // "Variable names": the codes, and the CDISC label in the title
    await expect(head).toHaveAttribute('title', 'Planned Treatment for Period 01');
  });

  for (const [id, layer, table, col] of [
    ['ADSL.TRT01P', 'ADaM', 'ADSL', 'TRT01P'],
    ['DM.ARM', 'SDTM', 'DM', 'ARM'],
    ['F08.ARMCD', 'CDASH', 'F08', 'ARMCD'],
    ['DERIVED.BOR', 'ADaM', 'ADRS', 'AVALC'],
  ] as const)
    test(`?var=${id} opens ${table} and marks ${col}`, async ({ page }) => {
      await open(page, `var=${id}`);
      await expect(
        page.getByTestId('layer-switch').getByRole('button', { name: layer }),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('[role=tab][aria-selected=true]')).toHaveAttribute(
        'data-table',
        table,
      );
      const head = page.locator(`[role=columnheader][data-col=${col}]`);
      await expect(head).toHaveClass(/is-highlight/);
      await expect(head).toBeInViewport();
      if (id.startsWith('DERIVED'))
        await expect(page.getByTestId('var-notice')).toContainText('DERIVED.BOR');
      await expect(page).not.toHaveURL(/var=/);
    });

  test('?var= with garbage: the default table and a note', async ({ page }) => {
    await open(page, 'var=NOPE.%3Cscript%3E&layer=zzz&table=__proto__&scope=x&subject=y');
    await expect(page.locator('[role=tab][aria-selected=true]')).toHaveAttribute(
      'data-table',
      'ADSL',
    );
    await expect(page.getByTestId('var-notice')).toContainText('NOPE.<script>');
    await expect.poll(() => counts(page)).toMatchObject({ rows: 467 });
  });

  test('a shared address opens the same view, also after a reload', async ({ page }) => {
    const s = rowsOf('sdtm', 'DM')[3]!['USUBJID'] as string;
    await open(page, `layer=sdtm&table=AE&scope=all&subject=${s}`);
    const check = async () => {
      await expect(page.locator('[role=tab][aria-selected=true]')).toHaveAttribute(
        'data-table',
        'AE',
      );
      await expect(page.getByTestId('subject-panel')).toHaveAttribute('data-subject', s);
      await expect
        .poll(() => counts(page))
        .toMatchObject({
          rows: rowsOf('sdtm', 'AE').filter((r) => r['USUBJID'] === s).length,
        });
    };
    await check();
    await page.reload();
    await waitForData(page);
    await check();
  });

  test('switching language keeps layer, table, subject and scope, without generating again', async ({
    page,
  }) => {
    let workers = 0;
    page.on('worker', () => workers++);
    const s = rowsOf('sdtm', 'DM')[5]!['USUBJID'] as string;
    await open(page, `layer=cdash&table=F04&scope=all&subject=${s}`);
    await page.getByTestId('panel-close').click();
    await page.getByRole('link', { name: '日本語' }).click();
    await page.waitForURL('**/ja/data/**');
    await expect(page.locator('h1')).toHaveText('データ');
    expect(new URL(page.url()).searchParams.get('subject')).toBe(s);
    expect(new URL(page.url()).searchParams.get('table')).toBe('F04');
    expect(new URL(page.url()).searchParams.get('layer')).toBe('cdash');
    expect(new URL(page.url()).searchParams.get('scope')).toBe('all');
    await expect(page.locator('[role=tab][aria-selected=true]')).toHaveAttribute(
      'data-table',
      'F04',
    );
    await expect(page.getByTestId('subject-marker')).toBeVisible();
    await page.getByRole('link', { name: '中文' }).click();
    await page.waitForURL('**/zh/data/**');
    await expect(page.locator('[role=tab][aria-selected=true]')).toHaveAttribute(
      'data-table',
      'F04',
    );
    expect(workers).toBe(1);
  });
});

for (const ctx of [
  { timezoneId: 'Asia/Tokyo', locale: 'ja-JP' },
  { timezoneId: 'America/Los_Angeles', locale: 'tr-TR' },
]) {
  test.describe(`${ctx.timezoneId} + ${ctx.locale}`, () => {
    test.use({ timezoneId: ctx.timezoneId, locale: ctx.locale });
    test('ADSL CSV is the same file, sorted by a text column too', async ({ page }) => {
      await open(page, 'scope=all');
      const adsl = rowsOf('adam', 'ADSL');
      const cols = columnsOf('adam', 'ADSL');
      expect((await download(page)).equals(csv('adam', adsl, cols))).toBe(true);
      await menu(page, 'PRIMSITE', 'asc');
      expect(
        (await download(page)).equals(csv('adam', sorted(adsl, 'PRIMSITE', 'asc'), cols)),
      ).toBe(true);
    });
  });
}
