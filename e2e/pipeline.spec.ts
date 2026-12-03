import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { sha256 } from '../src/pipeline/hash.ts';
import { PUBLISHED_SEED, runConformance, runPipeline } from '../src/pipeline/index.ts';
import { specDatasets } from '../src/ui/pipeline/spec.ts';
import { workbookName, workbookSheets } from '../src/ui/pipeline/workbook.ts';
import { xlsx } from '../src/ui/pipeline/xlsx.ts';
import { expect, GOLDEN, test, waitForData } from './fixtures';

/**
 * The pipeline page (Step 19b part A): the layer flow and its address, the specification tables
 * against the committed files, the workbook against the one Node writes, the conformance counts
 * against the rules run here, and the dirty-data demonstration, which must leave the rest of the
 * site as it was.
 */
type Obj = Record<string, unknown>;
const spec = (f: string) =>
  JSON.parse(readFileSync(new URL(`../spec/${f}`, import.meta.url), 'utf8')) as Obj;
const SDTM = spec('sdtm.json') as { rules: Obj[]; domains: Obj[] } & Obj;
const ADAM = spec('adam.json') as { rules: Obj[]; datasets: Obj[] };
const CDASH = spec('cdash-meta.json') as { forms: { form: string; fields: Obj[] }[] };
const EXPECTED: Record<string, [string, number][]> = {
  cdash: CDASH.forms.map((f) => [f.form, f.fields.length]),
  sdtm: SDTM.domains.map((d) => [
    String(d['domain']),
    SDTM.rules.filter((r) => r['domain'] === d['domain']).length,
  ]),
  adam: ADAM.datasets.map((d) => [
    String(d['dataset']),
    ADAM.rules.filter((r) => r['dataset'] === d['dataset']).length,
  ]),
};

const DATA = runPipeline(PUBLISHED_SEED);
let live: ReturnType<typeof runConformance> | null = null;
const liveResult = () => (live ??= runConformance(DATA));
const records = (t: Record<string, readonly unknown[]>) =>
  Object.values(t).reduce((a, r) => a + r.length, 0);

async function ready(page: Page) {
  await waitForData(page);
  await expect(page.getByTestId('flow-adam-conformance')).toHaveText(/^\d+/, {
    timeout: 30_000,
  });
}
const selected = (page: Page) => page.locator('[data-testid=flow] [role=tab][aria-selected=true]');

test('layers: a click is one history entry, a key step replaces it, Back returns; the panel follows', async ({
  page,
}) => {
  await page.goto('/en/pipeline/');
  await ready(page);
  await expect(selected(page)).toHaveAttribute('data-testid', 'flow-cdash');
  await expect(page.getByTestId('layer-panel')).toHaveAttribute('data-layer', 'cdash');
  const h = await page.evaluate(() => history.length);
  await page.getByTestId('flow-sdtm').click();
  await expect(page).toHaveURL(/\/en\/pipeline\/\?layer=sdtm$/);
  await expect(page.getByTestId('layer-panel')).toHaveAttribute('data-layer', 'sdtm');
  expect(await page.evaluate(() => history.length)).toBe(h + 1);
  // the layer shown: no new entry
  await page.getByTestId('flow-sdtm').click();
  expect(await page.evaluate(() => history.length)).toBe(h + 1);
  // arrow keys choose the next layer, keep the focus on the tabs and replace the entry
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/layer=adam$/);
  await expect(page.getByTestId('flow-adam')).toBeFocused();
  await expect(page.getByTestId('layer-panel')).toHaveAttribute('data-layer', 'adam');
  await page.keyboard.press('Home');
  await expect(page).toHaveURL(/\/en\/pipeline\/$/);
  await expect(page.getByTestId('flow-cdash')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(/layer=adam$/);
  await expect(page.getByTestId('flow-adam')).toBeFocused();
  expect(await page.evaluate(() => history.length)).toBe(h + 1);
  // Back leaves the steps at once: the layer before the click
  await page.goBack();
  await expect(page).toHaveURL(/\/en\/pipeline\/$/);
  await expect(page.getByTestId('layer-panel')).toHaveAttribute('data-layer', 'cdash');
  await page.goForward();
  await expect(page.getByTestId('layer-panel')).toHaveAttribute('data-layer', 'adam');
  await expect(selected(page)).toHaveAttribute('data-testid', 'flow-adam');
  // the choice survives a language switch and a reload
  await page.getByRole('link', { name: '日本語' }).click();
  await page.waitForURL('**/ja/pipeline/?layer=adam');
  await expect(page.getByTestId('layer-panel')).toHaveAttribute('data-layer', 'adam');
  await page.reload();
  await expect(page.getByTestId('layer-panel')).toHaveAttribute('data-layer', 'adam');
  // a tab is named by its layer
  await expect(page.getByRole('tab', { name: 'ADaM', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('Back to another layer while a dataset tab has the focus: the focus goes to the layer tab', async ({
  page,
}) => {
  await page.goto('/en/pipeline/');
  await ready(page);
  await page.getByTestId('flow-sdtm').click();
  await page.locator('#cl-pipe-ds-sdtm-AE').click();
  await expect(page.locator('#cl-pipe-ds-sdtm-AE')).toBeFocused();
  await page.goBack();
  await expect(page.getByTestId('layer-panel')).toHaveAttribute('data-layer', 'cdash');
  await expect(page.getByTestId('flow-cdash')).toBeFocused();
});

for (const bad of ['layer=SDTM', 'layer=', 'layer=%', 'layer=AE', 'layer=bad&layer=adam']) {
  test(`a bad address (${bad}) shows CDASH and is left as written`, async ({ page }) => {
    await page.goto(`/en/pipeline/?${bad}`);
    await ready(page);
    await expect(page.getByTestId('layer-panel')).toHaveAttribute('data-layer', 'cdash');
    expect(new URL(page.url()).search).toBe(`?${bad}`);
    await page.getByTestId('flow-adam').click();
    await expect(page).toHaveURL(/\?layer=adam$/);
  });
}

test('the specification tables: every dataset of every layer has the rows of the committed file', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto('/en/pipeline/');
  await ready(page);
  for (const layer of ['cdash', 'sdtm', 'adam'] as const) {
    await page.getByTestId(`flow-${layer}`).click();
    const tabs = page.getByTestId('spec-datasets').getByRole('tab');
    const seen = await tabs.evaluateAll((els) =>
      els.map((e) => [e.getAttribute('data-dataset'), Number(e.getAttribute('data-count'))]),
    );
    expect(seen, layer).toEqual(EXPECTED[layer]);
    for (const [id, n] of EXPECTED[layer]!) {
      await page.locator(`#cl-pipe-ds-${layer}-${id}`).click();
      const table = page.getByTestId('spec-table');
      await expect(table).toHaveAttribute('data-dataset', id);
      await expect(table.locator('tbody tr')).toHaveCount(n);
    }
  }
  // the first variable of SDTM AE, cell by cell from the file
  await page.getByTestId('flow-sdtm').click();
  await page.locator('#cl-pipe-ds-sdtm-AE').click();
  const first = SDTM.rules.find((r) => r['domain'] === 'AE')!;
  const row = page.getByTestId('spec-table').locator('tbody tr').first();
  await expect(row.locator('th')).toHaveText(String(first['variable']));
  await expect(row.locator('td[data-col=label]')).toHaveText(String(first['label']));
  await expect(row.locator('td[data-col=description]')).toHaveText(String(first['description']));
});

test('search: any case, counts per dataset, none found', async ({ page }) => {
  await page.goto('/en/pipeline/?layer=adam');
  await ready(page);
  const search = page.getByTestId('spec-search');
  // a source, not a variable name: the search reads every cell
  await search.fill('adsl.trt01p');
  // counted here on the rows (themselves checked against the files in spec.test.ts)
  const want = specDatasets('adam').map((d) => [
    d.id,
    d.rows.filter((r) => r.some((c) => c.toLowerCase().includes('adsl.trt01p'))).length,
  ]);
  expect(want.filter(([, n]) => (n as number) > 0).length).toBeGreaterThan(1);
  const seen = await page
    .getByTestId('spec-datasets')
    .getByRole('tab')
    .evaluateAll((els) =>
      els.map((e) => [e.getAttribute('data-dataset'), Number(e.getAttribute('data-count'))]),
    );
  expect(seen).toEqual(want);
  await expect(page.getByTestId('spec-table').locator('tbody tr')).toHaveCount(
    want[0]![1] as number,
  );
  await search.fill('no such text ((');
  await expect(page.getByTestId('spec-none')).toBeVisible();
  await expect(page.getByTestId('spec-table').locator('tbody tr')).toHaveCount(0);
});

test('the workbook: the download is the file Node writes, byte for byte; the writer loads on the click', async ({
  page,
}) => {
  await page.goto('/en/pipeline/');
  await ready(page);
  await page.waitForLoadState('networkidle');
  const scripts = async () =>
    page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .filter((u) => u.endsWith('.js')),
    );
  const carries = async (urls: string[]) => {
    let n = 0;
    for (const u of urls)
      if ((await (await page.request.get(u)).text()).includes('xl/workbook.xml')) n++;
    return n;
  };
  expect(await carries(await scripts())).toBe(0);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('spec-export').click(),
  ]);
  expect(download.suggestedFilename()).toBe(workbookName());
  const bytes = new Uint8Array(readFileSync(await download.path()));
  expect(sha256(bytes)).toBe(sha256(xlsx(workbookSheets())));
  await expect(page.getByTestId('spec-export-status')).toContainText(workbookName());
  await expect(page.getByTestId('spec-export')).toBeFocused();
  expect(await carries(await scripts())).toBe(1);
});

test('conformance: every rule count is the one the rules give here; INFO findings listed', async ({
  page,
}) => {
  const result = liveResult();
  await page.goto('/en/pipeline/');
  await ready(page);
  for (const layer of ['cdash', 'sdtm', 'adam'] as const) {
    await page.getByTestId(`flow-${layer}`).click();
    const rows = await page
      .getByTestId('conformance-view')
      .locator('tbody[data-rule]')
      .evaluateAll((els) =>
        els.map((e) => [e.getAttribute('data-rule'), Number(e.getAttribute('data-issues'))]),
      );
    const layers = layer === 'adam' ? ['ADaM', 'CROSS'] : [layer === 'cdash' ? 'CDASH' : 'SDTM'];
    const want = result.rules.filter((r) => layers.includes(r.layer)).map((r) => [r.id, r.issues]);
    expect(rows.sort(), layer).toEqual(want.sort());
  }
  await expect(page.getByTestId('flow-cdash-conformance')).toHaveText(
    '29 rules · 0 errors · 0 warnings · 0 notes',
  );
  await expect(page.getByTestId('flow-sdtm-conformance')).toHaveText(
    '28 rules · 0 errors · 0 warnings · 6 notes',
  );
  await expect(page.getByTestId('flow-adam-conformance')).toHaveText(
    '34 rules · 0 errors · 0 warnings · 0 notes',
  );
  // the flow: rule counts from the files, record counts from the data, the versions agree
  await expect(page.getByTestId('flow-arrow-sdtm')).toHaveText(
    `→↓${SDTM.rules.length} mapping rules`,
  );
  await expect(page.getByTestId('flow-arrow-adam')).toHaveText(
    `→↓${ADAM.rules.length} derivation rules`,
  );
  await expect(page.getByTestId('flow-cdash-records')).toHaveText(
    `19 forms · ${records(DATA.cdash.forms).toLocaleString('en-US')} records`,
  );
  await expect(page.getByTestId('flow-sdtm-records')).toHaveText(
    `16 datasets · ${records(DATA.sdtm.domains).toLocaleString('en-US')} records`,
  );
  await expect(page.getByTestId('flow-adam-records')).toHaveText(
    `5 datasets · ${records(DATA.adam.datasets).toLocaleString('en-US')} records`,
  );
  await expect(page.getByTestId('flow-sdtm-version')).toHaveText(
    `${String(SDTM['standard'])} · specification version ${String(SDTM['specVersion'])}`,
  );
  await expect(page.getByTestId('spec-mismatch')).toHaveCount(0);
  await page.getByTestId('flow-sdtm').click();
  const s028 = page.locator('tbody[data-rule=CL-S028]');
  await s028.getByTestId('rule-toggle').click();
  await expect(s028.getByTestId('rule-toggle')).toHaveAttribute('aria-expanded', 'true');
  const msgs = result.issues.filter((i) => i.rule === 'CL-S028').map((i) => i.message);
  await expect(s028.getByTestId('finding')).toHaveCount(msgs.length);
  for (const m of msgs) await expect(s028.getByTestId('findings')).toContainText(m);
  await expect(page.getByTestId('conformance')).toHaveText('0 errors · 0 warnings');
});

test('inject dirty data: every kind found, in its own worker; the rest of the site unchanged', async ({
  page,
}) => {
  test.setTimeout(90_000);
  let workers = 0;
  page.on('worker', () => workers++);
  await page.goto('/en/pipeline/?layer=sdtm');
  await ready(page);
  expect(workers).toBe(1);
  const before = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  const url = page.url();
  const inject = page.getByTestId('demo-inject');
  await inject.click();
  await expect(page.getByTestId('demo-result')).toBeVisible({ timeout: 60_000 });
  expect(workers).toBe(2);
  await expect(inject).toBeFocused();
  await expect(page.getByTestId('demo-live')).toHaveText(
    '24 of 24 injected defects reported by the rule expected for them.',
  );
  const rows = page.getByTestId('demo-table').locator('tbody tr');
  await expect(rows).toHaveCount(12);
  for (const r of await rows.all()) {
    await expect(r).toHaveAttribute('data-found', '2');
    await expect(r).toHaveAttribute('data-places', '2');
  }
  await expect(page.getByTestId('demo-summary')).toContainText('24 errors · 0 warnings · 6 notes');
  // nothing else moved: the badge, the live checks, the group, the address, storage
  await expect(page.getByTestId('conformance')).toHaveText('0 errors · 0 warnings');
  await expect(page.getByTestId('flow-sdtm-conformance')).toHaveText(
    '28 rules · 0 errors · 0 warnings · 6 notes',
  );
  await expect(page.locator('tbody[data-rule=CL-S006]')).toHaveAttribute('data-issues', '0');
  await expect(page.getByTestId('group-current')).toHaveText('467');
  expect(page.url()).toBe(url);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).toBe(before);
  // reset: the result goes, the focus stays on the inject button
  await page.getByTestId('demo-reset').click();
  await expect(page.getByTestId('demo-result')).toHaveCount(0);
  await expect(inject).toBeFocused();
  // other pages: the same data
  await page.getByTestId('demo-inject').click();
  await expect(page.getByTestId('demo-result')).toBeVisible({ timeout: 60_000 });
  await page
    .getByRole('navigation', { name: 'Modules' })
    .getByRole('link', { name: 'Overview' })
    .click();
  await page.waitForURL('**/en/');
  for (const layer of ['cdash', 'sdtm', 'adam'] as const)
    await expect(page.getByTestId(`hash-${layer}`)).toHaveText(GOLDEN[layer]);
  await expect(page.getByTestId('group-all')).toHaveText('467');
  await expect(page.getByTestId('group-current')).toHaveText('467');
  await expect(page.getByTestId('conformance')).toHaveText('0 errors · 0 warnings');
  // coming back: the demonstration starts over (its result was never stored)
  await page.goBack();
  await expect(page.getByTestId('layer-panel')).toHaveAttribute('data-layer', 'sdtm');
  await expect(page.getByTestId('demo-result')).toHaveCount(0);
});

test('inject dirty data when no worker can start: the reason, the focus kept, a retry', async ({
  page,
}) => {
  await page.goto('/zh/pipeline/');
  await ready(page);
  await page.evaluate(() => {
    const Real = window.Worker;
    (window as unknown as { Worker: unknown }).Worker = class {
      constructor() {
        (window as unknown as { Worker: unknown }).Worker = Real;
        throw new Error('blocked for the test');
      }
    };
  });
  const inject = page.getByTestId('demo-inject');
  await inject.click();
  await expect(page.getByTestId('demo-error')).toBeVisible();
  await expect(page.getByTestId('demo-error')).toContainText('blocked for the test');
  await expect(page.getByTestId('demo-live')).toContainText('演示无法运行');
  await expect(inject).toBeFocused();
  await expect(page.getByTestId('demo-result')).toHaveCount(0);
  // the next try has a worker again
  await inject.click();
  await expect(page.getByTestId('demo-result')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('demo-error')).toHaveCount(0);
  await expect(page.getByTestId('conformance')).toHaveText('0 个错误 · 0 个警告');
});
