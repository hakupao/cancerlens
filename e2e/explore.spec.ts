import type { Page } from '@playwright/test';
import { canonicalize, evaluate, prepare, type Prepared } from '../src/engine/query/index.ts';
import { PUBLISHED_SEED, runPipeline } from '../src/pipeline/index.ts';
import { opsFor } from '../src/ui/explore/draft.ts';
import { PICK_FIELDS, pickField as fieldOf } from '../src/ui/explore/fields.ts';
import { expect, int, switchLanguage, test, waitForData } from './fixtures';

/**
 * The explore page (src/ui/README.md "Explore page"): groups built with the interface give the
 * engine's numbers everywhere; the transitions of the current group, the draft and the saved
 * groups; storage failures; keyboard; widths.
 */
let P: Prepared | null = null;
const prep = () => (P ??= prepare(runPipeline(PUBLISHED_SEED).adam));
const ev = (g: unknown) => {
  const r = evaluate(prep(), g);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r;
};
const key = (g: unknown) => {
  const r = canonicalize(g);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.key;
};

type Json = Record<string, unknown>;
const ITT = { v: 1, population: 'ITT', where: { and: [] } };
const RAS_LEFT = {
  v: 1,
  population: 'ITT',
  where: {
    and: [
      { field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] },
      { field: 'ADSL.PRIMSIDE', op: 'in', value: ['LEFT'] },
    ],
  },
};
const SEX_F = { v: 1, population: 'ITT', where: { field: 'ADSL.SEX', op: 'in', value: ['F'] } };
const OLD = {
  v: 1,
  population: 'ITT',
  where: { and: [{ field: 'ADSL.AGE', op: 'gt', value: 70 }] },
};

// ---------- page helpers ----------

const current = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { cancerlens: { group: { get(): unknown } } }).cancerlens.group.get(),
  );
const setCurrent = (page: Page, g: unknown) =>
  page.evaluate(
    (x) =>
      (
        window as unknown as { cancerlens: { group: { set(g: unknown): boolean } } }
      ).cancerlens.group.set(x),
    g,
  );

/** Open the explore page (after setting the current group, when given) and wait for counts. */
async function openExplore(page: Page, group?: unknown, locale = 'en') {
  if (group) {
    await page.goto(`/${locale}/`);
    await waitForData(page);
    expect(await setCurrent(page, group)).toBe(true);
  }
  await page.goto(`/${locale}/explore/`);
  await ready(page);
}
async function ready(page: Page) {
  await expect(page.getByTestId('x-builder')).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(
      async () =>
        (await page.getByTestId('x-incomplete').count()) > 0 ||
        /\d/.test((await page.getByTestId('x-group-count').textContent()) ?? ''),
      { timeout: 30_000 },
    )
    .toBe(true);
}
const node = (page: Page, path: string) =>
  page.locator(`[data-testid="x-node"][data-path="${path}"]`);
const head = (page: Page, path: string) => node(page, path).locator(':scope > .cl-xblock__head');
const addBar = (page: Page, path: string) =>
  node(page, path).locator(':scope > [data-testid="x-addbar"]');
const M = async (page: Page) => int(await page.getByTestId('x-group-count').textContent());

async function pickField(page: Page, path: string, id: string) {
  await node(page, path).getByTestId('x-field').click();
  await page.getByTestId('x-field-search').fill(id.slice(id.indexOf('.') + 1));
  await page.getByTestId('x-picker').locator(`[data-field="${id}"]`).first().click();
  await expect(node(page, path).getByTestId('x-field')).toHaveAttribute('data-field', id);
}

/** Fill a fresh leaf at `path` with a condition, through the inputs. */
async function fillLeaf(page: Page, path: string, leaf: Json) {
  const n = node(page, path);
  await pickField(page, path, leaf['field'] as string);
  const op = leaf['op'] as string;
  await n.getByTestId('x-op').selectOption(op);
  const v = leaf['value'];
  if (op === 'in' || op === 'notIn') {
    if ((await n.getByTestId('x-open-input').count()) > 0)
      for (const x of v as string[]) {
        await n.getByTestId('x-open-input').fill(x);
        await n.getByTestId('x-open-input').press('Enter');
      }
    else
      for (const x of v as unknown[]) await n.locator(`input[data-value="${String(x)}"]`).check();
  } else if (op === 'between') {
    for (const end of ['min', 'max'] as const) {
      const x = (v as Json)[end];
      if (x === undefined) continue;
      const input = n.getByTestId(`x-${end}`);
      // an ordinal's list shows the values' names (U1): choose by its place in the registry
      if ((await input.evaluate((e) => e.tagName)) === 'SELECT')
        await input.selectOption({
          value: String(fieldOf(leaf['field'] as string)!.values!.indexOf(x as never)),
        });
      else await input.fill(String(x));
    }
  } else if (op === 'lt' || op === 'gt') await n.getByTestId('x-num').fill(String(v));
  else if (op === 'is') await n.getByTestId(`x-flag-${v as string}`).click();
}

/** Build the children of the block at `path` (already there, empty). */
async function fillBlock(page: Page, path: string, block: Json) {
  const t = 'or' in block ? 'or' : 'and';
  if (t === 'or') await head(page, path).getByTestId('x-conn-or').click();
  const kids = block[t] as Json[];
  for (let i = 0; i < kids.length; i++) {
    const k = kids[i]!;
    const at = `${path}.${t}[${i}]`;
    if ('field' in k) {
      await addBar(page, path).getByTestId('x-add-leaf').click();
      await fillLeaf(page, at, k);
    } else if ('not' in k) {
      const inner = k['not'] as Json;
      if ('field' in inner) {
        await addBar(page, path).getByTestId('x-add-not').click();
        await fillLeaf(page, `${at}.not`, inner);
      } else {
        // a block first, then wrapped in not
        await addBar(page, path).getByTestId('x-add-block').click();
        await fillBlock(page, at, inner);
        await head(page, at).getByTestId('x-wrap-not').click();
      }
    } else if ('exists' in k) {
      await addBar(page, path).getByTestId('x-add-exists').click();
      await head(page, at)
        .getByTestId('x-dataset')
        .selectOption(k['exists'] as string);
      if (k['atLeast'] !== undefined)
        await head(page, at).getByTestId('x-atleast').fill(String(k['atLeast']));
      await fillBlock(page, `${at}.where`, k['where'] as Json);
    } else {
      await addBar(page, path).getByTestId('x-add-block').click();
      await fillBlock(page, at, k);
    }
  }
}

/** Build a group from the default (ITT, no condition) with the interface. */
async function build(page: Page, g: Json) {
  if (g['population'] !== 'ITT')
    await page.getByTestId('x-population').selectOption(g['population'] as string);
  await fillBlock(page, 'where', g['where'] as Json);
}

/** Every node's count on the page, by path: subjects and records. */
const pageNodes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-testid=x-node]')].map((n) => {
      const c =
        n.dataset['kind'] === 'leaf'
          ? n.querySelector<HTMLElement>('[data-testid=x-count]')
          : n.querySelector<HTMLElement>(':scope > .cl-xblock__head [data-testid=x-count]');
      return {
        path: n.dataset['path']!,
        subjects: Number(c?.dataset['subjects']),
        records: c?.dataset['records'] ? Number(c.dataset['records']) : undefined,
      };
    }),
  );

/** The page's M and every node count equal the engine's on the same group. */
async function expectCounts(page: Page, g: unknown) {
  const r = ev(g);
  await expect(page.getByTestId('x-group-count')).toHaveText(String(r.count));
  await expect(page.getByTestId('x-total')).toHaveText(String(r.base));
  const shown = await pageNodes(page);
  expect(shown.map((n) => n.path).sort()).toEqual(r.nodes.map((n) => n.path).sort());
  for (const n of r.nodes) {
    const s = shown.find((x) => x.path === n.path)!;
    expect(s.subjects, n.path).toBe(n.subjects);
    expect(s.records, n.path).toBe(n.records);
  }
  return r;
}

// ---------- groups built with the interface ----------

const firstIds = () => {
  const p = prep();
  const ids = p.ids.slice(0, 3);
  const sites = [...new Set(p.subjectColumns.get('ADSL.SITEID') as string[])].slice(0, 2);
  return { ids, sites };
};

const CASES: [string, () => Json][] = [
  ['category in (the example), and', () => RAS_LEFT],
  [
    'category notIn, isMissing, notMissing; or; SCREENED',
    () => ({
      v: 1,
      population: 'SCREENED',
      where: {
        or: [
          { field: 'ADSL.SEX', op: 'notIn', value: ['F'] },
          { field: 'ADSL.RASSTAT', op: 'isMissing' },
          { field: 'ADSL.BRAFSTAT', op: 'notMissing' },
        ],
      },
    }),
  ],
  [
    'ordinal in and between (both ends, one end)',
    () => ({
      v: 1,
      population: 'ITT',
      where: {
        and: [
          { field: 'ADSL.STAGEDX', op: 'in', value: ['III', 'IV'] },
          { field: 'ADSL.ECOGBL', op: 'between', value: { min: 1, max: 3 } },
          { field: 'ADSL.AGEGR1', op: 'between', value: { min: '>=65' } },
        ],
      },
    }),
  ],
  [
    'ordinal isMissing / notMissing, inside not',
    () => ({
      v: 1,
      population: 'SCREENED',
      where: {
        and: [
          { field: 'ADSL.ECOGBL', op: 'notMissing' },
          { not: { field: 'ADSL.STAGEDX', op: 'isMissing' } },
        ],
      },
    }),
  ],
  [
    'flag is / isMissing / notMissing (Y / N flags), and inside or',
    () => ({
      v: 1,
      population: 'SCREENED',
      where: {
        or: [
          { field: 'ADSL.LIVMETFL', op: 'isMissing' },
          {
            and: [
              { field: 'ADSL.SYNMETFL', op: 'notMissing' },
              { field: 'ADSL.LIVMETFL', op: 'is', value: 'N' },
            ],
          },
        ],
      },
    }),
  ],
  [
    'number between and lt',
    () => ({
      v: 1,
      population: 'ITT',
      where: {
        and: [
          { field: 'ADSL.AGE', op: 'between', value: { min: 50, max: 70 } },
          { field: 'ADSL.BSLD', op: 'lt', value: 100.5 },
        ],
      },
    }),
  ],
  [
    'number gt, isMissing, notMissing; or',
    () => ({
      v: 1,
      population: 'ITT',
      where: {
        or: [
          { field: 'ADSL.AGE', op: 'gt', value: 75 },
          { field: 'ADSL.TRTDURD', op: 'isMissing' },
          { field: 'ADSL.BSLD', op: 'between', value: { max: 40 } },
          { field: 'ADSL.METORGN', op: 'notMissing' },
        ],
      },
    }),
  ],
  [
    'date between, isMissing and notMissing',
    () => ({
      v: 1,
      population: 'ITT',
      where: {
        and: [
          { field: 'ADSL.RANDDT', op: 'between', value: { min: '2023-01-01', max: '2023-12-31' } },
          { field: 'ADSL.DTHDT', op: 'isMissing' },
          { field: 'ADSL.TRTSDT', op: 'notMissing' },
        ],
      },
    }),
  ],
  [
    'derived fields: BOR, PFS event, worst AE grade; RSEVAL',
    () => ({
      v: 1,
      population: 'RSEVAL',
      where: {
        and: [
          { field: 'DERIVED.BOR', op: 'in', value: ['CR', 'PR'] },
          { field: 'DERIVED.PFSEVFL', op: 'is', value: 'Y' },
          { field: 'DERIVED.AEWORST', op: 'between', value: { min: 3 } },
        ],
      },
    }),
  ],
  [
    'exists ADAE: one record of grade >= 3 diarrhoea; SAF',
    () => ({
      v: 1,
      population: 'SAF',
      where: {
        and: [
          {
            exists: 'ADAE',
            where: {
              and: [
                { field: 'ADAE.AEDECOD', op: 'in', value: ['Diarrhoea'] },
                { field: 'ADAE.ATOXGRN', op: 'between', value: { min: 3 } },
              ],
            },
          },
        ],
      },
    }),
  ],
  [
    'exists ADTR atLeast 2 and exists ADTTE; a Y / null flag inside',
    () => ({
      v: 1,
      population: 'ITT',
      where: {
        and: [
          {
            exists: 'ADTR',
            atLeast: 2,
            where: {
              and: [
                { field: 'ADTR.PCHG', op: 'between', value: { max: -30 } },
                { field: 'ADTR.ANL01FL', op: 'is', value: 'Y' },
              ],
            },
          },
          {
            exists: 'ADTTE',
            where: {
              and: [
                { field: 'ADTTE.PARAMCD', op: 'in', value: ['OS'] },
                { field: 'ADTTE.CNSR', op: 'in', value: [0] },
              ],
            },
          },
        ],
      },
    }),
  ],
  [
    'open categories: USUBJID and SITEID typed in',
    () => {
      const { ids, sites } = firstIds();
      return {
        v: 1,
        population: 'SCREENED',
        where: {
          or: [
            { field: 'ADSL.USUBJID', op: 'in', value: ids },
            { field: 'ADSL.SITEID', op: 'in', value: sites },
          ],
        },
      };
    },
  ],
  [
    'not around an or of derived fields; a Y / null flag is N',
    () => ({
      v: 1,
      population: 'ITT',
      where: {
        and: [
          { field: 'ADSL.DTHFL', op: 'is', value: 'N' },
          {
            not: {
              or: [
                { field: 'DERIVED.CBOR', op: 'in', value: ['CR', 'PR'] },
                { field: 'DERIVED.OSEVFL', op: 'isMissing' },
              ],
            },
          },
        ],
      },
    }),
  ],
  [
    'not inside exists; exists ADRS with an ordinal range',
    () => ({
      v: 1,
      population: 'SCREENED',
      where: {
        and: [
          { field: 'ADSL.DTHDT', op: 'notMissing' },
          {
            exists: 'ADAE',
            where: { and: [{ not: { field: 'ADAE.AESER', op: 'is', value: 'Y' } }] },
          },
          {
            exists: 'ADRS',
            where: {
              and: [
                { field: 'ADRS.PARAMCD', op: 'in', value: ['OVR'] },
                { field: 'ADRS.AVALC', op: 'between', value: { min: 'PD' } },
              ],
            },
          },
        ],
      },
    }),
  ],
];

/** Every kind × operator of a leaf in a condition. */
function kindOps(x: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(x)) for (const k of x) kindOps(k, out);
  else if (x && typeof x === 'object') {
    const o = x as Json;
    if (typeof o['field'] === 'string')
      out.add(`${fieldOf(o['field'])!.kind}:${o['op'] as string}`);
    for (const k of ['and', 'or', 'not', 'where'] as const) if (k in o) kindOps(o[k], out);
  }
  return out;
}

test('the groups built below cover every kind × operator the builder offers', () => {
  const all = new Set(PICK_FIELDS.flatMap((f) => opsFor(f).map((o) => `${f.kind}:${o}`)));
  const built = new Set<string>();
  for (const [, make] of CASES) kindOps(make()['where'], built);
  expect([...built].sort()).toEqual([...all].sort());
  expect(all.size).toBe(19);
});

test.describe('groups built with the interface give the engine numbers on every page', () => {
  test.setTimeout(120_000);
  for (const [name, make] of CASES)
    test(name, async ({ page }) => {
      const g = make();
      await openExplore(page);
      await build(page, g);
      const r = await expectCounts(page, g);
      expect(r.count).toBeGreaterThan(0);
      await expect(page.getByTestId('x-unapplied')).toBeVisible();
      await page.getByTestId('x-apply').click();
      await expect(page.getByTestId('x-same')).toBeVisible();
      // the applied group is the one built, condition for condition
      expect(key(await current(page))).toBe(key(g));
      await expect(page.getByTestId('group-current')).toHaveText(String(r.count));
      // the data page, the charts page and the analysis page count the same patients
      await page.goto('/en/data/?layer=adam&table=ADSL');
      await expect(page.getByTestId('count-line')).toHaveAttribute(
        'data-subjects',
        String(r.count),
        {
          timeout: 30_000,
        },
      );
      for (const [path, tile] of [
        ['charts', 'charts-age'],
        ['analysis', 'analysis-response'],
      ] as const) {
        await page.goto(`/en/${path}/`);
        await expect(page.getByTestId('group-current')).toHaveText(String(r.count), {
          timeout: 30_000,
        });
        await page.getByTestId(`view-${tile}`).getByTestId('tile-method').click();
        await expect(page.locator('[data-testid=method-popover][data-state=open]')).toContainText(
          `${r.count.toLocaleString('en-US')} patients in the current group`,
        );
        await page.keyboard.press('Escape');
      }
      // after a reload, and in another language, the same numbers
      await page.goto('/en/explore/');
      await ready(page);
      await expectCounts(page, g);
      await switchLanguage(page, '日本語');
      await expect(page).toHaveURL(/\/ja\/explore\/$/);
      await ready(page);
      await expectCounts(page, g);
      await expect(page.getByTestId('x-same')).toBeVisible();
    });
});

// ---------- transitions ----------

test.describe('transitions of the current group, the draft and the saved groups', () => {
  test('change a condition: the draft differs, the current group does not', async ({ page }) => {
    await openExplore(page, RAS_LEFT);
    await expect(page.getByTestId('x-same')).toBeVisible();
    await expect(page.getByTestId('x-apply')).toBeDisabled();
    await node(page, 'where.and[1]').locator('input[data-value="RIGHT"]').check();
    await expect(page.getByTestId('x-unapplied')).toBeVisible();
    expect(key(await current(page))).toBe(key(RAS_LEFT));
    await expect(page.getByTestId('group-current')).toHaveText('222');
    await expect(page.getByTestId('x-group-count')).toHaveText(
      String(
        ev({
          ...RAS_LEFT,
          where: {
            and: [
              RAS_LEFT.where.and[0],
              { field: 'ADSL.PRIMSIDE', op: 'in', value: ['LEFT', 'RIGHT'] },
            ],
          },
        }).count,
      ),
    );
    await expect(page.getByTestId('x-apply-note')).toContainText('Apply: every page then shows');
  });

  test('apply, discard, restore the default @smoke', async ({ page }) => {
    await openExplore(page);
    await expect(page.getByTestId('x-reset')).toBeDisabled();
    await page.getByTestId('x-example').click();
    await expect(page.getByTestId('x-unapplied')).toBeVisible();
    // the example is not applied by itself
    expect(key(await current(page))).toBe(key(ITT));
    await expect(page.getByTestId('x-group-count')).toHaveText('222');
    await page.getByTestId('x-discard').click();
    await expect(page.getByTestId('x-same')).toBeVisible();
    await expect(page.getByTestId('x-group-count')).toHaveText('467');
    await page.getByTestId('x-example').click();
    await page.getByTestId('x-apply').click();
    expect(key(await current(page))).toBe(key(RAS_LEFT));
    await expect(page.getByTestId('group-current')).toHaveText('222');
    await expect(page.getByTestId('x-same')).toBeVisible();
    await expect(page.getByTestId('x-done')).toHaveText(
      'Applied: every page now shows 222 patients.',
    );
    // restore: the current group and the draft are the default again
    await node(page, 'where.and[0]').locator('input[data-value="MUTANT"]').check();
    await page.getByTestId('x-reset').click();
    expect(key(await current(page))).toBe(key(ITT));
    await expect(page.getByTestId('x-same')).toBeVisible();
    await expect(page.getByTestId('x-empty')).toBeVisible();
    await expect(page.getByTestId('x-group-count')).toHaveText('467');
  });

  test('a group of 0 patients can be applied; an incomplete one cannot be applied or saved', async ({
    page,
  }) => {
    await openExplore(page);
    await addBar(page, 'where').getByTestId('x-add-leaf').click();
    await expect(page.getByTestId('x-incomplete')).toHaveText(
      'The conditions are not complete yet.',
    );
    await expect(page.getByTestId('x-group-count')).toHaveCount(0);
    await expect(page.getByTestId('x-apply')).toBeDisabled();
    await expect(page.getByTestId('x-apply-note')).toHaveText(
      'Complete the conditions to apply them.',
    );
    await page.getByTestId('x-save-name').fill('Half');
    await expect(page.getByTestId('x-save')).toBeDisabled();
    await fillLeaf(page, 'where.and[0]', { field: 'ADSL.AGE', op: 'gt', value: 200 });
    await expect(page.getByTestId('x-group-count')).toHaveText('0');
    await expect(page.getByTestId('x-apply-note')).toHaveText(
      'Apply: every page then shows these 0 patients.',
    );
    await page.getByTestId('x-apply').click();
    await expect(page.getByTestId('group-current')).toHaveText('0');
  });

  test('save, update with the draft, use, rename, delete @smoke', async ({ page }) => {
    await openExplore(page);
    await expect(page.getByTestId('x-saved-empty')).toBeVisible();
    // save as a new group: the draft now carries its name, the current group is unchanged
    await page.getByTestId('x-example').click();
    await page.getByTestId('x-save-name').fill('  RAS wild-type, left  ');
    await page.getByTestId('x-save').click();
    const items = page.getByTestId('x-saved-item');
    await expect(items).toHaveCount(1);
    await expect(items.getByTestId('x-saved-name')).toHaveText('RAS wild-type, left');
    await expect(items.getByTestId('x-saved-n')).toHaveText('222 patients');
    await expect(page.getByTestId('x-saved-as')).toContainText('Saved as “RAS wild-type, left”');
    await expect(page.getByTestId('x-notice')).toHaveText('Saved “RAS wild-type, left”.');
    expect(key(await current(page))).toBe(key(ITT));
    await expect(page.getByTestId('x-save-name')).toHaveValue('');
    // the same conditions are not saved twice
    await page.getByTestId('x-save-name').fill('Again');
    await page.getByTestId('x-save').click();
    await expect(items).toHaveCount(1);
    await expect(page.getByTestId('x-notice')).toHaveText(
      '⚠ These conditions are already saved as “RAS wild-type, left”.',
    );
    // update: the saved group takes the draft
    await node(page, 'where.and[1]').locator('input[data-value="RIGHT"]').check();
    await expect(page.getByTestId('x-saved-as')).toHaveCount(0);
    await items.getByTestId('x-saved-update').click();
    await expect(items.getByTestId('x-saved-n')).toHaveText(
      `${ev({ v: 1, population: 'ITT', where: { and: [RAS_LEFT.where.and[0], { field: 'ADSL.PRIMSIDE', op: 'in', value: ['LEFT', 'RIGHT'] }] } }).count} patients`,
    );
    await expect(page.getByTestId('x-saved-as')).toBeVisible();
    expect(key(await current(page))).toBe(key(ITT));
    // use: it becomes the current group, the draft follows, "In use"
    await page.getByTestId('x-reset').click();
    await items.getByTestId('x-saved-use').click();
    const stored = JSON.parse(
      (await page.evaluate(() => localStorage.getItem('cl-saved-groups')))!,
    );
    expect(key(await current(page))).toBe(key(stored.groups[0].group));
    await expect(items.getByTestId('x-saved-inuse')).toHaveText('In use');
    await expect(page.getByTestId('x-same')).toBeVisible();
    // rename in place: Escape cancels, Enter keeps
    await items.getByTestId('x-saved-rename').click();
    await expect(page.getByTestId('x-rename-input')).toBeFocused();
    await page.getByTestId('x-rename-input').fill('Nope');
    await page.keyboard.press('Escape');
    await expect(items.getByTestId('x-saved-name')).toHaveText('RAS wild-type, left');
    await expect(items.getByTestId('x-saved-rename')).toBeFocused();
    await items.getByTestId('x-saved-rename').click();
    await page.getByTestId('x-rename-input').fill('RAS wild-type');
    await page.keyboard.press('Enter');
    await expect(items.getByTestId('x-saved-name')).toHaveText('RAS wild-type');
    await expect(items.getByTestId('x-saved-rename')).toBeFocused();
    // delete: the current group and the draft stay
    const before = key(await current(page));
    await items.getByTestId('x-saved-delete').click();
    await expect(page.getByTestId('x-confirm')).toBeVisible();
    await expect(page.getByTestId('x-confirm')).toContainText('Delete “RAS wild-type”?');
    await page.getByTestId('x-confirm-delete').click();
    await expect(items).toHaveCount(0);
    expect(key(await current(page))).toBe(before);
    await expect(page.getByTestId('x-same')).toBeVisible();
    await expect(page.getByTestId('x-save-name')).toBeFocused();
  });

  test('the data page writes the current group: a clean draft follows, a changed one stays', async ({
    page,
  }) => {
    await openExplore(page, RAS_LEFT);
    // a draft applied (now equal to the current group, and kept) follows too
    await node(page, 'where.and[1]').locator('input[data-value="RIGHT"]').check();
    await page.getByTestId('x-apply').click();
    await node(page, 'where.and[1]').locator('input[data-value="RIGHT"]').uncheck();
    await node(page, 'where.and[1]').locator('input[data-value="RIGHT"]').check();
    await expect(page.getByTestId('x-same')).toBeVisible();
    // clean draft: follows
    await page
      .getByRole('navigation', { name: 'Modules' })
      .getByRole('link', { name: 'Data' })
      .click();
    await expect(page.getByTestId('count-line')).toBeVisible({ timeout: 30_000 });
    expect(await setCurrent(page, SEX_F)).toBe(true);
    await page
      .getByRole('navigation', { name: 'Modules' })
      .getByRole('link', { name: 'Explore' })
      .click();
    await ready(page);
    await expect(page.getByTestId('x-same')).toBeVisible();
    await expectCounts(page, SEX_F);
    // changed draft: kept, with unapplied changes (a root that is one condition: adding puts
    // both in an and)
    await page
      .locator('.cl-xblock--root > [data-testid=x-addbar]')
      .getByTestId('x-add-leaf')
      .click();
    await fillLeaf(page, 'where.and[1]', { field: 'ADSL.AGE', op: 'gt', value: 70 });
    await page
      .getByRole('navigation', { name: 'Modules' })
      .getByRole('link', { name: 'Data' })
      .click();
    await expect(page.getByTestId('count-line')).toBeVisible({ timeout: 30_000 });
    expect(await setCurrent(page, OLD)).toBe(true);
    await page
      .getByRole('navigation', { name: 'Modules' })
      .getByRole('link', { name: 'Explore' })
      .click();
    await ready(page);
    await expect(page.getByTestId('x-unapplied')).toBeVisible();
    const kept = {
      v: 1,
      population: 'ITT',
      where: { and: [SEX_F.where, { field: 'ADSL.AGE', op: 'gt', value: 70 }] },
    };
    await expectCounts(page, kept);
    await expect(page.getByTestId('group-current')).toHaveText(String(ev(OLD).count));
  });

  test('a language switch keeps the draft; a reload drops it', async ({ page }) => {
    await openExplore(page, RAS_LEFT);
    await node(page, 'where.and[1]').locator('input[data-value="RIGHT"]').check();
    await expect(page.getByTestId('x-unapplied')).toBeVisible();
    await switchLanguage(page, '中文');
    await expect(page).toHaveURL(/\/zh\/explore\/$/);
    await ready(page);
    await expect(page.getByTestId('x-unapplied')).toContainText(
      '有未应用的改动：网站仍按当前组显示。',
    );
    await expect(node(page, 'where.and[1]').locator('input[data-value="RIGHT"]')).toBeChecked();
    await page.reload();
    await ready(page);
    await expect(page.getByTestId('x-same')).toBeVisible();
    await expect(node(page, 'where.and[1]').locator('input[data-value="RIGHT"]')).not.toBeChecked();
    await expectCounts(page, RAS_LEFT);
  });

  test('another tab writes the saved groups: this tab reads them again', async ({
    page,
    context,
  }) => {
    await openExplore(page);
    const other = await context.newPage();
    await other.goto('/en/explore/');
    await ready(other);
    await other.getByTestId('x-example').click();
    await other.getByTestId('x-save-name').fill('From the other tab');
    await other.getByTestId('x-save').click();
    await expect(page.getByTestId('x-saved-item')).toHaveCount(1);
    await expect(page.getByTestId('x-saved-name')).toHaveText('From the other tab');
    // a change here keeps the other tab's entry (read before write)
    await page.getByTestId('x-example').click();
    await node(page, 'where.and[0]').locator('input[data-value="MUTANT"]').check();
    await page.getByTestId('x-save-name').fill('Here');
    await page.getByTestId('x-save').click();
    await expect(other.getByTestId('x-saved-name')).toHaveText(['From the other tab', 'Here']);
    // the other tab deletes one: gone here too; the current group of this tab is unchanged
    await other.getByTestId('x-saved-delete').first().click();
    await other.getByTestId('x-confirm-delete').click();
    await expect(page.getByTestId('x-saved-name')).toHaveText(['Here']);
    expect(key(await current(page))).toBe(key(ITT));
    await other.close();
  });
});

// ---------- saved groups ----------

const store = (groups: unknown[]) => JSON.stringify({ version: 1, groups });
const entry = (id: string, name: string, group: unknown) => ({ id, name, group });

test('another tab writes the current group: the explore page follows; a clean draft too', async ({
  page,
  context,
}) => {
  await openExplore(page, RAS_LEFT);
  const other = await context.newPage();
  await other.goto('/en/');
  await waitForData(other);
  expect(await setCurrent(other, SEX_F)).toBe(true);
  // this tab reads it again: the badge, the current group and the (clean) draft follow
  await expect(page.getByTestId('group-current')).toHaveText(String(ev(SEX_F).count));
  expect(key(await current(page))).toBe(key(SEX_F));
  await expectCounts(page, SEX_F);
  await expect(page.getByTestId('x-same')).toBeVisible();
  // the other tab restores the default (the key is written again): followed as well
  await other.evaluate(() =>
    (window as unknown as { cancerlens: { group: { reset(): void } } }).cancerlens.group.reset(),
  );
  await expect(page.getByTestId('group-current')).toHaveText('467');
  await other.close();
});

test('another tab writes the current group while the draft has changes: the draft stays', async ({
  page,
  context,
}) => {
  await openExplore(page, RAS_LEFT);
  await node(page, 'where.and[1]').locator('input[data-value="RIGHT"]').check();
  await expect(page.getByTestId('x-unapplied')).toBeVisible();
  const other = await context.newPage();
  await other.goto('/en/');
  await waitForData(other);
  expect(await setCurrent(other, SEX_F)).toBe(true);
  await expect(page.getByTestId('group-current')).toHaveText(String(ev(SEX_F).count));
  await expect(page.getByTestId('x-unapplied')).toBeVisible();
  await expect(node(page, 'where.and[1]').locator('input[data-value="RIGHT"]')).toBeChecked();
  expect(key(await current(page))).toBe(key(SEX_F));
  await other.close();
});

test('another tab writes the current group: other pages follow only after a reload', async ({
  page,
  context,
}) => {
  await page.goto('/en/data/?layer=adam&table=ADSL');
  await waitForData(page);
  const other = await context.newPage();
  await other.goto('/en/');
  await waitForData(other);
  expect(await setCurrent(other, SEX_F)).toBe(true);
  await page.waitForTimeout(500);
  await expect(page.getByTestId('group-current')).toHaveText('467');
  await page.reload();
  await waitForData(page);
  await expect(page.getByTestId('group-current')).toHaveText(String(ev(SEX_F).count));
  await other.close();
});

test.describe('saved groups', () => {
  test('three saved groups: switch between them, rename, delete the middle one, reload @smoke', async ({
    page,
  }) => {
    await page.addInitScript(
      (v) => {
        if (!sessionStorage.getItem('seeded')) {
          sessionStorage.setItem('seeded', '1');
          localStorage.setItem('cl-saved-groups', v);
        }
      },
      store([
        entry('a', 'Women', SEX_F),
        entry('b', 'RAS left', RAS_LEFT),
        entry('c', 'Over 70', OLD),
      ]),
    );
    await openExplore(page);
    const items = page.getByTestId('x-saved-item');
    await expect(items.getByTestId('x-saved-name')).toHaveText(['Women', 'RAS left', 'Over 70']);
    await expect(items.getByTestId('x-saved-n')).toHaveText(
      [SEX_F, RAS_LEFT, OLD].map((g) => `${ev(g).count} patients`),
    );
    for (const [i, g] of [
      [1, RAS_LEFT],
      [0, SEX_F],
      [2, OLD],
    ] as const) {
      await items.nth(i).getByTestId('x-saved-use').click();
      expect(key(await current(page))).toBe(key(g));
      await expect(page.locator('[data-testid=x-saved-item][data-inuse]')).toHaveCount(1);
      await expect(items.nth(i).getByTestId('x-saved-inuse')).toBeVisible();
      await expectCounts(page, g);
      await expect(page.getByTestId('x-notice')).toContainText('is now the current group');
    }
    // a name already used (any case) is refused at the input
    await items.nth(0).getByTestId('x-saved-rename').click();
    await page.getByTestId('x-rename-input').fill('over 70');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('x-rename-input')).toHaveAttribute('aria-invalid', 'true');
    await expect(items.nth(0).getByTestId('x-error')).toHaveText(
      '⚠ A saved group already has this name: choose another.',
    );
    await page.getByTestId('x-rename-input').fill('Female patients');
    await page.keyboard.press('Enter');
    // delete the middle one: focus goes to the next one
    await items.nth(1).getByTestId('x-saved-delete').click();
    await page.getByTestId('x-confirm-delete').click();
    await expect(items.getByTestId('x-saved-name')).toHaveText(['Female patients', 'Over 70']);
    await expect(items.nth(1).getByTestId('x-saved-use')).toBeFocused();
    await page.reload();
    await ready(page);
    await expect(items.getByTestId('x-saved-name')).toHaveText(['Female patients', 'Over 70']);
    await expect(items.nth(1).getByTestId('x-saved-inuse')).toBeVisible();
  });

  test('a stored list that cannot be read is cleared, with one sentence @smoke', async ({
    page,
  }) => {
    await page.addInitScript(() =>
      localStorage.setItem('cl-saved-groups', '{"version":1,"groups":'),
    );
    await openExplore(page);
    await expect(page.getByTestId('x-notice')).toHaveText(
      '⚠ The saved groups could not be read and were cleared.',
    );
    await expect(page.getByTestId('x-saved-empty')).toBeVisible();
  });

  test('entries that cannot be read are removed, the others kept', async ({ page }) => {
    await page.addInitScript(
      (v) => {
        if (!sessionStorage.getItem('seeded')) {
          sessionStorage.setItem('seeded', '1');
          localStorage.setItem('cl-saved-groups', v);
        }
      },
      store([
        entry('a', 'Women', SEX_F),
        entry('b', 'Gone', {
          v: 1,
          population: 'ITT',
          where: { field: 'ADSL.NOPE', op: 'in', value: ['x'] },
        }),
        entry('c', 'women', OLD),
        entry('d', 'RAS left', RAS_LEFT),
      ]),
    );
    await openExplore(page);
    await expect(page.getByTestId('x-notice')).toHaveText(
      '⚠ 2 saved groups could not be read and were removed.',
    );
    await expect(page.getByTestId('x-saved-name')).toHaveText(['Women', 'RAS left']);
    const left = JSON.parse((await page.evaluate(() => localStorage.getItem('cl-saved-groups')))!);
    expect(left.groups.map((g: { id: string }) => g.id)).toEqual(['a', 'd']);
  });

  test('a long name without spaces wraps; 80 characters at most', async ({ page }) => {
    await openExplore(page);
    await page.getByTestId('x-example').click();
    await page.getByTestId('x-save-name').fill('x'.repeat(81));
    await page.getByTestId('x-save').click();
    await expect(page.getByTestId('x-save-name')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('x-error')).toHaveText(
      '⚠ A name has at most 80 characters: shorten it.',
    );
    await page.getByTestId('x-save-name').fill('<b>' + 'x'.repeat(77));
    await page.getByTestId('x-save').click();
    await expect(page.getByTestId('x-saved-name')).toHaveText('<b>' + 'x'.repeat(77));
    const panel = await page.getByTestId('x-saved').boundingBox();
    const name = await page.getByTestId('x-saved-name').boundingBox();
    expect(name!.x + name!.width).toBeLessThanOrEqual(panel!.x + panel!.width);
  });

  test('full storage: the change fails, the list stays, one sentence @smoke', async ({ page }) => {
    await page.addInitScript(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k: string, v: string) {
        if (k === 'cl-saved-groups') throw new DOMException('full', 'QuotaExceededError');
        return set.call(this, k, v);
      };
    });
    await openExplore(page);
    await page.getByTestId('x-example').click();
    await page.getByTestId('x-save-name').fill('Kept?');
    await page.getByTestId('x-save').click();
    await expect(page.getByTestId('x-notice')).toHaveText(
      "⚠ The browser's storage is full: the change was not saved.",
    );
    await expect(page.getByTestId('x-saved-item')).toHaveCount(0);
    await expect(page.getByTestId('x-save-name')).toHaveValue('Kept?');
  });

  test('storage not available: the page works, saving is off and says so', async ({ page }) => {
    await page.addInitScript(() => {
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (k: string) {
        if (k === 'cl-saved-groups') throw new DOMException('blocked', 'SecurityError');
        return get.call(this, k);
      };
    });
    await openExplore(page);
    await expect(page.getByTestId('x-notice')).toHaveText(
      '⚠ This browser does not let the site store data, so groups cannot be saved here.',
    );
    await expect(page.getByTestId('x-save')).toBeDisabled();
    await page.getByTestId('x-example').click();
    await page.getByTestId('x-apply').click();
    await expect(page.getByTestId('group-current')).toHaveText('222');
  });

  test('50 saved groups: no more can be saved', async ({ page }) => {
    const many = Array.from({ length: 50 }, (_, i) =>
      entry(`i${i}`, `Age over ${i}`, {
        v: 1,
        population: 'ITT',
        where: { field: 'ADSL.AGE', op: 'gt', value: i },
      }),
    );
    await page.addInitScript((v) => localStorage.setItem('cl-saved-groups', v), store(many));
    await openExplore(page);
    await expect(page.getByTestId('x-saved-item')).toHaveCount(50);
    await expect(page.getByTestId('x-saved-count')).toHaveText('50 of 50');
    await expect(page.getByTestId('x-saved-full')).toBeVisible();
    await page.getByTestId('x-example').click();
    await expect(page.getByTestId('x-save')).toBeDisabled();
  });
});

// ---------- the builder ----------

test.describe('the builder', () => {
  test('a group written by the data page (exists, a joined ADSL column) opens unchanged', async ({
    page,
  }) => {
    // the data page's filter of a record column: one exists around the values
    await page.goto('/en/data/?layer=adam&table=ADAE');
    await waitForData(page);
    await expect(page.getByTestId('count-line')).toBeVisible({ timeout: 30_000 });
    await page
      .locator('[role=columnheader][data-col="ATOXGRN"] .cl-grid__hdist > *')
      .first()
      .click();
    const opts = page.getByTestId('filter-list').locator('[role=option]');
    await opts.nth(2).click();
    await opts.nth(3).click();
    await page.getByTestId('filter-apply').click();
    // a joined column writes a plain ADSL leaf next to it (as the data page does, shape of brush.ts)
    const written = (await current(page)) as {
      v: 1;
      population: string;
      where: { and: unknown[] };
    };
    expect(JSON.stringify(written)).toContain('"exists":"ADAE"');
    const g = {
      ...written,
      where: { and: [...written.where.and, { field: 'ADSL.SEX', op: 'in', value: ['M'] }] },
    };
    expect(await setCurrent(page, g)).toBe(true);
    const before = JSON.stringify(await current(page));
    await page
      .getByRole('navigation', { name: 'Modules' })
      .getByRole('link', { name: 'Explore' })
      .click();
    await ready(page);
    await expect(page.getByTestId('x-same')).toBeVisible();
    await expectCounts(page, g);
    await expect(page.locator('[data-kind=exists]')).toHaveCount(1);
    expect(JSON.stringify(await current(page))).toBe(before);
  });

  test('a list that holds a value twice opens unchanged; one chip is removed at a time', async ({
    page,
  }) => {
    const id = prep().ids[0]!;
    const g = {
      v: 1,
      population: 'ITT',
      where: { and: [{ field: 'ADSL.USUBJID', op: 'in', value: [id, id] }] },
    };
    await openExplore(page, g);
    await expect(page.getByTestId('x-same')).toBeVisible();
    await expect(page.getByTestId('x-chip')).toHaveCount(2);
    await expectCounts(page, g);
    await page.getByTestId('x-chip').first().getByRole('button').click();
    await expect(page.getByTestId('x-chip')).toHaveCount(1);
    // the same group (the canonical form ignores repetition)
    await expect(page.getByTestId('x-same')).toBeVisible();
  });

  test('the builder offers only what the engine accepts', async ({ page }) => {
    await openExplore(page);
    await addBar(page, 'where').getByTestId('x-add-leaf').click();
    // outside exists: no record fields in the picker
    await node(page, 'where.and[0]').getByTestId('x-field').click();
    const opts = page.getByTestId('x-picker').getByTestId('x-field-option');
    const ids = await opts.evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset['field']!));
    expect(ids.every((id) => id.startsWith('ADSL.') || id.startsWith('DERIVED.'))).toBe(true);
    await page.getByTestId('x-field-search').fill('DTHFL');
    await page.getByTestId('x-picker').locator('[data-field="ADSL.DTHFL"]').first().click();
    // a Y / null flag has no missing-value test
    await expect(node(page, 'where.and[0]').getByTestId('x-op').locator('option')).toHaveText([
      'is',
    ]);
    // inside an exists: that dataset only, and no exists button
    await addBar(page, 'where').getByTestId('x-add-exists').click();
    await head(page, 'where.and[1]').getByTestId('x-dataset').selectOption('ADRS');
    await expect(addBar(page, 'where.and[1].where').getByTestId('x-add-exists')).toHaveCount(0);
    await addBar(page, 'where.and[1].where').getByTestId('x-add-leaf').click();
    await node(page, 'where.and[1].where.and[0]').getByTestId('x-field').click();
    const inner = await page
      .getByTestId('x-picker')
      .getByTestId('x-field-option')
      .evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset['field']!));
    expect(inner.length).toBeGreaterThan(3);
    expect(inner.every((id) => id.startsWith('ADRS.'))).toBe(true);
    await page.keyboard.press('Escape');
    // operators follow the kind (protocol §1.3)
    await pickField(page, 'where.and[1].where.and[0]', 'ADRS.ADY');
    await expect(
      node(page, 'where.and[1].where.and[0]').getByTestId('x-op').locator('option'),
    ).toHaveText([
      'is in the range',
      'is less than',
      'is greater than',
      'is missing',
      'is not missing',
    ]);
  });

  test('a click held down for a moment still adds: the error line waits for the release', async ({
    page,
  }) => {
    await openExplore(page);
    const btn = addBar(page, 'where').getByTestId('x-add-leaf');
    await btn.click();
    await pickField(page, 'where.and[0]', 'ADSL.SEX');
    // the press takes the focus from the unfinished condition; its error line would push the
    // button 29 px down before the release (the click was lost, Step 22 T-5)
    const b = (await btn.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(150);
    expect((await btn.boundingBox())!.y).toBe(b.y);
    await page.mouse.up();
    await expect(node(page, 'where.and[1]')).toHaveCount(1);
    await expect(node(page, 'where.and[0]').getByTestId('x-error')).toHaveText(
      '⚠ Choose at least one value.',
    );
  });

  // the release decides, wherever it lands: the error line still comes when the press ends on
  // another element (no click), when the browser cancels the press, and after a touch
  test('a press that ends elsewhere adds nothing, and the error line comes at the release', async ({
    page,
  }) => {
    await openExplore(page);
    const btn = addBar(page, 'where').getByTestId('x-add-leaf');
    await btn.click();
    await pickField(page, 'where.and[0]', 'ADSL.SEX');
    const b = (await btn.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(150);
    await expect(node(page, 'where.and[0]').getByTestId('x-error')).toHaveCount(0);
    const h1 = (await page.locator('h1').boundingBox())!;
    await page.mouse.move(h1.x + 5, h1.y + 5, { steps: 5 });
    await page.mouse.up();
    await expect(node(page, 'where.and[0]').getByTestId('x-error')).toHaveText(
      '⚠ Choose at least one value.',
    );
    await expect(node(page, 'where.and[1]')).toHaveCount(0);
  });

  test('a press the browser cancels (pointercancel): the error line comes', async ({ page }) => {
    await openExplore(page);
    const btn = addBar(page, 'where').getByTestId('x-add-leaf');
    await btn.click();
    await pickField(page, 'where.and[0]', 'ADSL.SEX');
    const b = (await btn.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(150);
    await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel')));
    await expect(node(page, 'where.and[0]').getByTestId('x-error')).toHaveText(
      '⚠ Choose at least one value.',
    );
    await page.mouse.up();
  });

  test.describe('touch', () => {
    test.use({ hasTouch: true });
    test('a tap on Add condition adds it; the unfinished one shows its error', async ({ page }) => {
      await openExplore(page);
      const btn = addBar(page, 'where').getByTestId('x-add-leaf');
      await btn.tap();
      await pickField(page, 'where.and[0]', 'ADSL.SEX');
      await btn.tap();
      await expect(node(page, 'where.and[1]')).toHaveCount(1);
      await expect(node(page, 'where.and[0]').getByTestId('x-error')).toHaveText(
        '⚠ Choose at least one value.',
      );
    });
  });

  test('every error the builder can cause is shown at its input (DESIGN §6D)', async ({ page }) => {
    await openExplore(page);
    const add = () => addBar(page, 'where').getByTestId('x-add-leaf').click();
    const err = async (path: string, slot: string, text: string) => {
      const line = node(page, path).locator(`[data-testid=x-error][data-slot=${slot}]`);
      await expect(line).toHaveText(`⚠ ${text}`);
      const id = await line.getAttribute('id');
      const input = node(page, path).locator(`[aria-describedby="${id}"]`).first();
      await expect(input).toHaveAttribute('aria-invalid', 'true');
    };
    // a condition just added says it is not finished only once the reader leaves it (B3):
    // here the next "Add condition" takes the focus away
    await add();
    await expect(node(page, 'where.and[0]').getByTestId('x-error')).toHaveCount(0);
    await pickField(page, 'where.and[0]', 'ADSL.SEX');
    await expect(node(page, 'where.and[0]').getByTestId('x-error')).toHaveCount(0);
    await add();
    await err('where.and[0]', 'value', 'Choose at least one value.');
    await pickField(page, 'where.and[1]', 'ADSL.AGE');
    await add();
    await err('where.and[1]', 'value', 'Enter at least one end of the range.');
    await node(page, 'where.and[1]').getByTestId('x-min').fill('70');
    await node(page, 'where.and[1]').getByTestId('x-max').fill('60');
    await err('where.and[1]', 'value', 'The lower end is greater than the upper end: swap them.');
    await node(page, 'where.and[1]').getByTestId('x-max').fill('6o');
    await err('where.and[1]', 'max', 'Enter a number, for example 60 or -2.5.');
    await pickField(page, 'where.and[2]', 'ADSL.BSLD');
    await node(page, 'where.and[2]').getByTestId('x-op').selectOption('lt');
    await add();
    await err('where.and[2]', 'value', 'Enter a number.');
    await pickField(page, 'where.and[3]', 'ADSL.RANDDT');
    await node(page, 'where.and[3]').getByTestId('x-min').fill('2023-02-29');
    await err(
      'where.and[3]',
      'min',
      'Write a calendar date as YYYY-MM-DD, for example 2023-01-31.',
    );
    await addBar(page, 'where').getByTestId('x-add-exists').click();
    await head(page, 'where.and[4]').getByTestId('x-atleast').fill('0');
    const at = head(page, 'where.and[4]').locator('[data-testid=x-error][data-slot=atLeast]');
    await expect(at).toHaveText('⚠ Enter a whole number from 1 to 10,000.');
    await expect(head(page, 'where.and[4]').getByTestId('x-atleast')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(page.getByTestId('x-incomplete')).toBeVisible();
    await expect(page.getByTestId('x-apply')).toBeDisabled();
    await expect(page.getByTestId('x-top-errors')).toHaveCount(0);
  });

  test('the limits: at 12 levels the add buttons are off and say why', async ({ page }) => {
    let w: unknown = { field: 'ADSL.SEX', op: 'in', value: ['F'] };
    for (let i = 0; i < 10; i++) w = { and: [w] };
    await openExplore(page, { v: 1, population: 'ITT', where: { and: [w] } });
    // the innermost block is at depth 11: one more level for a condition, not for a not
    const inner = 'where' + '.and[0]'.repeat(10);
    const bar = addBar(page, inner);
    await expect(bar.getByTestId('x-add-leaf')).toBeEnabled();
    await expect(bar.getByTestId('x-add-not')).toBeDisabled();
    await expect(bar.getByTestId('x-limit')).toHaveText('Conditions nest at most 12 levels deep.');
    await expect(bar.getByTestId('x-add-not')).toHaveAttribute(
      'aria-describedby',
      (await bar.getByTestId('x-limit').getAttribute('id'))!,
    );
  });

  test('removing the middle condition keeps the others and their inputs', async ({ page }) => {
    const three = {
      v: 1,
      population: 'ITT',
      where: { and: [SEX_F.where, OLD.where.and[0], RAS_LEFT.where.and[0]] },
    };
    await openExplore(page, three);
    await node(page, 'where.and[1]').getByTestId('x-remove').click();
    await expect(node(page, 'where.and[1]').getByTestId('x-field')).toHaveAttribute(
      'data-field',
      'ADSL.RASSTAT',
    );
    // a click leaves a line in its place, the focus on its Undo (B2; the keyboard path, which
    // goes on to "Add condition", is in usability.spec.ts)
    await expect(page.getByTestId('x-removed-undo')).toBeFocused();
    await expectCounts(page, { ...three, where: { and: [SEX_F.where, RAS_LEFT.where.and[0]] } });
  });

  test('not: the note on missing values; the counts are on their own, not left over', async ({
    page,
  }) => {
    const g = {
      v: 1,
      population: 'SCREENED',
      where: { and: [{ not: { field: 'ADSL.RASSTAT', op: 'in', value: ['MUTANT'] } }] },
    };
    await openExplore(page, g);
    await expect(page.getByTestId('x-not-note')).toHaveText(
      'Includes the patients with no value for it.',
    );
    await expectCounts(page, g);
    expect(await M(page)).toBe(383);
    await page.getByTestId('x-help').click();
    await expect(page.getByTestId('x-help-popover')).toContainText(
      'It is not what is left after the conditions above it.',
    );
  });

  test('the count is read out once, after the editing stops', async ({ page }) => {
    await openExplore(page, RAS_LEFT);
    const live = page.getByTestId('x-live');
    await expect(live).toHaveText('222 patients of 467 in this group.');
    await expect(live).toHaveAttribute('aria-live', 'polite');
    const box = node(page, 'where.and[1]');
    await box.locator('input[data-value="RIGHT"]').check();
    // 300 ms after the edit the old sentence is still there (the page shows the new count)
    await page.waitForTimeout(300);
    expect(await live.textContent()).toBe('222 patients of 467 in this group.');
    const want = ev({
      ...RAS_LEFT,
      where: {
        and: [
          RAS_LEFT.where.and[0],
          { field: 'ADSL.PRIMSIDE', op: 'in', value: ['LEFT', 'RIGHT'] },
        ],
      },
    }).count;
    await expect(live).toHaveText(`${want} patients of 467 in this group.`);
  });

  test('keyboard only: a group with or and not, applied, saved, deleted', async ({ page }) => {
    await openExplore(page);
    const tabTo = async (testId: string, max = 80) => {
      for (let i = 0; i < max; i++) {
        if (
          await page.evaluate(
            (id) => document.activeElement?.getAttribute('data-testid') === id,
            testId,
          )
        )
          return;
        await page.keyboard.press('Tab');
      }
      throw new Error(`no ${testId}`);
    };
    const pickByKeys = async (variable: string) => {
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('x-field-search')).toBeFocused();
      await page.keyboard.type(variable);
      await page.keyboard.press('Enter');
      // the picker closes and gives the focus back to the field
      await expect(page.getByTestId('x-picker')).toHaveCount(0);
      await expect(page.locator('[data-testid=x-field]:focus')).toHaveCount(1);
    };
    await page.getByTestId('x-population').focus();
    // a group of conditions: focus lands on its switch; make it "any"
    await tabTo('x-add-block');
    await page.keyboard.press('Enter');
    await expect(head(page, 'where.and[0]').getByTestId('x-conn-and')).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(head(page, 'where.and[0]').getByTestId('x-conn-or')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // its first condition: focus lands on the field
    await tabTo('x-add-leaf');
    await page.keyboard.press('Enter');
    await expect(node(page, 'where.and[0].or[0]').getByTestId('x-field')).toBeFocused();
    await pickByKeys('PRIMSIDE');
    await expect(node(page, 'where.and[0].or[0]').getByTestId('x-field')).toBeFocused();
    await page.keyboard.press('Tab'); // operator
    await page.keyboard.press('Tab'); // LEFT
    await page.keyboard.press('Space');
    // an exclusion: focus lands on its condition
    await tabTo('x-add-not');
    await page.keyboard.press('Enter');
    await expect(node(page, 'where.and[0].or[1].not').getByTestId('x-field')).toBeFocused();
    await pickByKeys('RASSTAT');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    const g = {
      v: 1,
      population: 'ITT',
      where: {
        and: [
          {
            or: [
              { field: 'ADSL.PRIMSIDE', op: 'in', value: ['LEFT'] },
              { not: { field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] } },
            ],
          },
        ],
      },
    };
    await expectCounts(page, g);
    await tabTo('x-apply');
    await page.keyboard.press('Enter');
    // the focus moves to the state line (Apply turns off)
    await expect(page.getByTestId('x-state')).toBeFocused();
    expect(key(await current(page))).toBe(key(g));
    await tabTo('x-save-name');
    await page.keyboard.type('Left or not wild-type');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('x-saved-name')).toHaveText('Left or not wild-type');
    await tabTo('x-saved-delete');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('x-confirm-cancel')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('x-saved-delete')).toBeFocused();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('x-confirm-delete')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('x-saved-item')).toHaveCount(0);
    await expect(page.getByTestId('x-save-name')).toBeFocused();
    // typing "i" in an input never opens the Inspector
    await expect(page.locator('#cl-inspector')).toHaveCount(0);
  });

  test('the strip badge leads to the explore page', async ({ page }) => {
    await page.goto('/en/');
    await waitForData(page);
    await page.getByTestId('group-badge').click();
    await expect(page).toHaveURL(/\/en\/explore\/$/);
    await ready(page);
  });
});

// ---------- widths and screenshots ----------

const NESTED = {
  v: 1,
  population: 'ITT',
  where: {
    and: [
      { field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] },
      {
        or: [
          { field: 'ADSL.AGE', op: 'between', value: { min: 65 } },
          { not: { field: 'ADSL.ECOGBL', op: 'in', value: [0] } },
        ],
      },
      {
        exists: 'ADAE',
        where: { and: [{ field: 'ADAE.ATOXGRN', op: 'between', value: { min: 3 } }] },
      },
    ],
  },
};

test.describe('widths', () => {
  for (const width of [375, 768, 1024, 1440])
    test(`${width} wide: no sideways scroll; inputs at least 200 px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      let deep: unknown = { field: 'ADSL.SEX', op: 'in', value: ['F'] };
      for (let i = 0; i < 4; i++) deep = { not: { and: [deep] } };
      await openExplore(page, { ...NESTED, where: { and: [...NESTED.where.and, deep] } });
      await page.getByTestId('x-example').scrollIntoViewIfNeeded();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBe(0);
      const widths = await page
        .locator('.cl-xb [data-testid=x-field], .cl-xb [data-testid=x-op]')
        .evaluateAll((es) => es.map((e) => e.getBoundingClientRect().width));
      expect(Math.min(...widths)).toBeGreaterThanOrEqual(199.5);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBe(0);
    });
});

test.describe('screenshot baselines', () => {
  for (const scheme of ['light', 'dark'] as const)
    test(`explore, ${scheme}`, async ({ page }) => {
      // tall enough for the whole page: the sticky header never covers the shot
      await page.setViewportSize({ width: 1440, height: 1400 });
      await page.emulateMedia({ colorScheme: scheme });
      await page.addInitScript(
        (v) => localStorage.setItem('cl-saved-groups', v),
        store([entry('a', 'RAS wild-type, left-sided', RAS_LEFT), entry('b', 'Women', SEX_F)]),
      );
      await openExplore(page, NESTED);
      await page.evaluate(() => document.fonts.ready);
      await expect(page.locator('.cl-explore')).toHaveScreenshot(`explore-${scheme}.png`);
    });
});

// ---------- patch round 1: narrow widths, the sticky bar, exists wording, loading ----------

/** Every control and count of the builder that lies outside its visible box (1 px tolerance). */
const outside = (page: Page) =>
  page.evaluate(() => {
    const box = document.querySelector<HTMLElement>('[data-testid=x-builder]')!;
    const b = box.getBoundingClientRect();
    const left = b.left + box.clientLeft;
    const right = left + box.clientWidth;
    const els = box.querySelectorAll<HTMLElement>(
      'button, a, input, select, [data-testid=x-count][data-subjects]:not([data-subjects=""])',
    );
    const bad: string[] = [];
    for (const e of els) {
      const r = e.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (r.left < left - 1 || r.right > right + 1)
        bad.push(
          `${e.tagName}.${e.dataset['testid'] ?? e.getAttribute('aria-label') ?? e.textContent} ${Math.round(r.left)}–${Math.round(r.right)} not in ${Math.round(left)}–${Math.round(right)}`,
        );
    }
    return { bad, count: els.length, scroll: box.scrollWidth - box.clientWidth };
  });

test.describe('narrow widths: up to 3 levels everything is inside the builder', () => {
  for (const width of [375, 768, 1024])
    for (const locale of ['en', 'ja', 'zh'])
      test(`${width} wide, ${locale}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await openExplore(page, NESTED, locale);
        const r = await outside(page);
        expect(r.count).toBeGreaterThan(30);
        expect(r.bad).toEqual([]);
        expect(r.scroll).toBe(0);
      });

  test('320 wide, 11 levels: the builder scrolls sideways with an edge hint; Tab scrolls into view', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    let w: unknown = { field: 'ADSL.SEX', op: 'in', value: ['F'] };
    for (let i = 0; i < 10; i++) w = { and: [w] };
    await openExplore(page, { v: 1, population: 'ITT', where: { and: [w] } });
    const box = page.getByTestId('x-builder');
    expect(await box.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeGreaterThan(0);
    // the edge hint: shadows at the sides that move with the scroll (headless Chrome hides scroll
    // bars, so the bar itself is checked by eye in the screenshots)
    expect(
      await box.evaluate((e) => {
        const c = getComputedStyle(e);
        return [c.backgroundImage.split('linear-gradient').length - 1, c.backgroundAttachment];
      }),
    ).toEqual([4, 'local, local, scroll, scroll']);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0);
    // Tab to the deepest "Add condition": scrolled into view
    const inner = 'where' + '.and[0]'.repeat(10);
    await node(page, `${inner}.and[0]`).getByTestId('x-remove').focus();
    await page.keyboard.press('Tab');
    await expect(addBar(page, inner).getByTestId('x-add-leaf')).toBeFocused();
    const seen = await page.evaluate(() => {
      const b = document.querySelector<HTMLElement>('[data-testid=x-builder]')!;
      const a = document.activeElement!.getBoundingClientRect();
      const r = b.getBoundingClientRect();
      return a.left >= r.left - 1 && a.right <= r.left + b.clientWidth + 1;
    });
    expect(seen).toBe(true);
  });

  test('375 wide, 11 levels: everything fits; Tab reaches the deepest Add condition in view', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    let w: unknown = { field: 'ADSL.SEX', op: 'in', value: ['F'] };
    for (let i = 0; i < 10; i++) w = { and: [w] };
    await openExplore(page, { v: 1, population: 'ITT', where: { and: [w] } });
    // 375 wide: even 11 levels fit (narrow indent); nothing hides
    expect((await outside(page)).bad).toEqual([]);
    const inner = 'where' + '.and[0]'.repeat(10);
    await node(page, `${inner}.and[0]`).getByTestId('x-remove').focus();
    await page.keyboard.press('Tab');
    const add = addBar(page, inner).getByTestId('x-add-leaf');
    await expect(add).toBeFocused();
    const seen = await page.evaluate(() => {
      const b = document.querySelector<HTMLElement>('[data-testid=x-builder]')!;
      const a = document.activeElement!.getBoundingClientRect();
      const r = b.getBoundingClientRect();
      return a.left >= r.left - 1 && a.right <= r.left + b.clientWidth + 1;
    });
    expect(seen).toBe(true);
  });
});

test.describe('below 1024 px the count is a compact bar that sticks', () => {
  for (const locale of ['en', 'ja', 'zh'])
    // 93 px, not 88: the population's short name (D58 ⑧) can take a second line in English and
    // Japanese; measured 92.17 px (D59 ③, the user agreed, 2026-12-08)
    test(`375 wide, ${locale}: at most 93 px, in every state; the rest scrolls away`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 375, height: 900 });
      await openExplore(page, RAS_LEFT, locale);
      const bar = page.getByTestId('x-count-card');
      const h = async () => (await bar.boundingBox())!.height;
      // the population by its short name, not its code (D58 ⑧)
      const short = { en: 'Randomized', ja: 'ランダム化全例', zh: '全部随机化' } as const;
      await expect(bar.locator('.cl-xcount__k--all .cl-xnarrow')).toHaveText(
        short[locale as keyof typeof short],
      );
      expect(await h()).toBeLessThanOrEqual(93);
      await node(page, 'where.and[1]').locator('input[data-value="RIGHT"]').check();
      await expect(page.getByTestId('x-unapplied')).toBeVisible();
      expect(await h()).toBeLessThanOrEqual(93);
      await addBar(page, 'where').getByTestId('x-add-leaf').click();
      await expect(page.getByTestId('x-state-incomplete')).toBeVisible();
      expect(await h()).toBeLessThanOrEqual(93);
      // scrolled down: the bar stays under the header, the other actions scroll away
      await page.evaluate(() => window.scrollTo(0, 1200));
      const header = (await page.locator('.cl-shell').boundingBox())!;
      const b = (await bar.boundingBox())!;
      expect(Math.abs(b.y - (header.y + header.height))).toBeLessThanOrEqual(1);
      expect((await page.getByTestId('x-example').boundingBox())!.y).toBeLessThan(0);
      await expect(page.getByTestId('x-apply')).toBeVisible();
    });
});

test('exists reads as "at least N records that meet", in three languages', async ({ page }) => {
  const g = {
    v: 1,
    population: 'SAF',
    where: {
      exists: 'ADAE',
      atLeast: 2,
      where: { and: [{ field: 'ADAE.ATOXGRN', op: 'between', value: { min: 3 } }] },
    },
  };
  const want = {
    en: /^Have at least\s*records in\s*that meet:$/,
    ja: /^に、次を満たすレコードが\s*件以上ある：$/,
    zh: /^在\s*里至少有\s*条记录满足：$/,
  };
  for (const locale of ['en', 'ja', 'zh'] as const) {
    await openExplore(page, g, locale);
    const text = await head(page, 'where')
      .locator('.cl-xexists')
      .evaluate((e) => {
        const c = e.cloneNode(true) as HTMLElement;
        c.querySelectorAll('select, input').forEach((x) => x.remove());
        return c.textContent;
      });
    expect(text?.trim()).toMatch(want[locale]);
    await expectCounts(page, g);
  }
});

test.describe('while the data loads, and when it fails', () => {
  test('slow data (3.5 s, CPU / 4): counts say Loading; Apply, Save and Update are off; no false "unapplied"', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.addInitScript(
      ([g, v]) => {
        localStorage.setItem(
          'cl-group',
          JSON.stringify({ state: { group: JSON.parse(g) }, version: 1 }),
        );
        localStorage.setItem('cl-saved-groups', v);
      },
      [JSON.stringify(RAS_LEFT), store([entry('a', 'Women', SEX_F)])] as [string, string],
    );
    await page.route('**/turbopack-worker-*.js', async (r) => {
      await new Promise((res) => setTimeout(res, 3500));
      await r.continue();
    });
    for (const via of ['direct', 'nav'] as const) {
      if (via === 'direct') await page.goto('/en/explore/');
      else {
        await page.goto('/en/');
        await page
          .getByRole('navigation', { name: 'Modules' })
          .getByRole('link', { name: 'Explore' })
          .click();
      }
      await expect(page.getByTestId('x-builder')).toBeVisible();
      await expect(page.getByTestId('x-count-loading')).toHaveText('Loading the data…');
      await expect(page.getByTestId('x-group-count')).toHaveCount(0);
      await expect(page.locator('[data-testid=x-count][data-pending]').first()).toBeVisible();
      await expect(
        page.locator('[data-testid=x-count][data-subjects]:not([data-subjects=""])'),
      ).toHaveCount(0);
      await expect(page.getByTestId('x-unapplied')).toHaveCount(0);
      await expect(page.getByTestId('x-apply')).toBeDisabled();
      await page.getByTestId('x-save-name').fill('Mine');
      await expect(page.getByTestId('x-save')).toBeDisabled();
      // a change before the data arrives: still nothing to apply, update or save
      await node(page, 'where.and[1]').locator('input[data-value="RIGHT"]').check();
      await expect(page.getByTestId('x-apply')).toBeDisabled();
      await expect(page.getByTestId('x-saved-update')).toBeDisabled();
      await expect(page.getByTestId('x-saved-use')).toBeDisabled();
      await expect(page.getByTestId('x-group-count')).toHaveText(
        String(
          ev({
            ...RAS_LEFT,
            where: {
              and: [
                RAS_LEFT.where.and[0],
                { field: 'ADSL.PRIMSIDE', op: 'in', value: ['LEFT', 'RIGHT'] },
              ],
            },
          }).count,
        ),
        { timeout: 60_000 },
      );
      await expect(page.getByTestId('x-apply')).toBeEnabled();
      await expect(page.getByTestId('x-save')).toBeEnabled();
      await expect(page.getByTestId('x-saved-update')).toBeEnabled();
      await expect(page.getByTestId('x-saved-use')).toBeEnabled();
      await page.getByTestId('x-discard').click();
    }
  });

  test.describe('failures', () => {
    test.use({ allowConsoleErrors: true });
    test('the worker script fails (500): the data error panel, no counts, buttons off', async ({
      page,
    }) => {
      await page.route('**/turbopack-worker-*.js', (r) => r.fulfill({ status: 500, body: 'no' }));
      await page.goto('/en/explore/');
      await expect(page.getByTestId('data-error')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByRole('button', { name: 'Reload the page' })).toBeVisible();
      await expect(page.getByTestId('x-builder')).toBeVisible();
      await expect(page.getByTestId('x-count-loading')).toHaveText('The data could not be loaded.');
      // no condition says "Loading" any more (L1)
      await expect(page.locator('[data-testid=x-count][data-pending]')).toHaveCount(0);
      await page.getByTestId('x-example').click();
      await expect(page.getByTestId('x-apply')).toBeDisabled();
      await page.getByTestId('x-save-name').fill('Mine');
      await expect(page.getByTestId('x-save')).toBeDisabled();
    });
    test('the worker script hangs (empty 200): the 20 s watchdog shows the panel', async ({
      page,
    }) => {
      test.setTimeout(60_000);
      await page.route('**/turbopack-worker-*.js', (r) =>
        r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }),
      );
      await page.goto('/en/explore/');
      await expect(page.getByTestId('x-count-loading')).toHaveText('Loading the data…');
      await expect(page.getByTestId('data-error')).toContainText('did not start within 20 s', {
        timeout: 30_000,
      });
      await expect(page.getByTestId('x-count-loading')).toHaveText('The data could not be loaded.');
      await expect(page.getByTestId('x-apply')).toBeDisabled();
    });
  });
});

// ---------- fix round 1 ----------

const SAVED_AB = () => store([entry('a', 'Women', SEX_F), entry('b', 'RAS left', RAS_LEFT)]);
const seedSaved = (page: Page, v: string) =>
  page.addInitScript((x) => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('cl-saved-groups', x);
    }
  }, v);
const nav = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name }).click();

test.describe('another tab wrote the current group while this tab was on another page', () => {
  test('opened from the navigation: the new group, in the card, the strip and the draft', async ({
    page,
    context,
  }) => {
    await page.goto('/en/data/?layer=adam&table=ADSL');
    await waitForData(page);
    const other = await context.newPage();
    await other.goto('/en/');
    await waitForData(other);
    expect(await setCurrent(other, SEX_F)).toBe(true);
    await nav(page, 'Explore');
    await ready(page);
    await expectCounts(page, SEX_F);
    await expect(page.getByTestId('group-current')).toHaveText(String(ev(SEX_F).count));
    await expect(page.getByTestId('x-same')).toBeVisible();
    expect(key(await current(page))).toBe(key(SEX_F));
    await other.close();
  });

  test('a draft with changes stays, marked unapplied, over the new group', async ({
    page,
    context,
  }) => {
    await openExplore(page, RAS_LEFT);
    await node(page, 'where.and[1]').locator('input[data-value="RIGHT"]').check();
    await nav(page, 'Data');
    await expect(page.getByTestId('count-line')).toBeVisible({ timeout: 30_000 });
    const other = await context.newPage();
    await other.goto('/en/');
    await waitForData(other);
    expect(await setCurrent(other, OLD)).toBe(true);
    await nav(page, 'Explore');
    await ready(page);
    await expect(page.getByTestId('group-current')).toHaveText(String(ev(OLD).count));
    await expect(page.getByTestId('x-unapplied')).toBeVisible();
    await expect(node(page, 'where.and[1]').locator('input[data-value="RIGHT"]')).toBeChecked();
    expect(key(await current(page))).toBe(key(OLD));
    await other.close();
  });

  test('another tab removes the stored group while the page is open: the default is back', async ({
    page,
    context,
  }) => {
    await openExplore(page, SEX_F);
    const other = await context.newPage();
    await other.goto('/en/');
    await other.evaluate(() => localStorage.removeItem('cl-group'));
    await expect(page.getByTestId('group-current')).toHaveText('467');
    await expectCounts(page, ITT);
    await other.close();
  });
});

test.describe('the focus after an action whose button goes away or turns off', () => {
  const focused = (page: Page) =>
    page.evaluate(
      () => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName,
    );
  test('Apply, Discard, Restore: the state line, with the new state', async ({ page }) => {
    await openExplore(page);
    await page.getByTestId('x-example').click();
    await page.getByTestId('x-apply').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => focused(page)).toBe('x-state');
    await expect(page.getByTestId('x-state')).toContainText('This is the current group');
    await node(page, 'where.and[0]').locator('input[data-value="MUTANT"]').check();
    await page.getByTestId('x-discard').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => focused(page)).toBe('x-state');
    await page.getByTestId('x-reset').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => focused(page)).toBe('x-state');
    await expect(page.getByTestId('x-reset')).toBeDisabled();
  });
  test("Update and Use: the saved group's name", async ({ page }) => {
    await seedSaved(page, SAVED_AB());
    await openExplore(page);
    const items = page.getByTestId('x-saved-item');
    await node(page, 'where').getByTestId('x-conn-or').click();
    await items.nth(1).getByTestId('x-saved-update').focus();
    await page.keyboard.press('Enter');
    await expect(items.nth(1).getByTestId('x-saved-name')).toBeFocused();
    await items.nth(0).getByTestId('x-saved-use').focus();
    await page.keyboard.press('Enter');
    await expect(items.nth(0).getByTestId('x-saved-name')).toBeFocused();
    expect(key(await current(page))).toBe(key(SEX_F));
  });
  test('taking away the outer of two nots: its inner not\'s "Stop excluding"', async ({ page }) => {
    await openExplore(page, {
      v: 1,
      population: 'ITT',
      where: { and: [{ not: { not: SEX_F.where } }] },
    });
    await head(page, 'where.and[0]').getByTestId('x-unwrap').click();
    await expect(head(page, 'where.and[0]').getByTestId('x-unwrap')).toBeFocused();
  });
});

test.describe('gaps found by the review (mutations S6 T1 T3 T6 B5 A1 A2 A5 A6, M3, M5)', () => {
  test('Use over a draft with changes: the draft becomes that group (T1)', async ({ page }) => {
    await seedSaved(page, SAVED_AB());
    await openExplore(page, RAS_LEFT);
    await node(page, 'where.and[1]').locator('input[data-value="RIGHT"]').check();
    await expect(page.getByTestId('x-unapplied')).toBeVisible();
    await page.getByTestId('x-saved-item').nth(0).getByTestId('x-saved-use').click();
    await expect(page.getByTestId('x-same')).toBeVisible();
    await expectCounts(page, SEX_F);
  });

  test('"In use" marks the current group, "Being edited" the draft, when they differ (T6)', async ({
    page,
  }) => {
    await seedSaved(page, SAVED_AB());
    await openExplore(page, SEX_F);
    await page.getByTestId('x-example').click();
    const items = page.getByTestId('x-saved-item');
    await expect(items.nth(0).getByTestId('x-saved-inuse')).toBeVisible();
    await expect(items.nth(1).getByTestId('x-saved-inuse')).toHaveCount(0);
    await expect(items.nth(1).getByTestId('x-saved-editing')).toBeVisible();
  });

  test('an exists offers the five record datasets only (B5); a new one takes the focus there (A5)', async ({
    page,
  }) => {
    await openExplore(page);
    await addBar(page, 'where').getByTestId('x-add-exists').click();
    const ds = head(page, 'where.and[0]').getByTestId('x-dataset');
    await expect(ds).toBeFocused();
    await expect(ds.locator('option')).toHaveText(['ADTTE', 'ADRS', 'ADTR', 'ADAE', 'ADGF']);
  });

  test('a checklist in error carries aria-invalid and aria-describedby itself (A1)', async ({
    page,
  }) => {
    await openExplore(page);
    await addBar(page, 'where').getByTestId('x-add-leaf').click();
    await pickField(page, 'where.and[0]', 'ADSL.SEX');
    // a value ticked and unticked: the condition is no longer new (B3)
    const box = node(page, 'where.and[0]').locator('input[data-value="F"]');
    await box.check();
    await box.uncheck();
    const list = node(page, 'where.and[0]').getByTestId('x-values');
    const err = node(page, 'where.and[0]').locator('[data-testid=x-error][data-slot=value]');
    await expect(list).toHaveAttribute('aria-invalid', 'true');
    await expect(list).toHaveAttribute('aria-describedby', (await err.getAttribute('id'))!);
  });

  test('the field search points at the active option (A2)', async ({ page }) => {
    await openExplore(page);
    await addBar(page, 'where').getByTestId('x-add-leaf').click();
    await node(page, 'where.and[0]').getByTestId('x-field').click();
    const search = page.getByTestId('x-field-search');
    const active = async () => {
      const id = await search.getAttribute('aria-activedescendant');
      expect(id).toBeTruthy();
      return page.locator(`[id="${id}"]`);
    };
    await expect(await active()).toHaveAttribute('aria-selected', 'true');
    await expect(await active()).toHaveAttribute('data-field', 'ADSL.AGE');
    await page.keyboard.press('ArrowDown');
    await expect(await active()).toHaveAttribute('data-field', 'ADSL.AGEGR1');
    await page.keyboard.press('Escape');
  });

  test('every count has its sentence for screen readers (A6)', async ({ page }) => {
    await openExplore(page, RAS_LEFT);
    await expect(
      node(page, 'where.and[0]').getByTestId('x-count').locator('.cl-sr-only'),
    ).toHaveText('286 patients meet this on their own');
    await expect(head(page, 'where').getByTestId('x-count').locator('.cl-sr-only')).toHaveText(
      '222 patients meet this on their own',
    );
  });

  test('a not inside an exists excludes records, and says so (M3)', async ({ page }) => {
    await openExplore(page, {
      v: 1,
      population: 'SAF',
      where: {
        and: [
          {
            exists: 'ADAE',
            where: { and: [{ not: { field: 'ADAE.AESER', op: 'is', value: 'Y' } }] },
          },
        ],
      },
    });
    await expect(head(page, 'where.and[0].where.and[0]').locator('.cl-xblock__title')).toHaveText(
      'Exclude records that meet',
    );
    await expect(page.getByTestId('x-not-note')).toHaveText(
      'Includes the records with no value for it.',
    );
  });

  test('"Exclude" on a record condition makes not(exists) (M5)', async ({ page }) => {
    const ex = {
      exists: 'ADAE',
      where: { and: [{ field: 'ADAE.ATOXGRN', op: 'between', value: { min: 3 } }] },
    };
    await openExplore(page, { v: 1, population: 'SAF', where: { and: [ex] } });
    await head(page, 'where.and[0]').getByTestId('x-wrap-not').click();
    const g = { v: 1, population: 'SAF', where: { and: [{ not: ex }] } };
    await expectCounts(page, g);
    await expect(head(page, 'where.and[0].not').getByTestId('x-dataset')).toBeFocused();
    await page.getByTestId('x-apply').click();
    expect(key(await current(page))).toBe(key(g));
  });

  test('the count card names the population: "Safety population 460" (L7); "not complete" once (L6)', async ({
    page,
  }) => {
    await openExplore(page, { v: 1, population: 'SAF', where: { and: [] } });
    await expect
      .poll(async () => page.getByTestId('x-count-card').innerText())
      .toMatch(/Safety population\s*460/);
    await addBar(page, 'where').getByTestId('x-add-leaf').click();
    const text =
      (await page.getByTestId('x-count-card').innerText()).split('not complete yet').length - 1;
    expect(text).toBe(1);
  });

  test('50 saved groups of 241 conditions: an edit runs no task over 50 ms (L3)', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const big = (i: number) => ({
      v: 1,
      population: 'ITT',
      where: {
        and: Array.from({ length: 240 }, (_, k) => ({
          field: 'ADSL.AGE',
          op: 'gt',
          value: i + k / 1000,
        })),
      },
    });
    await page.addInitScript(
      (v) => localStorage.setItem('cl-saved-groups', v),
      store(Array.from({ length: 50 }, (_, i) => entry(`i${i}`, `Big ${i}`, big(i)))),
    );
    await openExplore(page, RAS_LEFT);
    await expect(page.getByTestId('x-saved-n').first()).toHaveText(/patients/);
    await page.evaluate(() => {
      (window as unknown as { __long: number[] }).__long = [];
      new PerformanceObserver((l) => {
        for (const e of l.getEntries())
          (window as unknown as { __long: number[] }).__long.push(e.duration);
      }).observe({ type: 'longtask' });
    });
    const box = node(page, 'where.and[1]').locator('input[data-value="RIGHT"]');
    for (let i = 0; i < 4; i++) {
      await box.click();
      await page.waitForTimeout(150);
    }
    await page.waitForTimeout(300);
    const long = await page.evaluate(() => (window as unknown as { __long: number[] }).__long);
    console.log(`LONGTASKS ${JSON.stringify(long)}`);
    expect(long.filter((d) => d > 50)).toEqual([]);
  });
});

test('the empty start shows an example and its button starts from it (D71 C-3)', async ({
  page,
}) => {
  for (const [locale, text] of [
    ['en', 'Start from an example'],
    ['ja', '例から始める'],
    ['zh', '从示例开始'],
  ] as const) {
    await page.goto(`/${locale}/explore/`);
    await waitForData(page);
    const hint = page.getByTestId('x-empty-hint');
    await expect(hint).toBeVisible();
    await expect(hint.getByTestId('x-empty-example')).toHaveText(text);
  }
  await page.getByTestId('x-empty-example').click();
  await expect(page.getByTestId('x-empty-hint')).toHaveCount(0);
  await expect(page.getByTestId('x-unapplied')).toBeVisible();
});
