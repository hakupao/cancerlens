import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/**
 * Step 56b: the trial's data comes as ADaM and a summary of SDTM and CDASH; the data page asks the
 * worker for those two layers (`layers`) only when it shows one of their tables or a subject's
 * case report. A wrapper around `Worker` counts the page's requests and can turn the worker's
 * first answer into a failure (`layersFailed`), hold it, or empty SDTM (it is a message, not a
 * network request, so `page.route` cannot reach it); or end the worker with an error when the
 * page asks (`die`).
 */
type Mode = 'pass' | 'fail-once' | 'hold' | 'empty' | 'die';
async function watchLayers(page: Page, mode: Mode = 'pass') {
  await page.addInitScript((m: Mode) => {
    const w = window as unknown as {
      __layers: { asked: number; answered: number; release: (() => void) | null };
    };
    w.__layers = { asked: 0, answered: 0, release: null };
    const L = w.__layers;
    const Native = window.Worker;
    class Watched extends Native {
      #app: ((e: MessageEvent) => void) | null = null;
      override postMessage(msg: unknown, t?: unknown) {
        if ((msg as { type?: string } | null)?.type === 'layers') {
          L.asked += 1;
          // the worker fails instead of answering (as an error event would end it)
          if (m === 'die')
            return void this.onerror?.(new ErrorEvent('error', { message: 'test: ended' }));
        }
        if (t === undefined) super.postMessage(msg);
        else super.postMessage(msg, t as Transferable[]);
      }
      override get onmessage() {
        return this.#app;
      }
      override set onmessage(fn: ((e: MessageEvent) => void) | null) {
        this.#app = fn;
        super.onmessage = !fn
          ? null
          : (e: MessageEvent) => {
              if ((e.data as { type?: string } | null)?.type === 'layers') {
                L.answered += 1;
                if (m === 'fail-once' && L.answered === 1)
                  return fn.call(
                    this,
                    new MessageEvent('message', {
                      data: { type: 'layersFailed', message: 'test: not sent' },
                    }),
                  );
                if (m === 'empty') {
                  const d = e.data as { sdtm: object };
                  return fn.call(
                    this,
                    new MessageEvent('message', {
                      data: { ...d, sdtm: { ...d.sdtm, domains: {} } },
                    }),
                  );
                }
                if (m === 'hold') {
                  L.release = () => fn.call(this, e);
                  return;
                }
              }
              fn.call(this, e);
            };
      }
    }
    window.Worker = Watched;
  }, mode);
}
const asked = (page: Page) =>
  page.evaluate(() => (window as unknown as { __layers: { asked: number } }).__layers.asked);
const reproduced = (page: Page) =>
  expect(page.locator('footer [data-testid=foot-fingerprints]')).toHaveAttribute(
    'data-state',
    'reproduced',
    { timeout: 30_000 },
  );
const cell = (page: Page, table: string) =>
  page.locator(`#cl-grid-${table} [role=gridcell]`).first();
const layer = (page: Page, i: 0 | 1 | 2) =>
  page.getByTestId('layer-switch').locator('button').nth(i);

test('the default ADaM view asks for no SDTM or CDASH', async ({ page }) => {
  await watchLayers(page);
  await page.goto('/en/data/');
  await expect(cell(page, 'ADSL')).toBeVisible({ timeout: 30_000 });
  await reproduced(page);
  await page.waitForTimeout(500);
  expect(await asked(page)).toBe(0);
});

test('switching to SDTM shows its table once the layers are there; CDASH asks nothing more', async ({
  page,
}) => {
  await watchLayers(page);
  await page.goto('/en/data/');
  await expect(cell(page, 'ADSL')).toBeVisible({ timeout: 30_000 });
  await reproduced(page);
  await layer(page, 1).click();
  await expect(cell(page, 'DM')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('layers-loading')).toHaveCount(0);
  await expect(page.locator('[data-testid=table-tabs] [data-table=DM]')).toHaveAttribute(
    'data-count',
    /^\d+$/,
  );
  await layer(page, 0).click();
  await expect(cell(page, 'F01')).toBeVisible();
  expect(await asked(page)).toBe(1);
});

test('an address with layer=sdtm or subject= opens on it directly', async ({ page }) => {
  await watchLayers(page);
  await page.goto('/en/data/?layer=sdtm&table=SV');
  await expect(cell(page, 'SV')).toBeVisible({ timeout: 30_000 });
  expect(await asked(page)).toBe(1);
  await page.goto('/en/data/?subject=ORVANTA-301-101-0001');
  await expect(page.getByTestId('subject-panel').locator('.cl-crf__visit').first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByTestId('panel-layers-loading')).toHaveCount(0);
  expect(await asked(page)).toBe(1);
});

test('a bad address asks for nothing: an unknown layer, a subject not in the data', async ({
  page,
}) => {
  await watchLayers(page);
  for (const q of ['layer=xyz', 'subject=ORVANTA-301-999-9999']) {
    await page.goto(`/en/data/?${q}`);
    await expect(cell(page, 'ADSL')).toBeVisible({ timeout: 30_000 });
    await reproduced(page);
    await expect(page.getByTestId('subject-panel')).toHaveCount(0);
    expect(await asked(page), q).toBe(0);
  }
});

test('while SDTM is on its way: a block of the grid’s height under the layer switch', async ({
  page,
}) => {
  await watchLayers(page, 'hold');
  await page.goto('/en/data/?layer=sdtm');
  const wait = page.getByTestId('layers-loading');
  await expect(wait).toBeVisible({ timeout: 30_000 });
  await expect(wait).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByTestId('layers-loading-status')).toHaveText('Loading the data…');
  const box = (await wait.boundingBox())!;
  const sw = (await page.getByTestId('layer-switch').boundingBox())!;
  expect(box.y).toBeGreaterThan(sw.y + sw.height);
  // the answer has come and is held: the block is still there
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __layers: { release: unknown } }).__layers.release !== null,
      ),
    )
    .toBe(true);
  await expect(wait).toBeVisible();
  await page.evaluate(() =>
    (window as unknown as { __layers: { release: () => void } }).__layers.release(),
  );
  await expect(cell(page, 'DM')).toBeVisible();
  const grid = (await page.locator('#cl-grid-DM').boundingBox())!;
  // the grid takes the block's place and height
  expect(Math.abs(grid.y - box.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(grid.height - box.height)).toBeLessThanOrEqual(1);
});

test('a failed request: the layer says so with a retry, ADaM stays usable, asking again works', async ({
  page,
}) => {
  await watchLayers(page, 'fail-once');
  await page.goto('/en/data/?layer=sdtm');
  const failed = page.getByTestId('layers-failed');
  await expect(failed).toBeVisible({ timeout: 30_000 });
  await expect(failed).toHaveAttribute('role', 'alert');
  await expect(failed).toContainText('The data could not be loaded.');
  await layer(page, 2).click();
  await expect(cell(page, 'ADSL')).toBeVisible();
  await layer(page, 1).click();
  await expect(cell(page, 'DM')).toBeVisible({ timeout: 30_000 });
  expect(await asked(page)).toBe(2);
});

test('a failed request: "Try again" brings the layer', async ({ page }) => {
  await watchLayers(page, 'fail-once');
  await page.goto('/en/data/?subject=ORVANTA-301-101-0001');
  await expect(page.getByTestId('panel-layers-failed')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('panel-layers-failed-retry').click();
  await expect(page.getByTestId('subject-panel').locator('.cl-crf__visit').first()).toBeVisible({
    timeout: 30_000,
  });
  expect(await asked(page)).toBe(2);
});

test('the worker ended with an error: the layer offers to reload the page, not to try again', async ({
  page,
}) => {
  await watchLayers(page, 'die');
  await page.goto('/en/data/?subject=ORVANTA-301-101-0001');
  const failed = page.getByTestId('panel-layers-failed');
  await expect(failed).toBeVisible({ timeout: 30_000 });
  await expect(failed).toContainText('The data could not be loaded.');
  await expect(page.getByTestId('panel-layers-failed-retry')).toHaveCount(0);
  await expect(page.getByTestId('panel-layers-failed-reload')).toBeVisible();
  // ADaM stays usable
  await expect(cell(page, 'ADSL')).toBeVisible();
  expect(await asked(page)).toBe(1);
});

test('SDTM arrives empty (no domain at all): its tables show nothing, nothing breaks', async ({
  page,
}) => {
  await watchLayers(page, 'empty');
  await page.goto('/en/data/?layer=sdtm&table=AE');
  await expect(page.locator('[data-testid=table-tabs] [data-table=AE]')).toHaveAttribute(
    'data-count',
    '0',
    { timeout: 30_000 },
  );
  await expect(page.getByTestId('layers-loading')).toHaveCount(0);
  await expect(page.getByTestId('layers-failed')).toHaveCount(0);
  await expect(page.locator('#cl-grid-AE [role=gridcell]')).toHaveCount(0);
  // ADaM is untouched
  await layer(page, 2).click();
  await expect(cell(page, 'ADSL')).toBeVisible();
});
