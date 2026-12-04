import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { evaluate, prepare } from '../src/engine/query/index.ts';
import { PUBLISHED_SEED, runPipeline } from '../src/pipeline/index.ts';
import { binWidth } from '../src/ui/grid/distribution.ts';
import { engine } from './engine';
import { expect, int, test, waitForData } from './fixtures';
import { shownAs } from './shown';
import { columnsOf, csv, ittSubjects, rowsOf, text } from './grid-oracle';

/**
 * Columns joined from ADSL onto the record-level ADaM tables ("from ADSL"): shown only when
 * ticked in the Columns popover, their cells and CSV fields against values joined here from the
 * ADSL rows (./grid-oracle.ts), their filters against the engine's `evaluate`, and the keyboard.
 */
type Row = Record<string, string | number | null>;
const ADSL = rowsOf('adam', 'ADSL') as Row[];
const BY = new Map(ADSL.map((r) => [r['USUBJID'] as string, r]));
let P: ReturnType<typeof prepare> | null = null;
const count = (g: unknown) => {
  P ??= prepare(runPipeline(PUBLISHED_SEED).adam);
  const r = evaluate(P, g as never);
  if (!r.ok) throw new Error('group');
  return r.count;
};

async function open(page: Page, query = '', locale = 'en') {
  await page.goto(`/${locale}/data/${query ? `?${query}` : ''}`);
  await waitForData(page);
  await expect(page.getByTestId('count-line')).toBeVisible({ timeout: 30_000 });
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
/** Tick or untick joined columns in the Columns popover, then close it. */
async function joinCols(page: Page, names: string[], on = true) {
  await page.getByTestId('columns-button').click();
  for (const n of names) {
    const box = page.locator(`[data-testid=columns-joined] input[data-col="ADSL.${n}"]`);
    if (on) await box.check();
    else await box.uncheck();
  }
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('columns-popover')).toHaveCount(0);
  // the focus goes back to the button (when nothing else has it) before a test moves it on
  await expect(page.getByTestId('columns-button'))
    .toBeFocused({ timeout: 1000 })
    .catch(() => undefined);
}
const requests = async (page: Page) =>
  Number(await page.locator('#cl-dt-tables').getAttribute('data-dist-requests'));
const badge = async (page: Page) => int(await page.getByTestId('group-current').textContent());
const groupNow = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { cancerlens: { group: { get(): unknown } } }).cancerlens.group.get(),
  );
const setGroup = (page: Page, g: unknown) =>
  page.evaluate(
    (x) =>
      (
        window as unknown as { cancerlens: { group: { set(g: unknown): boolean } } }
      ).cancerlens.group.set(x),
    g,
  );
const head = (page: Page, col: string) => page.locator(`[role=columnheader][data-col="${col}"]`);
const pop = (page: Page) => page.getByTestId('filter-popover');
const option = (page: Page, key: unknown) =>
  page.getByTestId('filter-list').locator(`[role=option][data-key='${JSON.stringify(key)}']`);
/** The grid's active cell to a column header, by keys only. */
async function toHeader(page: Page, col: string) {
  const grid = page.getByTestId('grid');
  await grid.focus();
  const i = (await headerCols(page)).indexOf(col);
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.press('ArrowUp');
  for (let k = 0; k < i; k++) await page.keyboard.press('ArrowRight');
  await expect(grid).toHaveAttribute('aria-activedescendant', new RegExp(`-h${i}$`));
}
async function menu(page: Page, col: string, action: string) {
  await head(page, col).locator('.cl-grid__menu').click();
  await page.getByTestId('column-menu').locator(`[data-action="${action}"]`).click();
}
/** Records of the current group (ITT) with the ADSL values of `joined` under `ADSL.<name>`. */
function joinedRows(table: string, joined: string[], keep = ittSubjects()): Row[] {
  return (rowsOf('adam', table) as Row[])
    .filter((r) => keep.has(r['USUBJID'] as string))
    .map((r) => {
      const a = BY.get(r['USUBJID'] as string) ?? {};
      const out: Row = { ...r };
      for (const n of joined) out[`ADSL.${n}`] = a[n] ?? null;
      return out;
    });
}
/** Every rendered cell of the given columns equals its CSV field (rows in the same order). */
async function cellsMatch(page: Page, file: Buffer, cols: string[], check: string[]) {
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
  let seen = 0;
  for (const r of rendered) {
    const fields = parse(lines[r.line + 1]!);
    for (const [col, v, flag] of r.cells)
      if (check.includes(col!)) {
        expect(v, `line ${r.line} ${col}`).toBe(
          name(col!, fields[cols.indexOf(col!)]!, {
            flag,
            row: (n) => fields[cols.indexOf(n)],
          }),
        );
        seen++;
      }
  }
  expect(seen).toBeGreaterThan(5);
}

test.describe('none by default; shown when ticked; CSV and cells', () => {
  test('ADAE: four joined columns, the page, the CSV; removed again, the CSV of no joined column', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADAE');
    const own = columnsOf('adam', 'ADAE');
    expect(await headerCols(page)).toEqual(own);
    const before = await download(page);
    expect(before.equals(csv('adam', joinedRows('ADAE', []), own))).toBe(true);
    // none of the 58 is shown, all are offered
    await page.getByTestId('columns-button').click();
    await expect(page.locator('[data-testid=columns-joined] input')).toHaveCount(58);
    await expect(page.locator('[data-testid=columns-joined] input:checked')).toHaveCount(0);
    await page.keyboard.press('Escape');

    const J = ['TRT01P', 'PRIMSITE', 'RANDDT', 'AGE'];
    await joinCols(page, J);
    const cols = [...own, ...J.map((n) => `ADSL.${n}`)];
    expect(await headerCols(page)).toEqual(cols);
    await expect(head(page, 'ADSL.PRIMSITE').getByTestId('from-adsl')).toContainText('from ADSL');
    const file = await download(page);
    expect(file.equals(csv('adam', joinedRows('ADAE', J), cols))).toBe(true);
    // the CSV header is the variable-name header of the page, word for word
    await page.getByTestId('header-switch').getByRole('button', { name: 'Variable names' }).click();
    await expect(head(page, 'ADSL.RANDDT').locator('.cl-grid__hlabel')).toHaveText('ADSL.RANDDT');
    expect(file.subarray(3).toString('utf8').split('\r\n')[0]).toBe(cols.join(','));
    await page.getByTestId('header-switch').getByRole('button', { name: 'Labels' }).click();
    // scrolled to the right: the joined cells are rendered, and equal the CSV
    await page.getByTestId('grid').evaluate((g) => {
      g.scrollLeft = g.scrollWidth;
    });
    await cellsMatch(page, file, cols, cols.slice(own.length));

    // a date as in ADSL (ISO), a missing value empty
    const r0 = joinedRows('ADAE', J)[0]!;
    expect(text('adam', 'ADSL.RANDDT', r0['ADSL.RANDDT'])).toMatch(/^\d{4}-\d\d-\d\d$/);

    await joinCols(page, J, false);
    expect(await headerCols(page)).toEqual(own);
    expect((await download(page)).equals(before)).toBe(true);
  });

  for (const table of ['ADTTE', 'ADRS', 'ADTR'])
    test(`${table}: one joined column, all records, a subject`, async ({ page }) => {
      await open(page, `layer=adam&table=${table}&scope=all`);
      await joinCols(page, ['SEX']);
      const own = columnsOf('adam', table);
      const cols = [...own, 'ADSL.SEX'];
      const all = new Set(ADSL.map((r) => r['USUBJID'] as string));
      const file = await download(page);
      expect(file.equals(csv('adam', joinedRows(table, ['SEX'], all), cols))).toBe(true);
      // one subject (opened from its key, the page is not loaded again): their records only
      const s = 'ORVANTA-301-101-0001';
      await page.locator(`[role=gridcell][data-col=USUBJID] >> text="${s}"`).first().click();
      await expect(page.getByTestId('subject-marker')).toBeVisible();
      const one = await download(page);
      expect(one.equals(csv('adam', joinedRows(table, ['SEX'], new Set([s])), cols))).toBe(true);
    });
});

test.describe('filters on a joined column: a subject-level condition on ADSL', () => {
  test('ADAE, SEX F: M = badge = evaluate; a plain ADSL leaf; no record prefix; R records', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADAE');
    await joinCols(page, ['SEX']);
    await menu(page, 'ADSL.SEX', 'filter');
    await expect(pop(page)).toBeVisible();
    await expect(page.getByTestId('filter-list')).toBeFocused();
    await option(page, 'F').click();
    const want = ADSL.filter((r) => r['ITTFL'] === 'Y' && r['SEX'] === 'F').length;
    const recs = joinedRows('ADAE', ['SEX']).filter((r) => r['ADSL.SEX'] === 'F').length;
    await expect(page.getByTestId('filter-count')).toHaveAttribute('data-to', String(want));
    await expect(page.getByTestId('filter-records')).toHaveAttribute('data-records', String(recs));
    await expect(page.getByTestId('filter-records')).toHaveText(
      `Once applied, this table (ADAE) shows ${recs.toLocaleString('en')} records.`,
    );
    await expect(pop(page)).toContainText('Counts: records');
    await page.getByTestId('filter-apply').click();
    await expect(pop(page)).toHaveCount(0);
    await expect.poll(() => badge(page)).toBe(want);
    const g = await groupNow(page);
    expect(g).toEqual({
      v: 1,
      population: 'ITT',
      where: { and: [{ and: [{ field: 'ADSL.SEX', op: 'in', value: ['F'] }] }] },
    });
    expect(count(g)).toBe(want);
    await expect(page.getByTestId('group-tag')).toHaveText(['Sex (SEX): Female']);
    await expect(page.getByTestId('count-line')).toHaveAttribute('data-rows', String(recs));
  });

  test('a joined number is binned as on ADSL: AGE on ADAE, against the engine', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADAE');
    await joinCols(page, ['AGE']);
    await menu(page, 'ADSL.AGE', 'filter');
    // binned as on ADSL: the range of AGE over the whole of ADSL
    const ages = ADSL.map((r) => r['AGE']).filter((v): v is number => typeof v === 'number');
    const width = binWidth(Math.min(...ages), Math.max(...ages), true);
    const r = engine<{ dims: { buckets: { key: unknown; value: number }[] }[] }>({
      v: 1,
      type: 'aggregate',
      source: 'ADAE',
      by: [{ field: 'ADSL.AGE', bins: { width } }],
      metric: { count: 'records' },
    });
    const want = r.dims[0]!.buckets.map((b) => [JSON.stringify(b.key), String(b.value)]);
    const got = await page
      .getByTestId('filter-list')
      .locator('[role=option]')
      .evaluateAll((els) =>
        els.map((e) => [(e as HTMLElement).dataset['key'], (e as HTMLElement).dataset['count']]),
      );
    expect(got).toEqual(want);
    await expect(pop(page)).toContainText('Counts: records');
  });

  test('ADSL SEX, then the joined SEX on ADAE: one tag, replaced; and back again', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADSL');
    await menu(page, 'SEX', 'filter');
    await option(page, 'F').click();
    await page.getByTestId('filter-apply').click();
    await expect(page.getByTestId('group-tag')).toHaveText(['Sex (SEX): Female']);
    await page.getByTestId('table-tabs').getByRole('tab', { name: /ADAE/ }).click();
    await joinCols(page, ['SEX']);
    await menu(page, 'ADSL.SEX', 'filter');
    // it replaces the column's condition: the buckets are counted without it
    await expect(page.getByTestId('filter-note')).toContainText('Sex (SEX): Female');
    await expect(option(page, 'M')).not.toHaveAttribute('data-count', '0');
    await option(page, 'M').click();
    // what the preview says is what the table then shows
    const said = await page.getByTestId('filter-records').getAttribute('data-records');
    await page.getByTestId('filter-apply').click();
    await expect(page.getByTestId('group-tag')).toHaveText(['Sex (SEX): Male']);
    await expect(page.getByTestId('count-line')).toHaveAttribute('data-rows', said!);
    const m = ADSL.filter((r) => r['ITTFL'] === 'Y' && r['SEX'] === 'M').length;
    await expect.poll(() => badge(page)).toBe(m);
    // and the other way: ADSL's own SEX replaces the condition written on ADAE
    await page.getByTestId('table-tabs').getByRole('tab', { name: /ADSL/ }).click();
    await menu(page, 'SEX', 'filter');
    await option(page, 'F').click();
    await page.getByTestId('filter-apply').click();
    await expect(page.getByTestId('group-tag')).toHaveText(['Sex (SEX): Female']);
    expect(((await groupNow(page)) as { where: { and: unknown[] } }).where.and).toHaveLength(1);
  });

  test('a bucket of 0 records but M > 0 (ADAE, SAFFL N): it applies; 0 records; 0 rows', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADAE');
    await joinCols(page, ['SAFFL']);
    await menu(page, 'ADSL.SAFFL', 'filter');
    await expect(option(page, 'N')).toHaveAttribute('data-count', '0');
    await option(page, 'N').click();
    const want = ADSL.filter((r) => r['ITTFL'] === 'Y' && r['SAFFL'] === 'N').length;
    expect(want).toBeGreaterThan(0);
    await expect(page.getByTestId('filter-count')).toHaveAttribute('data-to', String(want));
    await expect(page.getByTestId('filter-records')).toHaveAttribute('data-records', '0');
    await expect(page.getByTestId('filter-records')).toHaveText(
      'Once applied, this table (ADAE) shows 0 records.',
    );
    await expect(page.getByTestId('filter-apply')).toBeEnabled();
    await page.getByTestId('filter-apply').click();
    await expect.poll(() => badge(page)).toBe(want);
    await expect(page.getByTestId('count-line')).toHaveAttribute('data-rows', '0');
  });
});

test.describe('a joined column that is not shown is nowhere', () => {
  test('no distribution request, no group-by option; shown: one request more, an option', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADRS');
    const own = await requests(page);
    // the registered columns of ADRS (USUBJID has none)
    const reg = JSON.parse(readFileSync(new URL('../spec/fields.json', import.meta.url), 'utf8'))
      .fields as { id: string; dataset: string; variable: string }[];
    expect(own).toBe(reg.filter((f) => f.dataset === 'ADRS' && f.variable !== 'USUBJID').length);
    const options = () =>
      page
        .getByTestId('group-by')
        .locator('option')
        .evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value));
    expect((await options()).some((v) => v.startsWith('ADSL.'))).toBe(false);
    await joinCols(page, ['PRIMSITE']);
    expect(await requests(page)).toBe(own + 1);
    expect((await options()).filter((v) => v.startsWith('ADSL.'))).toEqual(['ADSL.PRIMSITE']);
    // grouped by it: rows and subjects per value as in ADSL
    await page.getByTestId('group-by').selectOption('ADSL.PRIMSITE');
    await expect(page.locator('.cl-grid__group').first()).toBeVisible();
    // removed while it groups and sorts: the grouping and the sort go with it
    await menu(page, 'ADSL.PRIMSITE', 'desc');
    await menu(page, 'ADSL.PRIMSITE', 'hide');
    expect(await requests(page)).toBe(own);
    await expect(page.getByTestId('group-by')).toHaveValue('');
    await expect(page.locator('.cl-grid__group')).toHaveCount(0);
    expect((await options()).some((v) => v.startsWith('ADSL.'))).toBe(false);
    // shown again: last, unsorted, not grouped
    await joinCols(page, ['PRIMSITE']);
    expect((await headerCols(page)).at(-1)).toBe('ADSL.PRIMSITE');
    await expect(head(page, 'ADSL.PRIMSITE')).not.toHaveAttribute('aria-sort', /.+/);
  });

  test('"Show all" does not show one; "Restore default columns" removes every one', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADTR');
    await menu(page, 'STUDYID', 'hide');
    await joinCols(page, ['SEX', 'AGE']);
    await page.getByTestId('columns-button').click();
    await page.getByTestId('columns-popover').getByRole('button', { name: 'Show all' }).click();
    await page.keyboard.press('Escape');
    expect(await headerCols(page)).toEqual([...columnsOf('adam', 'ADTR'), 'ADSL.SEX', 'ADSL.AGE']);
    await page.getByTestId('columns-button').click();
    await page.getByTestId('reset-columns').click();
    await page.keyboard.press('Escape');
    expect(await headerCols(page)).toEqual(columnsOf('adam', 'ADTR'));
  });
});

test.describe('column state: in memory only', () => {
  test('another table and back: the joined columns are still there, in their place', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADAE');
    await joinCols(page, ['TRT01P', 'SEX']);
    await menu(page, 'ADSL.TRT01P', 'left');
    const order = await headerCols(page);
    // TRT01P moved one to the left: before the last own column, SEX last
    expect(order.at(-1)).toBe('ADSL.SEX');
    expect(order.at(-3)).toBe('ADSL.TRT01P');
    await page.getByTestId('table-tabs').getByRole('tab', { name: /ADTTE/ }).click();
    await expect(page.getByTestId('grid')).toHaveAttribute('id', 'cl-grid-ADTTE');
    expect((await headerCols(page)).some((c) => c!.startsWith('ADSL.'))).toBe(false);
    await page.getByTestId('table-tabs').getByRole('tab', { name: /ADAE/ }).click();
    await expect(page.getByTestId('grid')).toHaveAttribute('id', 'cl-grid-ADAE');
    expect(await headerCols(page)).toEqual(order);
    // ADSL has no joined columns to offer
    await page.getByTestId('table-tabs').getByRole('tab', { name: /ADSL/ }).click();
    await page.getByTestId('columns-button').click();
    await expect(page.getByTestId('columns-joined')).toHaveCount(0);
  });

  test('a reload starts from the defaults: no joined column', async ({ page }) => {
    await open(page, 'layer=adam&table=ADAE');
    await joinCols(page, ['TRT01P']);
    expect((await headerCols(page)).at(-1)).toBe('ADSL.TRT01P');
    await page.reload();
    await waitForData(page);
    await expect(page.getByTestId('count-line')).toBeVisible({ timeout: 30_000 });
    expect(await headerCols(page)).toEqual(columnsOf('adam', 'ADAE'));
    await page.getByTestId('columns-button').click();
    await expect(page.locator('[data-testid=columns-joined] input:checked')).toHaveCount(0);
  });
});

test.describe('a joined column removed while it sorts or groups', () => {
  const firstKeys = (page: Page) =>
    page
      .locator('[role=row][data-row] [role=gridcell][data-col=USUBJID]')
      .evaluateAll((els) => els.slice(0, 8).map((e) => e.textContent));

  test('sorting: the rows go back to dataset order, and the status line says so', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADAE');
    const before = await download(page);
    const keys = await firstKeys(page);
    await joinCols(page, ['AGE']);
    await menu(page, 'ADSL.AGE', 'desc');
    await expect(head(page, 'ADSL.AGE')).toHaveAttribute('aria-sort', 'descending');
    expect(await firstKeys(page)).not.toEqual(keys);
    await menu(page, 'ADSL.AGE', 'hide');
    await expect(page.getByTestId('grid-live')).toHaveText(
      'Removed ADSL.AGE: the rows are in dataset order again.',
    );
    expect(await firstKeys(page)).toEqual(keys);
    expect((await download(page)).equals(before)).toBe(true);
    // the sort is gone, not only hidden: shown again, the column is not sorted
    await joinCols(page, ['AGE']);
    await expect(head(page, 'ADSL.AGE')).not.toHaveAttribute('aria-sort', /.+/);
    expect(await firstKeys(page)).toEqual(keys);
  });

  test('grouping: the grouping is cancelled, and the status line says so', async ({ page }) => {
    await open(page, 'layer=adam&table=ADAE');
    const before = await download(page);
    await joinCols(page, ['SEX']);
    await page.getByTestId('group-by').selectOption('ADSL.SEX');
    await expect(page.locator('.cl-grid__group')).toHaveCount(2);
    // removed from the Columns popover this time
    await joinCols(page, ['SEX'], false);
    await expect(page.getByTestId('grid-live')).toHaveText(
      'Removed ADSL.SEX: the grouping is cancelled.',
    );
    await expect(page.locator('.cl-grid__group')).toHaveCount(0);
    await expect(page.getByTestId('group-by')).toHaveValue('');
    expect((await download(page)).equals(before)).toBe(true);
    // the grouping is gone, not only hidden: shown again, the column groups nothing
    await joinCols(page, ['SEX']);
    await expect(page.locator('.cl-grid__group')).toHaveCount(0);
    await expect(page.getByTestId('group-by')).toHaveValue('');
  });

  test('grouping, removed from the column menu: not back when shown again', async ({ page }) => {
    await open(page, 'layer=adam&table=ADAE');
    await joinCols(page, ['SEX']);
    await page.getByTestId('group-by').selectOption('ADSL.SEX');
    await expect(page.locator('.cl-grid__group')).toHaveCount(2);
    await menu(page, 'ADSL.SEX', 'hide');
    await expect(page.getByTestId('grid-live')).toHaveText(
      'Removed ADSL.SEX: the grouping is cancelled.',
    );
    await joinCols(page, ['SEX']);
    await expect(page.locator('.cl-grid__group')).toHaveCount(0);
    await expect(page.getByTestId('group-by')).toHaveValue('');
  });

  test('"Restore default columns": the same, in Chinese', async ({ page }) => {
    await open(page, 'layer=adam&table=ADAE', 'zh');
    const before = await download(page);
    await joinCols(page, ['AGE', 'SEX']);
    await menu(page, 'ADSL.AGE', 'asc');
    await page.getByTestId('group-by').selectOption('ADSL.SEX');
    await page.getByTestId('columns-button').click();
    await page.getByTestId('reset-columns').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('grid-live')).toHaveText(
      '已关闭 ADSL.AGE，排序已恢复为数据集顺序。 已关闭 ADSL.SEX，分组已取消。',
    );
    await expect(page.getByTestId('group-by')).toHaveValue('');
    expect((await download(page)).equals(before)).toBe(true);
    // shown again: neither the sort nor the grouping comes back
    await joinCols(page, ['AGE', 'SEX']);
    await expect(page.locator('.cl-grid__group')).toHaveCount(0);
    await expect(page.getByTestId('group-by')).toHaveValue('');
    await expect(head(page, 'ADSL.AGE')).not.toHaveAttribute('aria-sort', /.+/);
    expect((await download(page)).subarray(0, 200).toString()).toContain('ADSL.AGE');
  });
});

test.describe('375 wide and by keys', () => {
  test('375 with joined columns: no sideways page; Tab reaches the "From ADSL" list', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await open(page, 'layer=adam&table=ADAE');
    await page.getByTestId('columns-button').click();
    await page.getByTestId('columns-popover').getByRole('button', { name: 'Show all' }).focus();
    let reached = false;
    for (let i = 0; i < 40 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(
        () => !!document.activeElement?.closest('[data-testid=columns-joined]'),
      );
    }
    expect(reached).toBe(true);
    await page.keyboard.press('Escape');
    await joinCols(page, ['PRIMSITE', 'DCTREAS', 'TRT01P']);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0);
  });

  test('keys only: show a joined column, group by it, filter it and apply', async ({ page }) => {
    await open(page, 'layer=adam&table=ADAE');
    await page.getByTestId('columns-button').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('columns-popover')).toBeVisible();
    const box = page.locator('[data-testid=columns-joined] input[data-col="ADSL.SEX"]');
    for (let i = 0; i < 120; i++) {
      if (await box.evaluate((e) => e === document.activeElement)) break;
      await page.keyboard.press('Tab');
    }
    await expect(box).toBeFocused();
    await page.keyboard.press('Space');
    await expect(box).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('columns-popover')).toHaveCount(0);
    await expect(page.getByTestId('columns-button')).toBeFocused();
    // to the header by keys, then the column menu: group by this column
    await toHeader(page, 'ADSL.SEX');
    await page.keyboard.press('Shift+F10');
    await expect(page.locator('[data-testid=column-menu]:focus-within')).toHaveCount(1);
    await page.keyboard.press('g');
    await expect(page.locator('[data-testid=column-menu] [data-action=group]')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('group-by')).toHaveValue('ADSL.SEX');
    const groups = page.locator('.cl-grid__group');
    await expect(groups).toHaveCount(2);
    // the filter from the menu, a value by Space, Enter applies
    await toHeader(page, 'ADSL.SEX');
    await page.keyboard.press('Shift+F10');
    await expect(page.locator('[data-testid=column-menu]:focus-within')).toHaveCount(1);
    // "About this variable" is the last item, the filter the one before it
    await page.keyboard.press('End');
    await expect(page.locator('[data-testid=column-menu] [data-action=about]')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('[data-testid=column-menu] [data-action=filter]')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('filter-list')).toBeFocused();
    await page.keyboard.press('Home');
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    await expect(pop(page)).toHaveCount(0);
    const want = ADSL.filter((r) => r['ITTFL'] === 'Y' && r['SEX'] === 'F').length;
    await expect.poll(() => badge(page)).toBe(want);
    await expect(page.getByTestId('group-tag')).toHaveText(['Sex (SEX): Female']);
  });
});

test('About a joined variable: as in ADSL, joined by USUBJID; lineage of ADSL.<name>', async ({
  page,
}) => {
  await open(page, 'layer=adam&table=ADTTE');
  await joinCols(page, ['TRT01P']);
  await menu(page, 'ADSL.TRT01P', 'about');
  const about = page.getByTestId('about-variable');
  await expect(about.getByTestId('about-joined')).toContainText('Joined from ADSL by USUBJID');
  const onTable = await about.locator('dl').innerText();
  await page.keyboard.press('Escape');
  await page.getByTestId('table-tabs').getByRole('tab', { name: /ADSL/ }).click();
  await menu(page, 'TRT01P', 'about');
  await expect(about).toBeVisible();
  expect(await about.locator('dl').innerText()).toBe(onTable);
  await expect(about.locator('.cl-lin')).toContainText('ADSL.TRT01P');
});

test('set by the console: a group on a joined field reads as an ADSL one', async ({ page }) => {
  await open(page, 'layer=adam&table=ADAE');
  expect(
    await setGroup(page, {
      v: 1,
      population: 'ITT',
      where: { and: [{ and: [{ field: 'ADSL.SEX', op: 'in', value: ['M'] }] }] },
    }),
  ).toBe(true);
  await expect(page.getByTestId('group-tag')).toHaveText(['Sex (SEX): Male']);
});

/** The Columns popover's box against its button and the window. */
async function popoverFits(page: Page, what: string) {
  const vw = page.viewportSize()!.width;
  const pop = page.getByTestId('columns-popover');
  await expect(pop).toBeVisible();
  // its opening animation done
  await expect.poll(() => pop.evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
  const pb = (await pop.boundingBox())!;
  const bb = (await page.getByTestId('columns-button').boundingBox())!;
  expect(pb.x, `${what}: left`).toBeGreaterThanOrEqual(8 - 0.5);
  expect(pb.x + pb.width, `${what}: right`).toBeLessThanOrEqual(vw - 8 + 0.5);
  expect(Math.abs(pb.width - Math.min(360, vw - 16)), `${what}: width ${pb.width}`).toBeLessThan(
    1.01,
  );
  expect(pb.y, `${what}: below the button`).toBeGreaterThanOrEqual(bb.y + bb.height - 0.5);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
    `${what}: sideways page`,
  ).toBe(0);
}
const truncated = (page: Page) =>
  page
    .getByTestId('columns-popover')
    .locator('.cl-colpop__label')
    .evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).length);

test.describe('the Columns popover: its own width, inside the window, below its button (U1)', () => {
  for (const width of [375, 768, 820, 900, 1024, 1440])
    for (const locale of ['en', 'ja', 'zh'])
      test(`${width} wide, ${locale}: ADSL and ADAE, with and without hidden columns`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        for (const table of ['ADSL', 'ADAE']) {
          await open(page, `layer=adam&table=${table}`, locale);
          await page.getByTestId('columns-button').click();
          await popoverFits(page, `${table}`);
          // two columns hidden: the button carries the "N hidden" mark
          const boxes = page.getByTestId('columns-popover').locator('.cl-colpop__list').first();
          for (const i of [2, 3]) await boxes.locator('input').nth(i).uncheck();
          await page.keyboard.press('Escape');
          await expect(page.getByTestId('columns-button').locator('.cl-tbtn__n')).toBeVisible();
          await page.getByTestId('columns-button').click();
          await popoverFits(page, `${table}, 2 hidden`);
          await page.keyboard.press('Escape');
        }
      });

  test('768 wide cuts as many labels as 1440 wide', async ({ page }) => {
    const cut: number[] = [];
    for (const width of [1440, 768]) {
      await page.setViewportSize({ width, height: 900 });
      await open(page, 'layer=adam&table=ADAE');
      await page.getByTestId('columns-button').click();
      await expect(page.getByTestId('columns-popover')).toBeVisible();
      cut.push(await truncated(page));
    }
    expect(cut[1]).toBe(cut[0]);
  });

  for (const width of [768, 375])
    test(`${width} × 500: below the button, the list scrolls to its last item, reached by keys`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 500 });
      await open(page, 'layer=adam&table=ADAE');
      await page.getByTestId('columns-button').click();
      await popoverFits(page, `${width} × 500`);
      const pop = page.getByTestId('columns-popover');
      expect(await pop.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
      const last = pop.locator('input').last();
      await pop.getByRole('button', { name: 'Show all' }).focus();
      for (let i = 0; i < 120; i++) {
        if (await last.evaluate((e) => e === document.activeElement)) break;
        await page.keyboard.press('Tab');
      }
      await expect(last).toBeFocused();
      const lb = (await last.boundingBox())!;
      const pb = (await pop.boundingBox())!;
      expect(lb.y).toBeGreaterThanOrEqual(pb.y - 1);
      expect(lb.y + lb.height).toBeLessThanOrEqual(pb.y + pb.height + 1);
      expect(pb.y + pb.height).toBeLessThanOrEqual(500);
    });
});

test.describe('copy includes the joined values (T1)', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });
  /** A block from the last own column to the last joined one, two rows, by keys; copied. */
  async function copyBlock(page: Page) {
    const grid = page.getByTestId('grid');
    await grid.focus();
    await page.keyboard.press('ControlOrMeta+Home');
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(page.locator('[role=gridcell][aria-selected=true]')).toHaveCount(6);
    await page.keyboard.press('ControlOrMeta+c');
  }
  const want = (rows: Row[], cols: string[]) =>
    rows
      .slice(0, 2)
      .map((r) => cols.map((c) => text('adam', c, r[c])).join('\t'))
      .join('\n');

  test('ADAE, current group: own and joined cells', async ({ page }) => {
    await open(page, 'layer=adam&table=ADAE');
    await joinCols(page, ['AGE', 'SEX']);
    await copyBlock(page);
    const own = columnsOf('adam', 'ADAE');
    const cols = [own.at(-1)!, 'ADSL.AGE', 'ADSL.SEX'];
    const w = want(joinedRows('ADAE', ['AGE', 'SEX']), cols);
    expect(w).toMatch(/\t\d+\t[FM]\n/);
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(w);
  });

  test('ADRS, one subject selected', async ({ page }) => {
    await open(page, 'layer=adam&table=ADRS');
    await joinCols(page, ['TRT01P', 'PRIMSITE']);
    const s = 'ORVANTA-301-101-0002';
    await page.locator(`[role=gridcell][data-col=USUBJID] >> text="${s}"`).first().click();
    await expect(page.getByTestId('subject-marker')).toBeVisible();
    await page
      .getByTestId('panel-close')
      .click()
      .catch(() => {});
    await copyBlock(page);
    const own = columnsOf('adam', 'ADRS');
    const cols = [own.at(-1)!, 'ADSL.TRT01P', 'ADSL.PRIMSITE'];
    const w = want(joinedRows('ADRS', ['TRT01P', 'PRIMSITE'], new Set([s])), cols);
    expect(w.split('\n')[0]!.split('\t')[1]).not.toBe('');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(w);
  });
});

test('the "from ADSL" mark is read after a comma, in three languages (L2)', async ({ page }) => {
  const mark = { en: ', from ADSL', zh: ', 来自 ADSL', ja: ', ADSL より' };
  for (const [locale, m] of Object.entries(mark)) {
    await open(page, 'layer=adam&table=ADTTE', locale);
    await joinCols(page, ['SEX']);
    const label = head(page, 'ADSL.SEX').locator('.cl-grid__hlabel');
    expect(await label.evaluate((e) => e.textContent)).toContain(m);
  }
});

test.describe('a joined date has the periods of the ADSL tab (R1-T1)', () => {
  const labels = (page: Page) =>
    page
      .getByTestId('filter-list')
      .locator('[role=option]:not([data-key="null"]) .cl-filter__label')
      .allTextContents();
  const QUARTER = /^\d{4}-\d\d – \d{4}-\d\d$/;
  const MONTH = /^\d{4}-\d\d$/;
  const CASES = [
    { table: 'ADTTE', name: 'LSTALVDT', period: QUARTER },
    { table: 'ADAE', name: 'RANDDT', period: MONTH },
  ];
  for (const scope of ['group', 'all'] as const)
    for (const { table, name, period } of CASES)
      test(`${table} ${name}, ${scope === 'group' ? 'current group' : 'all records'}`, async ({
        page,
      }) => {
        await open(page, `layer=adam&table=${table}`);
        if (scope === 'all')
          await page
            .getByTestId('scope-switch')
            .getByRole('button', { name: 'All records' })
            .click();
        await joinCols(page, [name]);
        await menu(page, `ADSL.${name}`, 'filter');
        const joined = await labels(page);
        await page.keyboard.press('Escape');
        await page.getByTestId('table-tabs').getByRole('tab', { name: /ADSL/ }).click();
        await expect(page.getByTestId('grid')).toHaveAttribute('id', 'cl-grid-ADSL');
        await menu(page, name, 'filter');
        const own = await labels(page);
        expect(joined.length).toBeGreaterThan(1);
        for (const l of joined) expect(l, `${table} ${name}`).toMatch(period);
        // the buckets cover every subject of the group: the same periods as on ADSL
        expect(joined).toEqual(own);
      });
});
