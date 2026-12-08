import type { Page } from '@playwright/test';
import { expect, int, test, waitForData, tagTexts } from './fixtures';
import { columnsOf, rowsOf, text } from './grid-oracle';

/**
 * The column filters of the data page: the header distributions, the filter popover, and the
 * three ways the page writes the current group (Apply, removing a tag, restoring the default).
 * Every count is checked three ways: the preview's M, the group badge, the count line, and a
 * count written here straight from the ADaM rows (./grid-oracle.ts, no page or engine code).
 */

type Row = Record<string, string | number | null>;
const ADSL = rowsOf('adam', 'ADSL') as Row[];
const ITT = ADSL.filter((r) => r['ITTFL'] === 'Y');
/** Subjects of ITT whose ADSL row passes. */
const naive = (keep: (r: Row) => boolean, base: Row[] = ITT) => base.filter(keep).length;
/** Subjects of ITT with at least one record of a dataset that passes. */
function naiveRecords(table: string, keep: (r: Row) => boolean, base: Row[] = ITT) {
  const ids = new Set(base.map((r) => r['USUBJID']));
  const recs = (rowsOf('adam', table) as Row[]).filter((r) => ids.has(r['USUBJID']) && keep(r));
  return { subjects: new Set(recs.map((r) => r['USUBJID'])).size, records: recs.length };
}
const iso = (col: string, v: Row[string] | undefined) => text('adam', col, v ?? null);

async function open(page: Page, query = '', locale = 'en') {
  await page.goto(`/${locale}/data/${query ? `?${query}` : ''}`);
  await waitForData(page);
  await expect(page.getByTestId('count-line')).toBeVisible({ timeout: 30_000 });
}
const badge = async (page: Page) => int(await page.getByTestId('group-current').textContent());
const stored = (page: Page) =>
  page.evaluate(() => ({
    group: (
      window as unknown as { cancerlens: { group: { get(): unknown } } }
    ).cancerlens.group.get(),
    raw: localStorage.getItem('cl-group'),
  }));
const setGroup = (page: Page, g: unknown) =>
  page.evaluate(
    (x) =>
      (
        window as unknown as { cancerlens: { group: { set(g: unknown): boolean } } }
      ).cancerlens.group.set(x),
    g,
  );
const head = (page: Page, col: string) => page.locator(`[role=columnheader][data-col="${col}"]`);
const chart = (page: Page, col: string) => head(page, col).locator('.cl-grid__hdist > *').first();
const pop = (page: Page) => page.getByTestId('filter-popover');
const list = (page: Page) => page.getByTestId('filter-list');
const option = (page: Page, key: unknown) =>
  list(page).locator(`[role=option][data-key='${JSON.stringify(key)}']`);
const selectedKeys = (page: Page) =>
  list(page)
    .locator('[role=option][aria-selected=true]')
    .evaluateAll((els) => els.map((e) => JSON.parse((e as HTMLElement).dataset['key']!)));

/** The grid's active cell to a column header, by keys only. */
async function toHeader(page: Page, col: string) {
  const grid = page.getByTestId('grid');
  // the grid must hold the focus before the keys: a menu or list closing just before may hand the
  // focus back a moment later, and Ctrl+Home would go to that element instead (Step 22 T-5)
  await grid.focus();
  await expect(grid).toBeFocused();
  const cols = await page
    .locator('[role=columnheader]')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset['col']));
  const i = cols.indexOf(col);
  await page.keyboard.press('ControlOrMeta+Home');
  await expect(grid).toHaveAttribute('aria-activedescendant', /-r0c0$/);
  await page.keyboard.press('ArrowUp');
  for (let k = 0; k < i; k++) await page.keyboard.press('ArrowRight');
  await expect(grid).toHaveAttribute('aria-activedescendant', new RegExp(`-h${i}$`));
}
/** Open a column's filter from the column menu, by keys only. */
async function filterByKeys(page: Page, col: string) {
  await toHeader(page, col);
  await page.keyboard.press('Shift+F10');
  await expect(page.locator('[data-testid=column-menu]:focus-within')).toHaveCount(1);
  // "Fit to content" comes first by its letter; the filter is the second F
  await page.keyboard.press('f');
  await expect(page.locator('[data-testid=column-menu] [data-action=auto]')).toBeFocused();
  await page.keyboard.press('f');
  await expect(page.locator('[data-testid=column-menu] [data-action=filter]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(list(page)).toBeFocused();
}
/** Keys: move to an option by its position, from the first. */
async function keyTo(page: Page, index: number) {
  await page.keyboard.press('Home');
  for (let k = 0; k < index; k++) await page.keyboard.press('ArrowDown');
}
const optionKeys = (page: Page) =>
  list(page)
    .locator('[role=option]')
    .evaluateAll((els) => els.map((e) => JSON.parse((e as HTMLElement).dataset['key']!)));

/** The preview's M, then Apply (by mouse or Enter): badge = M = count line = `want`. */
async function applyAndCheck(page: Page, want: number, by: 'mouse' | 'keys') {
  const m = Number(await page.getByTestId('filter-count').getAttribute('data-to'));
  expect(m).toBe(want);
  if (by === 'mouse') await page.getByTestId('filter-apply').click();
  else await page.keyboard.press('Enter');
  await expect(pop(page)).toHaveCount(0);
  await expect.poll(() => badge(page)).toBe(want);
  await expect(page.getByTestId('count-line')).toHaveAttribute('data-subjects', String(want));
  await expect(page.getByTestId('grid-live')).toContainText(`→ ${want}`);
  return m;
}

test.describe('a filter per kind, by mouse and by keys: badge = M = count line = the data', () => {
  test('category by mouse: a click on the header bar of F', async ({ page }) => {
    await open(page);
    // the first of two bars: F
    const c = chart(page, 'SEX');
    const box = (await c.boundingBox())!;
    await c.click({ position: { x: box.width / 4, y: box.height / 2 } });
    await expect(pop(page)).toBeVisible();
    expect(await selectedKeys(page)).toEqual(['F']);
    await applyAndCheck(
      page,
      naive((r) => r['SEX'] === 'F'),
      'mouse',
    );
    await expect.poll(() => tagTexts(page)).toEqual(['Sex: Female']);
    // the focus is back on the grid, on the column's header
    await expect(page.getByTestId('grid')).toBeFocused();
    const i = (await page.locator('[role=columnheader]').allTextContents()).findIndex((t) =>
      t.startsWith('Sex'),
    );
    await expect(page.getByTestId('grid')).toHaveAttribute(
      'aria-activedescendant',
      new RegExp(`-h${i}$`),
    );
  });

  test('category by keys: SEX M', async ({ page }) => {
    await open(page);
    await filterByKeys(page, 'SEX');
    await keyTo(page, 1);
    await page.keyboard.press('Space');
    await applyAndCheck(
      page,
      naive((r) => r['SEX'] === 'M'),
      'keys',
    );
  });

  test('ordinal by keys: ECOG 1 and 2 (Space, Shift+Down, Enter)', async ({ page }) => {
    await open(page);
    await filterByKeys(page, 'ECOGBL');
    await keyTo(page, 1);
    await page.keyboard.press('Space');
    await page.keyboard.press('Shift+ArrowDown');
    expect(await selectedKeys(page)).toEqual([1, 2]);
    await applyAndCheck(
      page,
      naive((r) => r['ECOGBL'] === 1 || r['ECOGBL'] === 2),
      'keys',
    );
    await expect.poll(() => tagTexts(page)).toEqual(['ECOG performance status: ECOG 1–ECOG 2']);
  });

  test('a value nobody in the group has: M is 0 and Apply stays off', async ({ page }) => {
    await open(page);
    await filterByKeys(page, 'ECOGBL');
    await keyTo(page, 2);
    await page.keyboard.press('Space');
    expect(naive((r) => r['ECOGBL'] === 2)).toBe(0);
    await expect(page.getByTestId('filter-count')).toHaveAttribute('data-to', '0');
    await expect(page.getByTestId('filter-status')).toHaveText(
      'No subject of the current group matches, so there is nothing to apply.',
    );
    await expect(page.getByTestId('filter-apply')).toBeDisabled();
    const before = await stored(page);
    await page.keyboard.press('Enter');
    await expect(pop(page)).toBeVisible();
    expect(await stored(page)).toEqual(before);
  });

  test('ordinal by mouse: stage III and IV', async ({ page }) => {
    await open(page);
    await chart(page, 'STAGEDX').click();
    // a click on the header chart may land on a bar, which comes selected: start from none
    for (const k of await selectedKeys(page)) await option(page, k).click();
    await option(page, 'III').click();
    await option(page, 'IV').click({ modifiers: ['Shift'] });
    expect(await selectedKeys(page)).toEqual(['III', 'IV']);
    await applyAndCheck(
      page,
      naive((r) => r['STAGEDX'] === 'III' || r['STAGEDX'] === 'IV'),
      'mouse',
    );
  });

  test('flag by mouse: liver metastases Y', async ({ page }) => {
    await open(page);
    await chart(page, 'LIVMETFL').click();
    for (const k of await selectedKeys(page)) await option(page, k).click();
    await option(page, 'Y').click();
    await applyAndCheck(
      page,
      naive((r) => r['LIVMETFL'] === 'Y'),
      'mouse',
    );
  });

  test('flag by keys: deaths N on a Y / null flag (null is the "no")', async ({ page }) => {
    await open(page);
    await filterByKeys(page, 'DTHFL');
    // a Y / null flag has no missing bucket
    expect(await optionKeys(page)).toEqual(['Y', 'N']);
    await keyTo(page, 1);
    await page.keyboard.press('Space');
    await applyAndCheck(
      page,
      naive((r) => r['DTHFL'] !== 'Y'),
      'keys',
    );
  });

  test('number by keys: age 60 to 70 (two bins of 5)', async ({ page }) => {
    await open(page);
    await filterByKeys(page, 'AGE');
    const keys = await optionKeys(page);
    await keyTo(page, keys.indexOf(12));
    await page.keyboard.press('Space');
    await page.keyboard.press('Shift+ArrowDown');
    expect(await selectedKeys(page)).toEqual([12, 13]);
    await applyAndCheck(
      page,
      naive((r) => (r['AGE'] as number) >= 60 && (r['AGE'] as number) < 70),
      'keys',
    );
    await expect.poll(() => tagTexts(page)).toEqual(['Age: 60 ≤ … < 70']);
  });

  test('number by mouse: a drag across header bars is the first selection', async ({ page }) => {
    await open(page);
    const c = chart(page, 'BSLD');
    await c.scrollIntoViewIfNeeded();
    const box = (await c.boundingBox())!;
    const n = Number(await c.getAttribute('data-bars'));
    const x = (i: number) => box.x + ((i + 0.5) * box.width) / n;
    await page.mouse.move(x(2), box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(x(4), box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(pop(page)).toBeVisible();
    const keys = await selectedKeys(page);
    expect(keys).toHaveLength(3);
    expect(keys[2] - keys[0]).toBe(2);
    // the bins of BSLD are 20 wide (19 to 275 over the whole table)
    const lo = keys[0] * 20;
    const hi = (keys[2] + 1) * 20;
    // the drag neither moved nor sorted the column
    await expect(page.locator('[role=columnheader][aria-sort]')).toHaveCount(0);
    await applyAndCheck(
      page,
      naive((r) => typeof r['BSLD'] === 'number' && r['BSLD'] >= lo && r['BSLD'] < hi),
      'mouse',
    );
  });

  test('date by mouse: three months of randomization (click, Shift+click)', async ({ page }) => {
    await open(page);
    await chart(page, 'RANDDT').click();
    for (const k of await selectedKeys(page)) await option(page, k).click();
    await option(page, '2023-01-01').click();
    await option(page, '2023-03-01').click({ modifiers: ['Shift'] });
    expect(await selectedKeys(page)).toEqual(['2023-01-01', '2023-02-01', '2023-03-01']);
    await applyAndCheck(
      page,
      naive(
        (r) =>
          iso('RANDDT', r['RANDDT']) >= '2023-01-01' && iso('RANDDT', r['RANDDT']) <= '2023-03-31',
      ),
      'mouse',
    );
  });

  test('date by keys: the first month of treatment', async ({ page }) => {
    await open(page);
    await filterByKeys(page, 'TRTSDT');
    const first = (await optionKeys(page))[0] as string;
    await keyTo(page, 0);
    await page.keyboard.press('Space');
    const month = first.slice(0, 7);
    await applyAndCheck(
      page,
      naive((r) => iso('TRTSDT', r['TRTSDT']).startsWith(month)),
      'keys',
    );
  });
});

test.describe('records, missing values, replace, remove, reset', () => {
  test('ADAE toxicity grade 3-5: records and subjects; the table shows all their records', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADAE');
    await filterByKeys(page, 'ATOXGRN');
    await keyTo(page, 2);
    await page.keyboard.press('Space');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    expect(await selectedKeys(page)).toEqual([3, 4, 5]);
    const want = naiveRecords('ADAE', (r) => (r['ATOXGRN'] as number) >= 3);
    await expect(page.getByTestId('filter-records')).toHaveAttribute(
      'data-records',
      String(want.records),
    );
    await applyAndCheck(page, want.subjects, 'keys');
    // every record of those subjects, not only the grade 3-5 ones
    const ids = new Set(
      (rowsOf('adam', 'ADAE') as Row[])
        .filter((r) => (r['ATOXGRN'] as number) >= 3)
        .map((r) => r['USUBJID']),
    );
    const itt = new Set(ITT.map((r) => r['USUBJID']));
    await expect(page.getByTestId('count-line')).toHaveAttribute(
      'data-rows',
      String(
        (rowsOf('adam', 'ADAE') as Row[]).filter(
          (r) => ids.has(r['USUBJID']) && itt.has(r['USUBJID']),
        ).length,
      ),
    );
    await expect.poll(() => tagTexts(page)).toEqual(['ADAE ≥ 1 record: Grade: 3–5']);
  });

  test('a value and the missing bucket together', async ({ page }) => {
    await open(page);
    await chart(page, 'DCTREAS').click();
    for (const k of await selectedKeys(page)) await option(page, k).click();
    await option(page, 'PROGRESSIVE DISEASE').click();
    await option(page, null).click();
    await applyAndCheck(
      page,
      naive((r) => r['DCTREAS'] === 'PROGRESSIVE DISEASE' || r['DCTREAS'] === null),
      'mouse',
    );
    await expect
      .poll(() => tagTexts(page))
      .toEqual(['Reason for stopping treatment: Progressive disease or missing']);
  });

  test('AGE 60-69, then the filter again: other ages are there and replace it', async ({
    page,
  }) => {
    await open(page);
    const age = (lo: number, hi: number) => (r: Row) =>
      (r['AGE'] as number) >= lo && (r['AGE'] as number) < hi;
    await filterByKeys(page, 'AGE');
    let keys = await optionKeys(page);
    await keyTo(page, keys.indexOf(12));
    await page.keyboard.press('Space');
    await page.keyboard.press('Shift+ArrowDown');
    await applyAndCheck(page, naive(age(60, 70)), 'keys');
    // the header now has only the two bins of the group
    await expect(chart(page, 'AGE')).toHaveAttribute('data-bars', '2');
    await chart(page, 'AGE').click();
    await expect(page.getByTestId('filter-note')).toContainText(
      'This replaces the column’s condition: Age (AGE): 60 ≤ … < 70',
    );
    keys = await optionKeys(page);
    expect(keys).toContain(8);
    expect(keys).toContain(15);
    // counted without the old condition: the 70-74 bin has its ITT subjects
    await expect(option(page, 14)).toHaveAttribute('data-count', String(naive(age(70, 75))));
    for (const k of await selectedKeys(page)) await option(page, k).click();
    await option(page, 14).click();
    await option(page, 15).click({ modifiers: ['Shift'] });
    await applyAndCheck(page, naive(age(70, 80)), 'mouse');
    await expect.poll(() => tagTexts(page)).toEqual(['Age: 70 ≤ … < 80']);
  });

  test('the same column again replaces its condition; a tag removed; the default restored', async ({
    page,
  }) => {
    await open(page);
    const age = (lo: number, hi: number) => (r: Row) =>
      (r['AGE'] as number) >= lo && (r['AGE'] as number) < hi;
    await filterByKeys(page, 'AGE');
    let keys = await optionKeys(page);
    await keyTo(page, keys.indexOf(12));
    await page.keyboard.press('Space');
    await applyAndCheck(page, naive(age(60, 65)), 'keys');
    await filterByKeys(page, 'SEX');
    await keyTo(page, 0);
    await page.keyboard.press('Space');
    await applyAndCheck(
      page,
      naive((r) => age(60, 65)(r) && r['SEX'] === 'F'),
      'keys',
    );
    // AGE again: it says it replaces, and counts without its own condition (every bin is there)
    await filterByKeys(page, 'AGE');
    await expect(page.getByTestId('filter-note')).toContainText(
      'This replaces the column’s condition: Age (AGE): 60 ≤ … < 65',
    );
    keys = await optionKeys(page);
    expect(keys.length).toBeGreaterThan(5);
    await keyTo(page, keys.indexOf(8));
    await page.keyboard.press('Space');
    await page.keyboard.press('Shift+ArrowDown');
    await applyAndCheck(
      page,
      naive((r) => age(40, 50)(r) && r['SEX'] === 'F'),
      'keys',
    );
    await expect.poll(() => tagTexts(page)).toEqual(['Age: 40 ≤ … < 50', 'Sex: Female']);
    const g = (await stored(page)).group as { where: { and: unknown[] } };
    expect(g.where.and).toHaveLength(2);
    // remove the AGE tag: only SEX is left
    await page.getByTestId('group-tag-remove').first().click();
    await expect.poll(() => badge(page)).toBe(naive((r) => r['SEX'] === 'F'));
    await expect.poll(() => tagTexts(page)).toEqual(['Sex: Female']);
    await expect(page.getByTestId('grid-live')).toContainText('Removed: Age');
    await expect(page.getByTestId('grid-live')).not.toContainText('(AGE)');
    // remove the last one: { and: [] }, the whole population
    await page.getByTestId('group-tag-remove').click();
    await expect.poll(() => badge(page)).toBe(ITT.length);
    expect(((await stored(page)).group as { where: unknown }).where).toEqual({ and: [] });
    // the default group is the same group: nothing to restore
    await expect(page.getByTestId('group-reset')).toHaveCount(0);
    await filterByKeys(page, 'SEX');
    await keyTo(page, 0);
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    await page.getByTestId('group-reset').click();
    await expect.poll(() => badge(page)).toBe(ITT.length);
    await expect(page.getByTestId('group-tag')).toHaveCount(0);
    await expect(page.getByTestId('group-population')).toHaveText(/ITT/);
  });
});

test.describe('only the current group can be filtered', () => {
  test('all records: the distribution is read only and counts every screened subject', async ({
    page,
  }) => {
    await open(page, 'scope=all');
    await chart(page, 'SEX').click();
    await expect(pop(page)).toHaveAttribute('data-mode', 'all');
    await expect(page.getByTestId('filter-note')).toContainText('Switch the rows to');
    await expect(page.getByTestId('filter-apply')).toHaveCount(0);
    await expect(list(page).locator('[role=option][aria-disabled=true]')).toHaveCount(3);
    // a press on a value of a read-only list selects nothing (aria-disabled: forced click)
    await option(page, 'F').click({ force: true });
    await page.keyboard.press('Space');
    await expect(list(page).locator('[aria-selected=true]')).toHaveCount(0);
    await expect(option(page, 'F')).toHaveAttribute(
      'data-count',
      String(ADSL.filter((r) => r['SEX'] === 'F').length),
    );
    await page.keyboard.press('Escape');
    await expect(pop(page)).toHaveCount(0);
  });

  test('a selected subject: read only, from the menu too', async ({ page }) => {
    await open(page, 'layer=adam&table=ADTR&subject=ORVANTA-301-101-0001');
    await page.locator('[role=columnheader][data-col=AVISIT] .cl-grid__menu').click();
    await page.getByTestId('column-menu').locator('[data-action=filter]').click();
    await expect(pop(page)).toHaveAttribute('data-mode', 'subject');
    await expect(page.getByTestId('filter-apply')).toHaveCount(0);
    const sum = await list(page)
      .locator('[role=option]')
      .evaluateAll((els) =>
        els.reduce((s, e) => s + Number((e as HTMLElement).dataset['count']), 0),
      );
    expect(sum).toBe(
      (rowsOf('adam', 'ADTR') as Row[]).filter((r) => r['USUBJID'] === 'ORVANTA-301-101-0001')
        .length,
    );
  });

  test('an unregistered column has no distribution and no filter; About says why', async ({
    page,
  }) => {
    await open(page);
    await expect(head(page, 'STUDYID').locator('.cl-grid__hdist > *')).toHaveCount(0);
    await page.locator('[role=columnheader][data-col=STUDYID] .cl-grid__menu').click();
    await expect(page.getByTestId('column-menu').locator('[data-action=filter]')).toHaveAttribute(
      'data-disabled',
      '',
    );
    await page.getByTestId('column-menu').locator('[data-action=about]').click();
    await expect(page.getByTestId('not-filterable')).toContainText(
      'Only variables registered as searchable fields can be filtered',
    );
  });
});

test.describe('the page writes the current group in three ways only', () => {
  test('opening, brushing, cancelling, Escape, layers, tables, sort, grouping, a subject and export leave it alone', async ({
    page,
  }) => {
    await open(page);
    await setGroup(page, {
      v: 1,
      population: 'ITT',
      where: { and: [{ field: 'ADSL.SEX', op: 'in', value: ['F'] }] },
    });
    const before = await stored(page);
    expect(before.raw).not.toBeNull();
    const same = async (what: string) => expect(await stored(page), what).toEqual(before);
    // a filter opened, changed and cancelled
    await chart(page, 'AGE').click();
    await option(page, (await optionKeys(page))[1]).click();
    await page.getByTestId('filter-cancel').click();
    await same('cancel');
    // a drag on a header, then Escape
    const c = chart(page, 'ECOGBL');
    await c.scrollIntoViewIfNeeded();
    const box = (await c.boundingBox())!;
    await page.mouse.move(box.x + 2, box.y + 5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 2, box.y + 5, { steps: 3 });
    await page.mouse.up();
    await expect(pop(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(pop(page)).toHaveCount(0);
    await same('brush + Escape');
    // the keyboard path, Escape: focus back on the header cell
    await filterByKeys(page, 'RACE');
    await page.keyboard.press('Space');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('grid')).toBeFocused();
    await expect(page.getByTestId('grid')).toHaveAttribute(
      'aria-activedescendant',
      new RegExp(`-h${columnsOf('adam', 'ADSL').indexOf('RACE')}$`),
    );
    await same('keys + Escape');
    // sort, group, export, tables, layers, a subject, scope
    await head(page, 'AGE').locator('.cl-grid__hlabel').click();
    await page.getByTestId('group-by').selectOption('SEX');
    await Promise.all([page.waitForEvent('download'), page.getByTestId('export-csv').click()]);
    await page.locator('[role=tab][data-table=ADAE]').click();
    await page.getByTestId('layer-switch').getByRole('button', { name: 'SDTM' }).click();
    await page.getByTestId('layer-switch').getByRole('button', { name: 'ADaM' }).click();
    await page.getByTestId('scope-switch').getByRole('button', { name: 'All records' }).click();
    // ADSL is grouped now (collapsed): a subject from another table
    await page.locator('[role=tab][data-table=ADTTE]').click();
    await page.locator('.cl-grid__subject').first().click();
    await expect(page.getByTestId('subject-panel')).toBeVisible();
    await same('everything else');
  });

  test('a filter survives a reload and counts the same on the Charts page', async ({ page }) => {
    await open(page);
    await filterByKeys(page, 'RASSTAT');
    await keyTo(page, 0);
    await page.keyboard.press('Space');
    const want = naive((r) => r['RASSTAT'] === 'WILD-TYPE');
    await applyAndCheck(page, want, 'keys');
    await page.reload();
    await waitForData(page);
    await expect.poll(() => badge(page)).toBe(want);
    await expect.poll(() => tagTexts(page)).toEqual(['RAS status: Wild-type']);
    await page
      .getByRole('navigation', { name: 'Modules' })
      .getByRole('link', { name: 'Charts' })
      .click();
    await expect(page.getByTestId('group-current')).toHaveText(String(want));
  });

  test('a group 12 levels deep cannot take another condition: TOO_DEEP, the group unchanged', async ({
    page,
  }) => {
    await open(page);
    let w: unknown = { field: 'ADSL.AGE', op: 'between', value: { min: 18 } };
    for (let i = 0; i < 11; i++) w = { or: [w] };
    expect(await setGroup(page, { v: 1, population: 'ITT', where: w })).toBe(true);
    const before = await stored(page);
    await filterByKeys(page, 'SEX');
    await keyTo(page, 0);
    await page.keyboard.press('Space');
    await expect(page.getByTestId('filter-status')).toContainText(
      'nests conditions as deeply as it can',
    );
    // an error line says so with a sign as well as its colour
    await expect(page.getByTestId('filter-status')).toHaveText(/^⚠ /);
    await expect(page.getByTestId('filter-status')).toHaveAttribute('role', 'alert');
    await expect(page.getByTestId('filter-apply')).toBeDisabled();
    await page.keyboard.press('Enter');
    await expect(pop(page)).toBeVisible();
    expect(await stored(page)).toEqual(before);
    // the group is one tag, with no remove button
    await expect(page.getByTestId('group-tag')).toHaveCount(1);
    await expect(page.getByTestId('group-tag-remove')).toHaveCount(0);
  });
});

test.describe('three languages', () => {
  for (const [locale, apply, tag, missing] of [
    ['ja', '現在のグループに適用', '性別：女性', '欠測なし'],
    ['zh', '应用到当前组', '性别：女', '无缺失'],
    ['en', 'Apply to the current group', 'Sex: Female', 'No missing'],
  ] as const)
    test(`${locale}: the filter, its tag and the missing line`, async ({ page }) => {
      await open(page, '', locale);
      await expect(head(page, 'SEX').locator('.cl-grid__hmiss [aria-hidden=true]')).toHaveText(
        missing,
      );
      await chart(page, 'SEX').click();
      for (const k of await selectedKeys(page)) await option(page, k).click();
      await option(page, 'F').click();
      await expect(page.getByTestId('filter-apply')).toHaveText(apply);
      await applyAndCheck(
        page,
        naive((r) => r['SEX'] === 'F'),
        'mouse',
      );
      await expect.poll(() => tagTexts(page)).toEqual([tag]);
    });
});

test('"Labels" mode: tags without variable names and the population by its short name; "Variable names" mode: the codes (D58 ⑧)', async ({
  page,
}) => {
  for (const [locale, saf, sex] of [
    ['en', 'Safety', 'Sex: Female'],
    ['ja', '安全性', '性別：女性'],
    ['zh', '安全性人群', '性别：女'],
  ] as const) {
    await page.addInitScript(
      (g) => localStorage.setItem('cl-group', JSON.stringify({ state: { group: g }, version: 1 })),
      {
        v: 1,
        population: 'SAF',
        where: { and: [{ field: 'ADSL.SEX', op: 'in', value: ['F'] }] },
      },
    );
    await page.goto(`/${locale}/data/`);
    await waitForData(page);
    await page.getByTestId('header-switch').getByRole('button').nth(0).click();
    const pop = page.getByTestId('group-population').locator('[aria-hidden=true]');
    // the population's face: that of the other tags for a name, the code face for a code (T-6)
    const face = (testId: string) =>
      page
        .getByTestId(testId)
        .first()
        .evaluate((e) => {
          const s = getComputedStyle(e);
          return `${s.fontFamily} ${s.fontWeight}`;
        });
    await expect(pop).toHaveText(saf);
    await expect.poll(() => tagTexts(page)).toEqual([sex]);
    await expect(page.getByTestId('group-tag')).toHaveAttribute('title', /\(SEX\)/);
    expect(await face('group-population')).toBe(await face('group-tag'));
    await page.getByTestId('header-switch').getByRole('button').nth(1).click();
    await expect(pop).toHaveText('SAF');
    expect(await face('group-population')).toMatch(/^"IBM Plex Mono".* 500$/);
    await expect.poll(() => tagTexts(page)).toEqual([sex.replace(/[:：]/, ' (SEX)$&')]);
  }
});

test.describe('header lines', () => {
  test('missing shares: the engine for registered columns, the table for the others', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADAE');
    const ae = rowsOf('adam', 'ADAE') as Row[];
    const itt = new Set(ITT.map((r) => r['USUBJID']));
    const rows = ae.filter((r) => itt.has(r['USUBJID']));
    const miss = (col: string) => rows.filter((r) => r[col] === null).length;
    const line = (col: string) => head(page, col).locator('.cl-grid__hmiss [data-missing]');
    for (const col of ['AENDT', 'ADURN', 'AEDUR', 'ASEV'].filter((c) =>
      columnsOf('adam', 'ADAE').includes(c),
    )) {
      await expect(line(col)).toHaveAttribute('data-missing', String(miss(col)));
      await expect(line(col)).toHaveAttribute('data-rows', String(rows.length));
    }
    // a Y / null flag has no missing value
    await expect(line('TRTEMFL')).toHaveAttribute('data-missing', '0');
    await expect(head(page, 'AENDT').locator('.cl-grid__hmiss')).toContainText(
      `${miss('AENDT')} of ${rows.length.toLocaleString('en')} rows missing`,
    );
    // a column outside the registry counts the rows shown (the current group), not the table
    await open(page);
    const t01 = head(page, 'TRT01AN').locator('.cl-grid__hmiss [data-missing]');
    await expect(t01).toHaveAttribute('data-rows', String(ITT.length));
    await expect(t01).toHaveAttribute(
      'data-missing',
      String(ITT.filter((r) => r['TRT01AN'] === null).length),
    );
    // under 1%: "<1%", never 0%
    await open(page, 'layer=sdtm&table=DM&scope=all');
    const dm = rowsOf('sdtm', 'DM') as Row[];
    for (const col of columnsOf('sdtm', 'DM')) {
      const m = dm.filter((r) => r[col] === null || r[col] === undefined).length;
      await expect(head(page, col).locator('.cl-grid__hmiss [data-missing]')).toHaveAttribute(
        'data-missing',
        String(m),
      );
      const shown = await head(page, col)
        .locator('.cl-grid__hmiss [aria-hidden=true]')
        .textContent();
      if (m > 0 && (100 * m) / dm.length < 1) expect(shown).toBe('Missing <1%');
      if (m > 0) expect(shown).not.toBe('Missing 0%');
    }
  });

  test('every header has the same height, on every layer; bars only on registered columns', async ({
    page,
  }) => {
    for (const q of ['layer=adam&table=ADSL', 'layer=sdtm&table=AE', 'layer=cdash&table=F01']) {
      await open(page, q);
      const heights = await page
        .locator('[role=columnheader]')
        .evaluateAll((els) => [...new Set(els.map((e) => e.getBoundingClientRect().height))]);
      expect(heights, q).toEqual([76]);
    }
    await expect(page.locator('.cl-grid__hchart, .cl-grid__hvalues')).toHaveCount(0);
  });
});

test.describe('menus and popovers open below their header (N1, N2)', () => {
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 1440, height: 600 },
  ])
    test(`${vp.width} x ${vp.height}: About this variable and the filter`, async ({ page }) => {
      await page.setViewportSize(vp);
      await open(page);
      for (const c of ['AGE', 'SEX']) {
        const h = head(page, c);
        await h.locator('.cl-grid__menu').click();
        await page.getByTestId('column-menu').locator('[data-action=about]').click();
        const about = page.getByTestId('about-variable');
        await expect(about).toBeVisible();
        let hb = (await h.boundingBox())!;
        let ab = (await about.boundingBox())!;
        expect(ab.y, c).toBeGreaterThanOrEqual(hb.y + hb.height - 0.5);
        expect(ab.y + ab.height, c).toBeLessThanOrEqual(vp.height);
        await page.keyboard.press('Escape');
        await chart(page, c).click();
        await expect(pop(page)).toBeVisible();
        hb = (await h.boundingBox())!;
        ab = (await pop(page).boundingBox())!;
        expect(ab.y, c).toBeGreaterThanOrEqual(hb.y + hb.height - 0.5);
        expect(ab.y + ab.height, c).toBeLessThanOrEqual(vp.height);
        expect(ab.height, c).toBeGreaterThan(200);
        await page.keyboard.press('Escape');
      }
    });

  test('a header near the bottom of the window is scrolled up first: the menu has room', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 520 });
    await open(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    const h = head(page, 'AGE');
    await h.locator('.cl-grid__menu').click();
    const m = page.getByTestId('column-menu');
    await expect(m).toBeVisible();
    const hb = (await h.boundingBox())!;
    expect(520 - (hb.y + hb.height)).toBeGreaterThanOrEqual(240 - 1);
    expect((await m.boundingBox())!.height).toBeGreaterThan(200);
  });
});

test('375 wide: the group-by select stays inside the panel (N5)', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await open(page);
  const panel = (await page.locator('.cl-dt__panel').boundingBox())!;
  const sel = (await page.getByTestId('group-by').boundingBox())!;
  expect(sel.x + sel.width).toBeLessThanOrEqual(panel.x + panel.width + 0.5);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);
});

test.describe('the missing line is whole at the default widths', () => {
  for (const locale of ['en', 'ja', 'zh'])
    test(`${locale}: ADSL, DM, F01`, async ({ page }) => {
      for (const q of ['layer=adam&table=ADSL', 'layer=sdtm&table=DM', 'layer=cdash&table=F01']) {
        await open(page, q, locale);
        const cut = await page
          .locator('.cl-grid__hmiss')
          .evaluateAll((els) =>
            els
              .filter((e) => e.scrollWidth > e.clientWidth)
              .map((e) => e.closest('[role=columnheader]')?.getAttribute('data-col')),
          );
        expect(cut, q).toEqual([]);
        expect(await page.locator('.cl-grid__hmiss').count(), q).toBeGreaterThan(5);
      }
    });
});

test.describe('fix round 1', () => {
  for (const vp of [
    { width: 375, height: 800 },
    { width: 768, height: 1024 },
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
  ])
    test(`${vp.width} x ${vp.height}: the filter, About and the menu stay inside the window (H1)`, async ({
      page,
    }) => {
      await page.setViewportSize(vp);
      await open(page);
      const cols = (await page
        .locator('[role=columnheader]')
        .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset['col']))) as string[];
      const inside = async (sel: string, what: string) => {
        const b = (await page.locator(sel).boundingBox())!;
        // 8 px from both edges of the window
        expect(b.x, what).toBeGreaterThanOrEqual(8 - 0.5);
        expect(b.x + b.width, what).toBeLessThanOrEqual(vp.width - 8 + 0.5);
      };
      // the first column, one in the middle, the last; the filter on the last one that has it
      const filterable = (await page
        .locator('[role=columnheader]:has(.cl-grid__hchart, .cl-grid__hvalues)')
        .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset['col']))) as string[];
      const lastFilterable = filterable[filterable.length - 1]!;
      const picks = [
        ...(vp.width < 1000 ? [cols[0]!] : []),
        'SEX',
        cols[cols.length - 1]!,
        lastFilterable,
      ];
      for (const c of picks) {
        const h = head(page, c);
        await h.scrollIntoViewIfNeeded();
        await h.locator('.cl-grid__menu').click();
        await inside('[data-testid=column-menu]', `${c} menu`);
        await page.getByTestId('column-menu').locator('[data-action=about]').click();
        await inside('[data-testid=about-variable]', `${c} about`);
        await page.keyboard.press('Escape');
        if (!filterable.includes(c)) continue; // no filter on this column
        await h.locator('.cl-grid__menu').click();
        await page.getByTestId('column-menu').locator('[data-action=filter]').click();
        await expect(pop(page)).toBeVisible();
        await inside('[data-testid=filter-popover]', `${c} filter`);
        const hb = (await h.boundingBox())!;
        expect((await pop(page).boundingBox())!.y, `${c} not flipped`).toBeGreaterThanOrEqual(
          hb.y + hb.height - 0.5,
        );
        const apply = (await page.getByTestId('filter-apply').boundingBox())!;
        expect(apply.x).toBeGreaterThanOrEqual(0);
        expect(apply.x + apply.width).toBeLessThanOrEqual(vp.width);
        expect(apply.y + apply.height).toBeLessThanOrEqual(vp.height);
        await page.keyboard.press('Escape');
      }
    });

  test('three conditions: the middle one removed, then the last (T1); the focus moves on (M2)', async ({
    page,
  }) => {
    await open(page);
    const sex = (r: Row) => r['SEX'] === 'F';
    const ecog = (r: Row) => r['ECOGBL'] === 0;
    const side = (r: Row) => r['PRIMSIDE'] === 'LEFT';
    for (const [col, k] of [
      ['SEX', 0],
      ['ECOGBL', 0],
      ['PRIMSIDE', 0],
    ] as const) {
      await filterByKeys(page, col);
      await keyTo(page, k);
      await page.keyboard.press('Space');
      await page.keyboard.press('Enter');
      await expect(pop(page)).toHaveCount(0);
    }
    await expect.poll(() => badge(page)).toBe(naive((r) => sex(r) && ecog(r) && side(r)));
    const tags = page.getByTestId('group-tag');
    await expect(tags).toHaveCount(3);
    // by keys: focus the middle remove button and press Enter
    await page.getByTestId('group-tag-remove').nth(1).focus();
    await page.keyboard.press('Enter');
    await expect
      .poll(() => tagTexts(page))
      .toEqual(['Sex: Female', 'Primary tumour side: Left-sided']);
    await expect.poll(() => badge(page)).toBe(naive((r) => sex(r) && side(r)));
    const w = ((await stored(page)).group as { where: { and: unknown[] } }).where.and;
    expect(w).toHaveLength(2);
    expect(JSON.stringify(w)).toContain('ADSL.SEX');
    expect(JSON.stringify(w)).toContain('ADSL.PRIMSIDE');
    // the focus went to the next tag's button (now the second)
    await expect(page.getByTestId('group-tag-remove').nth(1)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => tagTexts(page)).toEqual(['Sex: Female']);
    await expect.poll(() => badge(page)).toBe(naive(sex));
    // no next one: the previous one
    await expect(page.getByTestId('group-tag-remove').nth(0)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(tags).toHaveCount(0);
    // none left: the rows switch's current button
    await expect(
      page.getByTestId('scope-switch').locator('button[aria-pressed=true]'),
    ).toBeFocused();
    // the reset also gives the focus to the rows switch
    await filterByKeys(page, 'SEX');
    await keyTo(page, 0);
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    await page.getByTestId('group-reset').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => badge(page)).toBe(ITT.length);
    await expect(
      page.getByTestId('scope-switch').locator('button[aria-pressed=true]'),
    ).toBeFocused();
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  });

  for (const [name, keys] of [
    ['A: the selected bins are gone from the new group', [12, 13]],
    ['B: the first two bins', null],
  ] as const)
    test(`the group changes while the filter is open (M1 ${name}): the filter closes and says so`, async ({
      page,
    }) => {
      await open(page);
      await chart(page, 'AGE').click();
      for (const k of await selectedKeys(page)) await option(page, k).click();
      const all = await optionKeys(page);
      const pick = keys ?? [all[0], all[1]];
      await option(page, pick[0]).click();
      await option(page, pick[1]).click({ modifiers: ['Shift'] });
      await setGroup(page, {
        v: 1,
        population: 'ITT',
        where: { and: [{ field: 'ADSL.AGEGR1', op: 'in', value: ['>=65'] }] },
      });
      await expect(pop(page)).toHaveCount(0);
      await expect(page.getByTestId('grid-live')).toHaveText(
        'The current group changed, so the filter was closed.',
      );
      await expect(page.getByTestId('count-line')).toBeVisible();
      // opened again: nothing selected from before
      await chart(page, 'AGE').click();
      const now = await selectedKeys(page);
      expect(now.length).toBeLessThanOrEqual(1);
    });

  test('numbers: a click on a bin three away starts again; Shift+click takes the bins between (T2); from Missing only that bin (L5)', async ({
    page,
  }) => {
    await open(page);
    await chart(page, 'AGE').click();
    for (const k of await selectedKeys(page)) await option(page, k).click();
    const keys = (await optionKeys(page)).filter((k) => k !== null) as number[];
    const a = keys[2]!;
    await option(page, a).click();
    await option(page, a + 3).click();
    expect(await selectedKeys(page)).toEqual([a + 3]);
    await option(page, a + 3).click();
    await option(page, a).click();
    await option(page, a + 3).click({ modifiers: ['Shift'] });
    expect(await selectedKeys(page)).toEqual([a, a + 1, a + 2, a + 3]);
    for (const k of await selectedKeys(page)) await option(page, k).click();
    await option(page, null).click();
    await option(page, a + 1).click({ modifiers: ['Shift'] });
    expect(await selectedKeys(page)).toEqual([a + 1, null]);
  });

  test('a selection that keeps every subject cannot be applied (L6)', async ({ page }) => {
    await open(page);
    await chart(page, 'SEX').click();
    for (const k of await selectedKeys(page)) await option(page, k).click();
    await option(page, 'F').click();
    await option(page, 'M').click();
    await expect(page.getByTestId('filter-count')).toHaveAttribute('data-to', String(ITT.length));
    await expect(page.getByTestId('filter-apply')).toBeDisabled();
    await expect(page.getByTestId('filter-status')).toHaveText(
      'This selection would not change the current group: every subject in it is selected.',
    );
  });

  test('the Applied line is cleared when the group changes elsewhere (L1); no rows: "—" (L7)', async ({
    page,
  }) => {
    await open(page);
    await filterByKeys(page, 'SEX');
    await keyTo(page, 0);
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('grid-live')).toContainText('Applied');
    await setGroup(page, {
      v: 1,
      population: 'ITT',
      where: { field: 'ADSL.AGE', op: 'between', value: { min: 200 } },
    });
    await expect(page.getByTestId('grid-live')).toHaveText('');
    const miss = head(page, 'SEX').locator('.cl-grid__hmiss');
    await expect(miss.locator('[aria-hidden=true]')).toHaveText('—');
    await expect(miss.locator('.cl-sr-only')).toHaveText('No records');
  });

  test('long values wrap in the filter (L2); a record tag shows its values whole (L3)', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADAE');
    await chart(page, 'AEDECOD').click();
    const label = option(page, 'Tingling or numbness in hands and feet').locator(
      '.cl-filter__label',
    );
    await expect(label).toHaveText('Tingling or numbness in hands and feet');
    expect(await label.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await page.keyboard.press('Escape');
    await filterByKeys(page, 'ATOXGRN');
    await keyTo(page, 2);
    await page.keyboard.press('Space');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Enter');
    const tag = page.getByTestId('group-tag');
    // shown without the variable name, which the title and the screen-reader text keep (D58 ⑧)
    await expect.poll(() => tagTexts(page)).toEqual(['ADAE ≥ 1 record: Grade: 3–5']);
    await expect(tag.locator('.cl-sr-only')).toHaveText('ADAE ≥ 1 record: Grade (ATOXGRN): 3–5');
    const tail = tag.locator('.cl-gbar__tail');
    await expect(tail).toHaveText('3–5');
    expect(await tail.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await expect(tag).toHaveAttribute('title', 'ADAE ≥ 1 record: Grade (ATOXGRN): 3–5');
  });

  test('N4: no focus outline after a click, one after an arrow key', async ({ page }) => {
    await open(page);
    const cell = page.locator('[role=row][aria-rowindex="3"] [role=gridcell]').nth(2);
    await cell.click();
    const outline = () =>
      page.evaluate(() => {
        const g = document.querySelector('[data-testid=grid]')!;
        const a = document.getElementById(g.getAttribute('aria-activedescendant')!)!;
        return getComputedStyle(a).outlineStyle;
      });
    await expect(page.getByTestId('grid')).toBeFocused();
    expect(await outline()).toBe('none');
    await page.keyboard.press('ArrowRight');
    await expect.poll(outline).toBe('solid');
  });
});

/** Long tags: the page never scrolls sideways, every remove button is whole and is what a click
 * at its centre hits, and no tag's text runs under its button. */
async function tagsFit(page: Page, what: string) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
    `${what}: sideways scroll`,
  ).toBe(0);
  const vw = page.viewportSize()!.width;
  const tags = page.getByTestId('group-tag');
  for (let i = 0; i < (await tags.count()); i++) {
    const tag = tags.nth(i);
    const tb = (await tag.boundingBox())!;
    expect(tb.x + tb.width, `${what} tag ${i} right`).toBeLessThanOrEqual(vw);
    const btn = tag.getByTestId('group-tag-remove');
    const bb = (await btn.boundingBox())!;
    expect(bb.width, `${what} button ${i}`).toBeGreaterThanOrEqual(23.5);
    const hit = await btn.evaluate((b) => {
      const r = b.getBoundingClientRect();
      const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return at === b || b.contains(at);
    });
    expect(hit, `${what} button ${i} is hit`).toBe(true);
    const text = (await tag.locator('.cl-gbar__text').boundingBox())!;
    expect(text.x + text.width, `${what} text ${i} before its button`).toBeLessThanOrEqual(
      bb.x + 0.5,
    );
    // the values are never cut
    const tail = tag.locator('.cl-gbar__tail');
    expect(
      await tail.evaluate((e) => e.scrollWidth <= e.clientWidth),
      `${what} values ${i} whole`,
    ).toBe(true);
  }
}

test.describe('long tags wrap their values and never widen the page (R1-H1)', () => {
  test('375 wide: six adverse event terms chosen in the filter', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await open(page, 'layer=adam&table=ADAE');
    await chart(page, 'AEDECOD').click();
    const terms = ((await optionKeys(page)) as (string | null)[])
      .filter((k) => k !== null)
      .slice(0, 6) as string[];
    for (const k of terms) await option(page, k).click();
    await page.getByTestId('filter-apply').click();
    await expect(pop(page)).toHaveCount(0);
    const tail = page.getByTestId('group-tag').locator('.cl-gbar__tail');
    // a term that holds a comma makes the list use semicolons; more than 5 values: the tag shows
    // the first 3 and the number of the others, the title and screen readers get all six
    const sep = terms.some((x) => x.includes(',')) ? '; ' : ', ';
    await expect(tail).toHaveText(`${terms.slice(0, 3).join(sep)} and 3 more`);
    const full = `ADAE ≥ 1 record: Adverse event term (AEDECOD): ${terms.join(sep)}`;
    await expect(page.getByTestId('group-tag')).toHaveAttribute('title', full);
    await expect(page.getByTestId('group-tag').locator('.cl-sr-only')).toHaveText(full);
    await tagsFit(page, '375 six terms');
    const tb = (await tail.boundingBox())!;
    const bb = (await page.getByTestId('group-tag-remove').boundingBox())!;
    const apart =
      tb.x + tb.width <= bb.x ||
      bb.x + bb.width <= tb.x ||
      tb.y + tb.height <= bb.y ||
      bb.y + bb.height <= tb.y;
    expect(apart).toBe(true);
    // the values wrapped: the tag is taller than one line
    expect((await page.getByTestId('group-tag').boundingBox())!.height).toBeGreaterThan(40);
  });

  const LONG = {
    v: 1,
    population: 'ITT',
    where: {
      and: [
        {
          and: [
            {
              exists: 'ADAE',
              where: {
                and: [
                  {
                    field: 'ADAE.AEDECOD',
                    op: 'in',
                    value: [
                      'Tingling or numbness in hands and feet',
                      'Low neutrophil count with fever',
                      'Inflamed skin around the nails',
                    ],
                  },
                ],
              },
            },
          ],
        },
        {
          and: [
            {
              field: 'ADSL.PRIMSITE',
              op: 'in',
              value: ['COLON, ASCENDING', 'COLON, HEPATIC FLEXURE', 'COLON, TRANSVERSE', 'RECTUM'],
            },
          ],
        },
        {
          and: [
            {
              field: 'ADSL.RANDDT',
              op: 'between',
              value: { min: '2022-10-01', max: '2023-12-31' },
            },
          ],
        },
      ],
    },
  };
  for (const width of [375, 768, 1024])
    for (const locale of ['en', 'ja', 'zh'])
      test(`${width} wide, ${locale}: three long tags`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await open(page, '', locale);
        expect(await setGroup(page, LONG)).toBe(true);
        await expect(page.getByTestId('group-tag')).toHaveCount(3);
        await tagsFit(page, `${width} ${locale}`);
      });

  test('375 wide: a condition over two fields (no variable part) wraps too', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await open(page);
    await setGroup(page, {
      v: 1,
      population: 'ITT',
      where: {
        and: [
          {
            or: [
              {
                field: 'ADSL.PRIMSITE',
                op: 'in',
                value: ['COLON, ASCENDING', 'COLON, HEPATIC FLEXURE', 'COLON, TRANSVERSE'],
              },
              { field: 'ADSL.DCTREAS', op: 'in', value: ['PROGRESSIVE DISEASE'] },
            ],
          },
        ],
      },
    });
    await expect(page.getByTestId('group-tag').locator('.cl-gbar__head')).toHaveCount(0);
    await tagsFit(page, '375 two fields');
  });

  for (const width of [375, 768])
    test(`${width} wide: a long value without a space breaks too`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await open(page);
      // no space, no hyphen: nothing to break at but overflow-wrap
      const id = 'X'.repeat(170);
      expect(
        await setGroup(page, {
          v: 1,
          population: 'ITT',
          where: { and: [{ field: 'ADSL.USUBJID', op: 'in', value: [id] }] },
        }),
      ).toBe(true);
      await expect(page.getByTestId('group-tag').locator('.cl-gbar__tail')).toHaveText(id);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth === document.documentElement.clientWidth,
        ),
      ).toBe(true);
      await tagsFit(page, `${width} unbroken`);
    });
});

test('the group changes to B and back to A: the filter stays closed, nothing is kept (R1-M1)', async ({
  page,
}) => {
  await open(page);
  const A = {
    v: 1,
    population: 'ITT',
    where: { and: [{ field: 'ADSL.SEX', op: 'in', value: ['F'] }] },
  };
  const B = {
    v: 1,
    population: 'ITT',
    where: { and: [{ field: 'ADSL.SEX', op: 'in', value: ['M'] }] },
  };
  await setGroup(page, A);
  await chart(page, 'AGE').click();
  const keys = (await optionKeys(page)).filter((k) => k !== null);
  for (const k of await selectedKeys(page)) await option(page, k).click();
  await option(page, keys[1]).click();
  await option(page, keys[2]).click({ modifiers: ['Shift'] });
  await setGroup(page, B);
  await setGroup(page, A);
  await expect(pop(page)).toHaveCount(0);
  // a new filter starts with nothing selected
  await filterByKeys(page, 'AGE');
  expect(await selectedKeys(page)).toEqual([]);
});

test('no rows: a column of many values shows only "—", and nothing can be filtered (R1-L5)', async ({
  page,
}) => {
  await open(page, 'layer=adam&table=ADAE');
  await setGroup(page, {
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.AGE', op: 'between', value: { min: 200 } },
  });
  await expect(page.getByTestId('group-current')).toHaveText('0');
  const h = head(page, 'AEDECOD');
  await expect(h.locator('.cl-grid__hvalues, .cl-grid__hchart')).toHaveCount(0);
  await expect(h.locator('.cl-grid__hmiss [aria-hidden=true]')).toHaveText('—');
  await h.locator('.cl-grid__menu').click();
  await expect(page.getByTestId('column-menu').locator('[data-action=filter]')).toHaveAttribute(
    'data-disabled',
    '',
  );
});
