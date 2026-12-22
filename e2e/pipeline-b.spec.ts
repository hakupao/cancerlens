import { readdirSync, readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { refTables } from '../src/ui/pipeline/refdata.ts';
import { expect, GOLDEN, test, waitForData } from './fixtures';

/**
 * The pipeline page, part B: the reference data and the links to it, the seed reproduction
 * demonstration (and its isolation from the rest of the site), the scan record, the targets,
 * and the stack and test facts read from the repository.
 */
type Obj = Record<string, unknown>;
const json = (f: string) =>
  JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')) as Obj;
const SCAN = json('spec/seed-scan.json') as {
  seeds: { seed: number; decision: string; failed: string[] }[];
  tried: number;
  seed: number;
  from: number;
  to: number;
};
const TARGETS = json('spec/seed-targets.json') as { checks: { id: string }[] };
const PKG = json('package.json') as Record<string, Record<string, string>>;

async function ready(page: Page) {
  await waitForData(page);
  await expect(page.getByTestId('flow-adam-conformance')).toHaveText(/^\D*\d/, { timeout: 30_000 });
}

test('a lookup in a rule opens its table with the focus there; Back returns to the rule', async ({
  page,
}) => {
  await page.goto('/en/pipeline/?layer=adam');
  await ready(page);
  const toggle = page.getByTestId('refs-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const link = page.locator('[data-ref-target="ref-adam-lookup-region"]').first();
  await link.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#ref-adam-lookup-region-title')).toBeFocused();
  const want = refTables('adam').find((t) => t.id === 'ref-adam-lookup-region')!;
  await expect(page.locator('#ref-adam-lookup-region tbody tr')).toHaveCount(want.rows.length);
  const region = (json('spec/adam.json')['lookups'] as Record<string, { map: Obj }>)['region']!;
  expect(want.rows.map((r) => r[0])).toEqual(Object.keys(region.map));
  await page.getByTestId('ref-back').click();
  await expect(link).toBeFocused();
  // an operation goes to its row
  await page.locator('[data-ref-kind=ops]').first().click();
  await expect(page.locator('[id^="ref-adam-ops--"]:focus')).toHaveCount(1);
});

test('every reference link of every dataset points at a table on the page', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/en/pipeline/?layer=sdtm');
  await ready(page);
  for (const layer of ['sdtm', 'adam'] as const) {
    await page.getByTestId(`flow-${layer}`).click();
    await page.getByTestId('refs-toggle').click();
    await expect(page.getByTestId('refs-toggle')).toHaveAttribute('aria-expanded', 'true');
    const ids = new Set(
      await page
        .getByTestId('ref-table')
        .evaluateAll((els) => els.map((e) => e.getAttribute('data-ref'))),
    );
    expect([...ids].sort()).toEqual(
      refTables(layer)
        .map((t) => t.id)
        .sort(),
    );
    let links = 0;
    for (const tab of await page.getByTestId('spec-datasets').getByRole('tab').all()) {
      await tab.click();
      const targets = await page
        .getByTestId('spec-table')
        .locator('[data-ref-target]')
        .evaluateAll((els) => els.map((e) => e.getAttribute('data-ref-target')));
      links += targets.length;
      for (const id of targets) expect(ids.has(id), String(id)).toBe(true);
    }
    expect(links).toBeGreaterThan(0);
  }
  // a codelist from DM.SEX: its row, focused
  await page.getByTestId('flow-sdtm').click();
  await page.locator('#cl-pipe-ds-sdtm-DM').click();
  await page.locator('[data-ref-kind=ct]').first().click();
  await expect(page.locator('[id^="ref-sdtm-ct--"]:focus')).toHaveCount(1);
});

test('seed demo, published seed: the committed fingerprints, every target met; the site unchanged @smoke', async ({
  page,
}) => {
  test.setTimeout(90_000);
  let workers = 0;
  page.on('worker', () => workers++);
  await page.goto('/en/pipeline/');
  await ready(page);
  const before = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  const url = page.url();
  await expect(page.getByTestId('seed-input')).toHaveValue(String(SCAN.seed));
  await page.getByTestId('seed-run').click();
  await expect(page.getByTestId('seed-result')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('seed-run')).toBeFocused();
  expect(workers).toBe(2);
  for (const l of ['cdash', 'sdtm', 'adam'] as const)
    await expect(page.getByTestId(`seed-hash-${l}`)).toHaveText(GOLDEN[l]);
  await expect(page.getByTestId('seed-hashes').locator('tr[data-same=true]')).toHaveCount(3);
  await expect(page.getByTestId('seed-summary')).toHaveAttribute('data-decision', 'pass');
  await expect(page.getByTestId('target-chips').locator('[data-pass=false]')).toHaveCount(0);
  await expect(page.getByTestId('seed-targets').locator('tbody tr')).toHaveCount(
    TARGETS.checks.length,
  );
  await expect(page.getByTestId('seed-live')).toHaveText(`Seed ${SCAN.seed}: every target met.`);
  await expect(page.getByTestId('conformance')).toHaveText('99 checks passed');
  await expect(page.getByTestId('group-current')).toHaveText('467');
  expect(page.url()).toBe(url);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).toBe(before);
});

test('seed demo, seed 1001: the checks the scan record lists, other fingerprints; other pages keep 1016', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto('/en/pipeline/');
  await ready(page);
  await page.getByTestId('seed-input').fill('1001');
  await page.getByTestId('seed-input').press('Enter');
  await expect(page.getByTestId('seed-result')).toHaveAttribute('data-seed', '1001', {
    timeout: 60_000,
  });
  const rec = SCAN.seeds.find((s) => s.seed === 1001)!;
  const failed = await page
    .getByTestId('seed-targets')
    .locator('tr[data-pass=false][data-include=true]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-check')));
  expect(failed).toEqual(rec.failed);
  await expect(page.getByTestId('seed-hashes').locator('tr[data-same=false]')).toHaveCount(3);
  await expect(page.getByTestId('seed-other')).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Modules' })
    .getByRole('link', { name: 'Overview' })
    .click();
  await page.waitForURL('**/en/');
  for (const l of ['cdash', 'sdtm', 'adam'] as const)
    await expect(page.getByTestId(`hash-${l}`)).toHaveText(GOLDEN[l]);
  await expect(page.getByTestId('group-all')).toHaveText('467');
});

test('seed demo: bad input says why and starts nothing; a running demo can be cancelled', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const workers: import('@playwright/test').Worker[] = [];
  page.on('worker', (w) => workers.push(w));
  await page.goto('/en/pipeline/');
  await ready(page);
  const input = page.getByTestId('seed-input');
  for (const [text, why] of [
    ['', 'Enter a seed'],
    ['abc', 'Use digits only'],
    ['1.5', 'Use digits only'],
    ['0', 'Out of range'],
    ['1000000', 'Out of range'],
  ] as const) {
    await input.fill(text);
    await page.getByTestId('seed-run').click();
    await expect(page.getByTestId('seed-error')).toContainText(why);
    await expect(input).toHaveAttribute('aria-invalid', 'true');
  }
  // the bad inputs started no worker (only the data worker of the page load)
  expect(workers).toHaveLength(1);
  // cancel: the worker ends, no result, the focus back on Run (the worker's code is held back
  // so the run cannot finish before the click)
  await page.route('**/_next/static/chunks/**', async (route) => {
    await new Promise((r) => setTimeout(r, 4000));
    await route.continue().catch(() => undefined);
  });
  await input.fill('424242');
  await page.getByTestId('seed-run').click();
  await expect(page.getByTestId('seed-cancel')).toBeVisible();
  await page.getByTestId('seed-cancel').click();
  await page.unroute('**/_next/static/chunks/**');
  await expect(page.getByTestId('seed-cancelled')).toContainText('424242');
  await expect(page.getByTestId('seed-run')).toBeFocused();
  // the worker was stopped: nothing arrives, and no worker is left running
  await page.waitForTimeout(6000);
  await expect(page.getByTestId('seed-result')).toHaveCount(0);
  await expect(page.getByTestId('seed-live')).toContainText('cancelled');
  // the demo's worker is gone; the trial's stays (it answers for SDTM and CDASH, Step 56b)
  expect(page.workers()).toEqual(workers.slice(0, 1));
});

test('the scan record and the targets are the files', async ({ page }) => {
  await page.goto('/ja/pipeline/');
  await ready(page);
  const rows = await page
    .getByTestId('scan-seeds')
    .locator('tbody tr')
    .evaluateAll((els) =>
      els.map((e) => [
        Number(e.getAttribute('data-seed')),
        e.getAttribute('data-decision'),
        e.querySelector('[data-testid=scan-failed]')!.textContent,
      ]),
    );
  expect(rows).toEqual(SCAN.seeds.map((s) => [s.seed, s.decision, s.failed.join(', ') || '—']));
  await expect(page.getByTestId('scan-summary')).toContainText(`${SCAN.tried} 個`);
  await expect(page.getByTestId('scan-summary')).toContainText(String(SCAN.to));
  const checks = await page
    .getByTestId('targets')
    .locator('tbody tr')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-check')));
  expect(checks).toEqual(TARGETS.checks.map((c) => c.id));
});

test('the stack and the tests are read from the repository', async ({ page }) => {
  await page.goto('/en/pipeline/');
  await ready(page);
  for (const [k, field] of [
    ['runtime', 'dependencies'],
    ['tools', 'devDependencies'],
    ['engines', 'engines'],
  ] as const) {
    const seen = await page
      .getByTestId(`packages-${k}`)
      .locator('tr')
      .evaluateAll((els) =>
        els.map((e) => [e.getAttribute('data-name'), e.querySelector('td')!.textContent]),
      );
    expect(Object.fromEntries(seen)).toEqual(PKG[field]);
  }
  const count = (dir: string, re: RegExp) =>
    readdirSync(new URL(`../${dir}`, import.meta.url)).filter((f) => re.test(f)).length;
  await expect(page.getByTestId('tests-e2e')).toContainText(
    `${count('e2e', /\.spec\.ts$/)} test files, ${count('e2e', /\.combo\.ts$/)} long combination runs and ${count('e2e/baselines', /\.png$/)} screenshot baselines`,
  );
  await expect(page.getByTestId('tests-browsers')).toHaveText(
    'Every layer’s fingerprint was also checked once in Firefox and WebKit (the engine of Safari), through Playwright, in 3 time zones in December 2026: the same values as in Chrome.',
  );
  await expect(page.getByTestId('tests-unit')).toContainText(
    `${count('scripts/tests', /\.test\.ts$/)} files under scripts/tests/`,
  );
  const steps = await page
    .getByTestId('verify-steps')
    .locator('li')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-step')));
  expect(steps.map((s) => `pnpm ${s}`).join(' && ')).toBe(PKG['scripts']!['verify']);
});

test('seed demo: a run that ends with the focus on Cancel leaves the focus on Run', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto('/en/pipeline/');
  await ready(page);
  // the worker's code is held back so Cancel is there long enough to take the focus
  await page.route('**/_next/static/chunks/**', async (route) => {
    await new Promise((r) => setTimeout(r, 2500));
    await route.continue().catch(() => undefined);
  });
  await page.getByTestId('seed-input').fill('1001');
  await page.getByTestId('seed-run').click();
  await page.getByTestId('seed-cancel').focus();
  await expect(page.getByTestId('seed-cancel')).toBeFocused();
  await page.unroute('**/_next/static/chunks/**');
  await expect(page.getByTestId('seed-result')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('seed-cancel')).toHaveCount(0);
  await expect(page.getByTestId('seed-run')).toBeFocused();
});

test('seed demo, seed 2003: its conformance warnings stay in the panel; the badge and the site keep 0 · 0', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto('/en/pipeline/?layer=sdtm');
  await ready(page);
  await page.getByTestId('seed-input').fill('2003');
  await page.getByTestId('seed-run').click();
  await expect(page.getByTestId('seed-result')).toHaveAttribute('data-seed', '2003', {
    timeout: 60_000,
  });
  await expect(page.getByTestId('seed-summary')).toContainText('3 warnings');
  await expect(page.getByTestId('seed-conformance')).toContainText('CL-C012, CL-S014, CL-A016');
  await expect(page.getByTestId('conformance')).toHaveText('99 checks passed');
  await expect(page.getByTestId('flow-sdtm-conformance')).toHaveText(
    '30 rules · 0 errors · 0 warnings · 6 notes',
  );
  await expect(page.locator('tbody[data-rule=CL-S014]')).toHaveAttribute('data-issues', '0');
  await page
    .getByRole('navigation', { name: 'Modules' })
    .getByRole('link', { name: 'Overview' })
    .click();
  await page.waitForURL('**/en/');
  await expect(page.getByTestId('conformance')).toHaveText('99 checks passed');
  for (const l of ['cdash', 'sdtm', 'adam'] as const)
    await expect(page.getByTestId(`hash-${l}`)).toHaveText(GOLDEN[l]);
});
