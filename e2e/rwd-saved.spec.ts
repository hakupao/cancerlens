import type { Page } from '@playwright/test';
import { expect, LOCALES, test, tile, waitForRwd } from './fixtures';

/**
 * The cohort's saved groups (Step 60, `/{lang}/rwd/explore/`): one folded row of a fixed height,
 * so the charts start at the same place whatever is saved; opened, the explore page's panel over
 * the cohort's own list (`cl-rwd-saved-groups`), with its storage failures, the trial's keys never
 * touched. The counts are those of the published cohort (`rwd-explore.spec.ts`).
 */
const KEY = 'cl-rwd-saved-groups';
const leaf = (field: string, value: unknown, op = 'in') => ({
  v: 1,
  where: { and: [{ field: `ADSL.${field}`, op, value }] },
});
const EXAMPLE = {
  v: 1,
  where: {
    and: [
      { field: 'ADSL.CANCTYPE', op: 'in', value: ['NSCLC'] },
      { field: 'ADSL.EGFR', op: 'in', value: ['POSITIVE'] },
    ],
  },
};
const WOMEN = leaf('SEX', ['F']);
const LUNG = leaf('CANCTYPE', ['NSCLC']);
const NOBODY = leaf('AGE', 200, 'gt');
const TRIAL = {
  v: 1,
  population: 'ITT',
  where: { field: 'ADSL.SEX', op: 'in', value: ['F'] },
};
const entry = (id: string, name: string, group: unknown) => ({ id, name, group });
const list = (...groups: unknown[]) => JSON.stringify({ version: 1, groups });
const current = (group: unknown) => JSON.stringify({ state: { group }, version: 1 });
const AB = list(entry('a', 'Women', WOMEN), entry('b', 'Lung', LUNG));

/** Put values in localStorage before the first page load only. */
const seed = (page: Page, values: Record<string, string>) =>
  page.addInitScript((v) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    for (const [k, x] of Object.entries(v)) localStorage.setItem(k, x);
  }, values);
const read = (page: Page, key = KEY) => page.evaluate((k) => localStorage.getItem(k), key);
const unfold = (page: Page) => page.getByTestId('x-saved-toggle').click();
async function open(page: Page, values: Record<string, string> = {}, locale = 'en') {
  await seed(page, values);
  await page.goto(`/${locale}/rwd/explore/`);
  await waitForRwd(page);
}

test('folded: the row is in the exported page; it opens from the keyboard, each visit folded @smoke', async ({
  page,
}) => {
  const html = await (await page.request.get('/en/rwd/explore/')).text();
  expect(html).toContain('data-testid="x-saved-toggle"');
  await open(page, { [KEY]: AB, 'cl-rwd-group': current(WOMEN) });
  const row = page.getByTestId('x-saved-toggle');
  await expect(row).toHaveAttribute('aria-expanded', 'false');
  await expect(row).toHaveAccessibleName(/^Saved groups Saved as “Women” 2 of 50$/);
  await expect(page.getByTestId('x-save-name')).toHaveCount(0);
  await expect(page.getByTestId('x-saved-item')).toHaveCount(0);
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  await expect(row).toBeFocused();
  await expect(page.getByTestId('x-saved-n')).toHaveText(['1,205 patients', '910 patients']);
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('x-save-name')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Space');
  await expect(row).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('x-save-name')).toHaveCount(0);
  await unfold(page);
  await page.reload();
  await waitForRwd(page);
  await expect(row).toHaveAttribute('aria-expanded', 'false');
});

test('save, refuse the same conditions, update, use, rename, delete; the trial keys stay as they are @smoke', async ({
  page,
}) => {
  const trial = {
    'cl-saved-groups': list(entry('t', 'Trial women', TRIAL)),
    'cl-group': current(TRIAL),
  };
  await open(page, trial);
  await unfold(page);
  await expect(page.getByTestId('x-saved-empty')).toBeVisible();
  await page.getByTestId('x-example').click();
  await page.getByTestId('x-save-name').fill('  EGFR  ');
  await page.getByTestId('x-save').click();
  const items = page.getByTestId('x-saved-item');
  await expect(items).toHaveCount(1);
  await expect(items.getByTestId('x-saved-n')).toHaveText('110 patients');
  await expect(page.getByTestId('x-notice')).toHaveText('Saved “EGFR”.');
  await expect(page.getByTestId('x-saved-count')).toHaveText('1 of 50');
  await expect(page.getByTestId('x-saved-as')).toHaveText('Saved as “EGFR”');
  await expect(items.getByTestId('x-saved-editing')).toBeVisible();
  // saved, not applied
  await expect(page.getByTestId('group-current')).toHaveText('2,600');
  const stored = JSON.parse((await read(page))!);
  expect(stored).toEqual({ version: 1, groups: [entry(stored.groups[0].id, 'EGFR', EXAMPLE)] });
  await page.getByTestId('x-save-name').fill('Again');
  await page.getByTestId('x-save').click();
  await expect(page.getByTestId('x-notice')).toHaveText(
    '⚠ These conditions are already saved as “EGFR”.',
  );
  // update with the draft: a positive or a negative test
  await page.locator('input[data-value="NEGATIVE"]').check();
  await expect(page.getByTestId('x-saved-as')).toHaveCount(0);
  await items.getByTestId('x-saved-update').click();
  await expect(page.getByTestId('x-notice')).toHaveText('Updated “EGFR”.');
  await expect(items.getByTestId('x-saved-name')).toBeFocused();
  const n = await items.getByTestId('x-saved-n').getAttribute('data-count');
  expect(Number(n)).toBeGreaterThan(110);
  // use: the cohort's current group, the strip, the group's line and the draft follow
  await page.getByTestId('x-discard').click();
  await items.getByTestId('x-saved-use').click();
  await expect(page.getByTestId('x-notice')).toHaveText('“EGFR” is now the current group.');
  await expect(items.getByTestId('x-saved-inuse')).toHaveText('In use');
  await expect(page.getByTestId('x-same')).toBeVisible();
  const shown = Number(n).toLocaleString('en');
  await expect(page.getByTestId('group-current')).toHaveText(shown);
  await expect(page.getByTestId('x-group-count')).toHaveText(shown);
  await expect(page.getByTestId('rwd-group-head')).toHaveText(
    `Current group: ${shown} of 2,600 patients.`,
  );
  expect(JSON.parse((await read(page, 'cl-rwd-group'))!).state.group).toEqual(
    JSON.parse((await read(page))!).groups[0].group,
  );
  // rename: Escape cancels, Enter keeps, the focus goes back to the button
  await items.getByTestId('x-saved-rename').click();
  await page.getByTestId('x-rename-input').fill('No');
  await page.keyboard.press('Escape');
  await expect(items.getByTestId('x-saved-name')).toHaveText('EGFR');
  await items.getByTestId('x-saved-rename').click();
  await page.getByTestId('x-rename-input').fill('Lung, tested');
  await page.keyboard.press('Enter');
  await expect(items.getByTestId('x-saved-name')).toHaveText('Lung, tested');
  await expect(items.getByTestId('x-saved-rename')).toBeFocused();
  // delete: asks first; the current group stays; the focus goes to the name box
  await items.getByTestId('x-saved-delete').click();
  await expect(page.getByTestId('x-confirm')).toContainText('Delete “Lung, tested”?');
  await page.getByTestId('x-confirm-cancel').click();
  await expect(items.getByTestId('x-saved-delete')).toBeFocused();
  await items.getByTestId('x-saved-delete').click();
  await page.getByTestId('x-confirm-delete').click();
  await expect(items).toHaveCount(0);
  await expect(page.getByTestId('x-save-name')).toBeFocused();
  await expect(page.getByTestId('group-current')).toHaveText(shown);
  for (const [k, v] of Object.entries(trial)) expect(await read(page, k), k).toBe(v);
});

test('folded, a refused change is not on the row: its sentence is only true where it was made', async ({
  page,
}) => {
  await open(page, { [KEY]: AB, 'cl-rwd-group': current(WOMEN) });
  await unfold(page);
  await page.getByTestId('x-save-name').fill('Again');
  await page.getByTestId('x-save').click();
  const SAME = '⚠ These conditions are already saved as “Women”.';
  await expect(page.getByTestId('x-notice')).toHaveText(SAME);
  await unfold(page); // folds it
  await expect(page.getByTestId('x-saved-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('x-saved-problem')).toHaveCount(0);
  await expect(page.getByTestId('x-notice')).toHaveText('');
  // other conditions, folded: still nothing
  await page.getByTestId('x-example').click();
  await expect(page.getByTestId('x-saved-as')).toHaveCount(0);
  await expect(page.getByTestId('x-saved-problem')).toHaveCount(0);
});

test('Use: the charts below count the saved group @smoke', async ({ page }) => {
  await open(page, { [KEY]: AB });
  const stage = tile(page, 'rwdx-stage');
  await stage.getByTestId('as-table').click();
  // the patients of each cancer (the table's first column)
  const patients = () =>
    stage
      .getByTestId('tile-table')
      .locator('tbody tr')
      .evaluateAll((rows) =>
        rows.map((r) => Number(r.querySelector('td')!.getAttribute('data-value'))),
      );
  await expect.poll(async () => (await patients()).reduce((x, y) => x + y, 0)).toBe(2600);
  await unfold(page);
  await page.getByTestId('x-saved-item').nth(1).getByTestId('x-saved-use').click();
  await expect.poll(patients).toEqual([910, 0, 0, 0]);
});

test('a change on the trial explore page leaves the cohort list as it is @smoke', async ({
  page,
}) => {
  await seed(page, { [KEY]: AB });
  await page.goto('/en/explore/');
  await expect(page.getByTestId('x-group-count')).toHaveText('467', { timeout: 30_000 });
  await expect(page.getByTestId('x-saved-empty')).toBeVisible();
  await page.getByTestId('x-example').click();
  await page.getByTestId('x-save-name').fill('Trial');
  await page.getByTestId('x-save').click();
  await expect(page.getByTestId('x-saved-item')).toHaveCount(1);
  await page.getByTestId('x-saved-use').click();
  await page.getByTestId('x-saved-delete').click();
  await page.getByTestId('x-confirm-delete').click();
  await expect(page.getByTestId('x-saved-item')).toHaveCount(0);
  expect(await read(page)).toBe(AB);
  expect(await read(page, 'cl-rwd-group')).toBeNull();
});

test('nobody and every patient can be saved and used; unfinished conditions cannot be saved', async ({
  page,
}) => {
  await open(page, {
    [KEY]: list(entry('a', 'Women', WOMEN), entry('n', 'Nobody', NOBODY)),
    'cl-rwd-group': current(WOMEN),
  });
  await unfold(page);
  const items = page.getByTestId('x-saved-item');
  await items.nth(1).getByTestId('x-saved-use').click();
  await expect(items.nth(1).getByTestId('x-saved-n')).toHaveText('0 patients');
  await expect(page.getByTestId('group-current')).toHaveText('0');
  await expect(page.getByTestId('x-group-count')).toHaveText('0');
  // no condition: every patient
  await page.getByTestId('x-reset').click();
  await page.getByTestId('x-save-name').fill('Everybody');
  await page.getByTestId('x-save').click();
  await expect(items.nth(2).getByTestId('x-saved-n')).toHaveText('2,600 patients');
  await expect(items.nth(2).getByTestId('x-saved-inuse')).toBeVisible();
  await items.nth(0).getByTestId('x-saved-use').click();
  await expect(page.getByTestId('group-current')).toHaveText('1,205');
  await items.nth(2).getByTestId('x-saved-use').click();
  await expect(page.getByTestId('rwd-group-head')).toHaveText(
    'Current group: all 2,600 patients of the cohort.',
  );
  await page.getByTestId('x-add-leaf').first().click();
  await page.getByTestId('x-save-name').fill('Half');
  await expect(page.getByTestId('x-save')).toBeDisabled();
  for (const b of await page.getByTestId('x-saved-update').all()) await expect(b).toBeDisabled();
});

test('a name used, a name too long, 50 groups', async ({ page }) => {
  const many = Array.from({ length: 49 }, (_, i) =>
    entry(`i${i}`, `Over ${i}`, leaf('AGE', i, 'gt')),
  );
  await open(page, { [KEY]: list(...many) });
  await unfold(page);
  await page.getByTestId('x-example').click();
  await page.getByTestId('x-save-name').fill('OVER 7');
  await page.getByTestId('x-save').click();
  await expect(page.getByTestId('x-error')).toHaveText(
    '⚠ A saved group already has this name: choose another.',
  );
  await page.getByTestId('x-save-name').fill('x'.repeat(81));
  await page.getByTestId('x-save').click();
  await expect(page.getByTestId('x-error')).toHaveText(
    '⚠ A name has at most 80 characters: shorten it.',
  );
  await page.getByTestId('x-save-name').fill('x'.repeat(80));
  await page.getByTestId('x-save').click();
  await expect(page.getByTestId('x-saved-item')).toHaveCount(50);
  await expect(page.getByTestId('x-saved-count')).toHaveText('50 of 50');
  await expect(page.getByTestId('x-saved-full')).toBeVisible();
  await page.getByTestId('x-reset').click();
  await page.getByTestId('x-save-name').fill('One more');
  await expect(page.getByTestId('x-save')).toBeDisabled();
});

test.describe('what cannot be read or written is said, folded too', () => {
  const CLEARED = 'The saved groups could not be read and were cleared.';
  for (const [what, value] of [
    ['version 0', JSON.stringify({ version: 0, groups: [entry('a', 'Women', WOMEN)] })],
    ['version 2', JSON.stringify({ version: 2, groups: [entry('a', 'Women', WOMEN)] })],
    ['not JSON', '{"version":1,"groups":'],
    ['another key', JSON.stringify({ version: 1, groups: [], extra: 1 })],
    ['an object for the list', JSON.stringify({ version: 1, groups: {} })],
  ] as const)
    test(`${what}: cleared, the key removed`, async ({ page }) => {
      await open(page, { [KEY]: value });
      await expect(page.getByTestId('x-saved-problem')).toHaveText(`⚠ ${CLEARED}`);
      await expect(page.getByTestId('x-saved-problem')).toHaveAttribute('title', CLEARED);
      await expect(page.getByRole('status').filter({ hasText: CLEARED })).toHaveCount(1);
      await expect(page.getByTestId('x-saved-count')).toHaveText('0 of 50');
      expect(await read(page)).toBeNull();
      await unfold(page);
      await expect(page.getByTestId('x-saved-problem')).toHaveCount(0);
      await expect(page.getByTestId('x-notice')).toHaveText(`⚠ ${CLEARED}`);
      await expect(page.getByTestId('x-notice')).toBeInViewport();
      await expect(page.getByTestId('x-saved-empty')).toBeVisible();
    });

  test('entries of the trial, or on fields the cohort does not have: dropped, the others kept', async ({
    page,
  }) => {
    await open(page, {
      [KEY]: list(
        entry('a', 'Women', WOMEN),
        entry('t', 'Trial', TRIAL),
        entry('f', 'Trial field', leaf('ITTFL', 'Y', 'is')),
        entry('b', 'Lung', LUNG),
      ),
      'cl-rwd-group': current(LUNG),
    });
    const DROPPED = '2 saved groups could not be read and were removed.';
    // the draft is a saved group: its name, and the mark with the sentence as its name
    await expect(page.getByTestId('x-saved-as')).toHaveText('Saved as “Lung”');
    await expect(page.getByTestId('x-saved-problem')).toHaveAttribute('title', DROPPED);
    await expect(page.getByTestId('x-saved-toggle')).toHaveAccessibleName(new RegExp(DROPPED));
    await expect(page.getByTestId('x-saved-count')).toHaveText('2 of 50');
    expect(await read(page)).toBe(AB);
    await unfold(page);
    await expect(page.getByTestId('x-notice')).toHaveText(`⚠ ${DROPPED}`);
    await expect(page.getByTestId('x-saved-name')).toHaveText(['Women', 'Lung']);
  });

  /** Make one method of the storage throw for the cohort's list. */
  const refuse = (page: Page, method: 'getItem' | 'setItem', name: string) =>
    page.addInitScript(
      ([k, m, n]) => {
        const real = Storage.prototype[m] as (...a: string[]) => unknown;
        Object.assign(Storage.prototype, {
          [m](this: Storage, ...a: string[]) {
            if (a[0] === k) throw new DOMException('refused', n);
            return real.apply(this, a);
          },
        });
      },
      [KEY, method, name] as const,
    );

  test('storage that cannot be read: saving is off from the start, the page works @smoke', async ({
    page,
  }) => {
    await refuse(page, 'getItem', 'SecurityError');
    await open(page);
    const OFF = 'This browser does not let the site store data, so groups cannot be saved here.';
    await expect(page.getByTestId('x-saved-problem')).toHaveText(`⚠ ${OFF}`);
    await expect(page.getByTestId('x-saved-count')).toHaveText('– of 50');
    await unfold(page);
    await expect(page.getByTestId('x-notice')).toHaveText(`⚠ ${OFF}`);
    await expect(page.getByTestId('x-save-name')).toBeDisabled();
    await expect(page.getByTestId('x-save')).toBeDisabled();
    await page.getByTestId('x-example').click();
    await page.getByTestId('x-apply').click();
    await expect(page.getByTestId('group-current')).toHaveText('110');
  });

  for (const [name, text] of [
    ['QuotaExceededError', "The browser's storage is full: the change was not saved."],
    [
      'SecurityError',
      'This browser does not let the site store data, so groups cannot be saved here.',
    ],
  ] as const)
    test(`a write refused (${name}): the list stays, the name typed stays, one sentence @smoke`, async ({
      page,
    }) => {
      // the seed goes in before the refusal is set up
      await seed(page, { [KEY]: AB });
      await refuse(page, 'setItem', name);
      await page.goto('/en/rwd/explore/');
      await waitForRwd(page);
      await unfold(page);
      await page.getByTestId('x-example').click();
      await page.getByTestId('x-save-name').fill('Kept?');
      await page.getByTestId('x-save').click();
      await expect(page.getByTestId('x-notice')).toHaveText(`⚠ ${text}`);
      await expect(page.getByTestId('x-save-name')).toHaveValue('Kept?');
      await expect(page.getByTestId('x-saved-name')).toHaveText(['Women', 'Lung']);
      expect(await read(page)).toBe(AB);
    });
});

test('another tab: a group saved, deleted, the storage cleared; both tabs’ groups are kept', async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await open(page);
  const other = await context.newPage();
  await other.goto('/en/rwd/explore/');
  await waitForRwd(other);
  await unfold(other);
  await other.getByTestId('x-example').click();
  await other.getByTestId('x-save-name').fill('There');
  await other.getByTestId('x-save').click();
  // folded: the row follows
  await expect(page.getByTestId('x-saved-count')).toHaveText('1 of 50');
  await unfold(page);
  await expect(page.getByTestId('x-saved-name')).toHaveText('There');
  await page.getByTestId('x-save-name').fill('Here');
  await page.getByTestId('x-save').click();
  await expect(other.getByTestId('x-saved-name')).toHaveText(['There', 'Here']);
  await other.getByTestId('x-saved-delete').first().click();
  await other.getByTestId('x-confirm-delete').click();
  await expect(page.getByTestId('x-saved-name')).toHaveText(['Here']);
  // cleared: an event without a key
  await other.evaluate(() => localStorage.clear());
  await expect(page.getByTestId('x-saved-empty')).toBeVisible();
  await expect(page.getByTestId('x-saved-count')).toHaveText('0 of 50');
  await other.close();
});

test.describe('without the data', () => {
  test.use({ allowConsoleErrors: true });
  for (const [what, body, said] of [
    ['the worker fails (500)', { status: 500, body: 'no' }, 'The data could not be loaded.'],
    [
      'the worker hangs',
      { status: 200, contentType: 'text/javascript', body: '' },
      'Loading the data…',
    ],
  ] as const)
    test(`${what}: no count, saving, using and updating off; renaming and deleting work`, async ({
      page,
    }) => {
      await page.route('**/turbopack-worker-*.js', (r) => r.fulfill(body));
      await seed(page, { [KEY]: AB, 'cl-rwd-group': current(WOMEN) });
      await page.goto('/en/rwd/explore/');
      await expect(page.getByTestId('x-count-loading')).toHaveText(said);
      await unfold(page);
      const items = page.getByTestId('x-saved-item');
      await expect(items).toHaveCount(2);
      await expect(page.getByTestId('x-saved-n')).toHaveText(['', '']);
      await page.getByTestId('x-example').click();
      await page.getByTestId('x-save-name').fill('Mine');
      await expect(page.getByTestId('x-save')).toBeDisabled();
      for (const id of ['x-saved-use', 'x-saved-update'])
        for (const b of await page.getByTestId(id).all()) await expect(b).toBeDisabled();
      await items.first().getByTestId('x-saved-rename').click();
      await page.getByTestId('x-rename-input').fill('Renamed');
      await page.keyboard.press('Enter');
      await expect(items.first().getByTestId('x-saved-name')).toHaveText('Renamed');
      await items.nth(1).getByTestId('x-saved-delete').click();
      await page.getByTestId('x-confirm-delete').click();
      await expect(page.getByTestId('x-saved-name')).toHaveText(['Renamed']);
      expect(JSON.parse((await read(page))!).groups).toHaveLength(1);
    });
});

test('counts are the cohort pages’ words in each language; the row says "saved" before the name', async ({
  page,
}) => {
  await seed(page, { [KEY]: AB, 'cl-rwd-group': current(WOMEN) });
  for (const [locale, text, as] of [
    ['en', '1,205 patients', 'Saved as “Women”'],
    ['ja', '1,205 人', '保存済み：Women'],
    ['zh', '1,205 名患者', '已保存为「Women」'],
  ] as const) {
    await page.goto(`/${locale}/rwd/explore/`);
    await waitForRwd(page);
    // the name is what a narrow row cuts
    await expect(page.getByTestId('x-saved-as')).toHaveText(as);
    await unfold(page);
    await expect(page.getByTestId('x-saved-n').first()).toHaveText(text);
  }
});

// ---------- geometry ----------

const FIFTY = list(
  ...Array.from({ length: 50 }, (_, i) => entry(`i${i}`, `Over ${i}`, leaf('AGE', i, 'gt'))),
);
/** What may be stored when the page opens; the current group is the same in all of a set. */
const STORED: [string, Record<string, string>][] = [
  ['nothing', {}],
  ['3 groups', { [KEY]: list(...JSON.parse(AB).groups, entry('n', 'Nobody', NOBODY)) }],
  ['50 groups', { [KEY]: FIFTY }],
  ['the current group, a long name', { [KEY]: list(entry('w', 'W'.repeat(80), 'CURRENT')) }],
  ['a bad value', { [KEY]: '{' }],
];

for (const width of [1440, 1024, 390] as const)
  test(`${width} px: the charts start at the same place whatever is saved, before and after the data`, async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    for (const locale of LOCALES)
      for (const [group, fixed] of [
        [{ v: 1, where: { and: [] } }, true],
        // a stored group's conditions make the builder taller once they are read
        [EXAMPLE, false],
      ] as const) {
        const tops = new Map<string, number>();
        for (const [name, values] of STORED) {
          const page = await browser.newPage({ viewport: { width, height: 900 } });
          await seed(page, {
            'cl-rwd-group': current(group),
            ...Object.fromEntries(
              Object.entries(values).map(([k, v]) => [
                k,
                v.replace('"CURRENT"', JSON.stringify(group)),
              ]),
            ),
          });
          // every position of the charts' heading and height of the row, frame by frame
          await page.addInitScript(() => {
            const w = window as unknown as { __tops: number[]; __rows: number[] };
            w.__tops = [];
            w.__rows = [];
            const look = () => {
              const y = document
                .querySelector('[data-testid=rwdx-dist-head]')
                ?.getBoundingClientRect().top;
              const h = document
                .querySelector('[data-testid=x-saved-toggle]')
                ?.getBoundingClientRect().height;
              if (y !== undefined && w.__tops.at(-1) !== y) w.__tops.push(y);
              if (h !== undefined && w.__rows.at(-1) !== h) w.__rows.push(h);
              requestAnimationFrame(look);
            };
            look();
          });
          await page.goto(`/${locale}/rwd/explore/`);
          await waitForRwd(page);
          await page.waitForTimeout(300);
          const seen = await page.evaluate(() => {
            const w = window as unknown as { __tops: number[]; __rows: number[] };
            return { tops: w.__tops, rows: w.__rows };
          });
          const at = `${locale} ${name}`;
          expect(seen.rows, at).toEqual([44]);
          // one place, or two with a stored group (its conditions read): none when the data comes
          expect(seen.tops.length, `${at}: ${seen.tops}`).toBeLessThanOrEqual(fixed ? 1 : 2);
          tops.set(name, seen.tops.at(-1)!);
          await page.close();
        }
        expect(new Set(tops.values()).size, JSON.stringify([...tops])).toBe(1);
      }
  });

test('either side of the widths where the count bar takes two lines: the charts stay when the data comes', async ({
  browser,
}) => {
  test.setTimeout(60_000);
  // `.cl-explore__count .cl-xcount` in globals.css: measured with today's words and 2,600 patients
  for (const [locale, width] of [
    ['en', 413],
    ['en', 414],
    ['ja', 421],
    ['ja', 422],
    ['zh', 351],
    ['zh', 352],
  ] as const) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    // the data waits until the fonts are there (their own change of the lines is not looked at)
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    await page.route('**/turbopack-worker-*.js', async (r) => {
      await held;
      await r.continue();
    });
    const top = () =>
      page.evaluate(async () => {
        await document.fonts.ready;
        return document.querySelector('[data-testid=rwdx-dist-head]')!.getBoundingClientRect().top;
      });
    await page.goto(`/${locale}/rwd/explore/`);
    await expect(page.getByTestId('x-count-loading')).toBeVisible();
    const before = await top();
    release();
    await waitForRwd(page);
    await expect(page.getByTestId('x-group-count')).toHaveText('2,600');
    expect.soft(await top(), `${locale} ${width}`).toBe(before);
    await page.close();
  }
});

for (const width of [320, 375, 768, 1024, 1440] as const)
  test(`${width} px, three languages, 80-character names: nothing wider than the page, the panel above the charts`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 900 });
    await seed(page, {
      [KEY]: list(
        entry('w', 'W'.repeat(80), WOMEN),
        entry('s', '肺がんで検査が陽性の患者 '.repeat(7).slice(0, 80).trim(), LUNG),
      ),
      'cl-rwd-group': current(WOMEN),
    });
    for (const locale of LOCALES) {
      await page.goto(`/${locale}/rwd/explore/`);
      await waitForRwd(page);
      for (const state of ['folded', 'open']) {
        if (state === 'open') await unfold(page);
        const r = await page.evaluate(() => {
          const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
          const panel = box('[data-testid=x-saved]');
          const out = [
            ...document.querySelectorAll('.cl-xfold__btn > *, .cl-xsaved *, .cl-xsave *'),
          ]
            .map((e) => e.getBoundingClientRect())
            .filter((b) => b.width > 0 && (b.right > panel.right || b.left < panel.left)).length;
          return {
            wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            row: box('[data-testid=x-saved-toggle]').height,
            gap: box('[data-testid=rwdx-dist-head]').top - panel.bottom,
            out,
          };
        });
        const at = `${locale} ${state}`;
        expect(r.wide, at).toBeLessThanOrEqual(0);
        expect(r.row, at).toBe(44);
        expect(r.gap, at).toBeGreaterThan(0);
        expect(r.out, at).toBe(0);
      }
      // the delete dialog is whole in the window
      await page.getByTestId('x-saved-delete').first().click();
      const d = (await page.getByTestId('x-confirm').boundingBox())!;
      expect(d.x).toBeGreaterThanOrEqual(0);
      expect(d.x + d.width).toBeLessThanOrEqual(width);
      expect(d.y).toBeGreaterThanOrEqual(0);
      expect(d.y + d.height).toBeLessThanOrEqual(900);
      await page.getByTestId('x-confirm-cancel').click();
    }
  });
