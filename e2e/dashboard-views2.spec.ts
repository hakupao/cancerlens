import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test, waitForData } from './fixtures';

/**
 * Step 43: the Analysis page's views added to the dashboard (which views have the button, the
 * states it does not keep, the same feedback as the Charts page), their titles in the three
 * languages (and the Charts page's examples, triage 16.1), values stored by phase 1 read and
 * written back as version 3, entries this version cannot show kept and removable, and pinning a
 * tile to the top (keyboard, persistence, the one column).
 */
test.describe.configure({ mode: 'parallel' });
test.use({ viewport: { width: 1440, height: 1000 } });

const KEY = 'cl-dashboard';
const stored = async (page: Page) =>
  JSON.parse((await page.evaluate((k) => localStorage.getItem(k), KEY))!);
const seed = (page: Page, value: string) =>
  page.addInitScript(
    ([k, v]) => {
      if (sessionStorage.getItem('seeded')) return;
      localStorage.setItem(k!, v!);
      sessionStorage.setItem('seeded', '1');
    },
    [KEY, value],
  );
const v = (id: string, view: string, params: unknown) => ({ id, dataset: 'trial', view, params });
const fixture = (name: string) =>
  JSON.parse(
    readFileSync(new URL(`../src/ui/builder/fixtures/${name}.json`, import.meta.url), 'utf8'),
  );

/** The Analysis page's tiles with "Add to dashboard", and those without. */
const ADDABLE = [
  'km',
  'tte',
  'forest',
  'response',
  'borbar',
  'flow',
  'aebutterfly',
  'cif',
  'cutpoint',
  'oncoprint',
  'lollipop',
];
const NOT = ['consort', 'table1', 'orr', 'aetable', 'waterfall', 'spider', 'swimmer', 'replay'];

test('Analysis: the button on the charts the dashboard keeps, none elsewhere; adding as on Charts @smoke', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await seed(page, JSON.stringify({ version: 3, tiles: [], layout: [] }));
  await page.goto('/en/analysis/?cif=ae&cut=65&gene=TP53&ep=OS&aeg3=1');
  await waitForData(page);
  for (const id of ADDABLE)
    await expect(
      page.locator(`[data-view=analysis-${id}] [data-testid=add-dashboard]`),
      id,
    ).toHaveCount(1);
  for (const id of NOT)
    await expect(page.locator(`[data-view=analysis-${id}] .cl-add`), id).toHaveCount(0);
  for (const id of ADDABLE) {
    const t = page.locator(`[data-view=analysis-${id}]`);
    await t.getByTestId('add-dashboard').click();
    // the Charts page's feedback: "On the dashboard · Open dashboard", the focus on the link
    await expect(t.getByTestId('add-dashboard-done')).toContainText('On the dashboard');
    await expect(t.getByTestId('open-dashboard')).toBeFocused();
  }
  const s = await stored(page);
  expect(s.tiles.map((t: { view: string; params: unknown }) => [t.view, t.params])).toEqual([
    ['km', { ep: 'OS' }],
    ['tte', { ep: 'OS' }],
    ['forest', { ep: 'OS' }],
    ['response', {}],
    ['borbar', { cbor: false }],
    ['flow', {}],
    ['aebutterfly', { g3: true }],
    ['cif', { cif: 'ae' }],
    ['cutpoint', { cut: 65 }],
    ['oncoprint', {}],
    ['lollipop', { gene: 'TP53' }],
  ]);
  // the dashboard: every view drawn, with the page's titles; "Open in Analysis" at its tile
  await page.goto('/en/dashboard/');
  await waitForData(page);
  const titles = await page
    .locator('[data-testid=dash-grid] .cl-panel__title')
    .evaluateAll((e) => e.map((x) => (x as HTMLElement).innerText));
  expect(titles).toEqual([
    'Overall survival (OS)',
    'OS: comparison of the arms',
    expect.stringContaining('subgroup'),
    'Best overall response',
    'Best overall response by arm',
    'Subsequent therapy',
    expect.stringContaining('grade 3'),
    expect.stringContaining('adverse event'),
    expect.stringContaining('ORV-BM1'),
    expect.stringContaining('OncoPrint'),
    'TP53: where the protein is changed',
  ]);
  await expect(page.getByTestId('cut-value')).toContainText('65');
  const href = await page.getByTestId('dash-open').nth(8).getAttribute('href');
  expect(href).toBe('/en/analysis/?cut=65#analysis-cutpoint-title');
});

test('Analysis: a state the dashboard does not keep leaves the button unavailable, with why', async ({
  page,
}) => {
  await page.goto('/en/analysis/?ep=DOR&aerel=1');
  await waitForData(page);
  for (const [id, why] of [
    ['km', 'the first two endpoints'],
    ['tte', 'the first two endpoints'],
    ['forest', 'the first two endpoints'],
    ['aebutterfly', 'treatment-related only'],
  ] as const) {
    const t = page.locator(`[data-view=analysis-${id}]`);
    await expect(t.getByTestId('add-dashboard')).toHaveAttribute('aria-disabled', 'true');
    await expect(t.getByTestId('add-dashboard-why')).toContainText(why);
    // unavailable: a click (forced past the disabled look) adds nothing
    const before = await page.evaluate((k) => localStorage.getItem(k), KEY);
    await t.getByTestId('add-dashboard').click({ force: true });
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe(before);
  }
  // curves by another field
  await page.goto('/en/analysis/?km=ADSL.SEX');
  await waitForData(page);
  await expect(
    page.locator('[data-view=analysis-km]').getByTestId('add-dashboard-why'),
  ).toContainText('by treatment arm');
});

for (const [locale, age, km, cif] of [
  ['en', 'Age at informed consent', 'Progression-free survival (PFS)', 'Cumulative incidence'],
  ['ja', null, null, null],
  ['zh', null, null, null],
] as const)
  test(`${locale}: the titles are the pages’ own, in the language shown (16.1)`, async ({
    page,
  }) => {
    await seed(
      page,
      JSON.stringify({
        version: 3,
        tiles: [v('a', 'age', {}), v('k', 'km', { ep: 'PFS' }), v('c', 'cif', { cif: 'pfs' })],
        layout: [],
      }),
    );
    // the titles on the source pages
    await page.goto(`/${locale}/charts/`);
    await waitForData(page);
    const ageTitle = await page.locator('[data-view=charts-age] .cl-panel__title').innerText();
    await expect(
      page.locator('[data-view=charts-age]').getByTestId('add-dashboard-done'),
    ).toBeVisible();
    await page.goto(`/${locale}/analysis/`);
    await waitForData(page);
    const kmTitle = await page.locator('[data-view=analysis-km] .cl-panel__title').innerText();
    const cifTitle = await page.locator('[data-view=analysis-cif] .cl-panel__title').innerText();
    if (age) expect(ageTitle).toBe(age);
    if (km) expect(kmTitle).toBe(km);
    if (cif) expect(cifTitle).toContain(cif);
    // the same on the dashboard
    await page.goto(`/${locale}/dashboard/`);
    await waitForData(page);
    const t = (id: string) => page.locator(`[data-view=dash-${id}] .cl-panel__title`);
    await expect(t('a')).toHaveText(ageTitle);
    await expect(t('k')).toHaveText(kmTitle);
    await expect(t('c')).toHaveText(cifTitle);
  });

test('16.1: a phase 1 dashboard with the Charts page’s examples shows their own titles', async ({
  page,
}) => {
  const f = fixture('dashboard-v1-5c900dc');
  await seed(page, f.raw);
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await expect(page.locator('[data-view=dash-g-age] .cl-panel__title')).toHaveText(
    'Age at informed consent',
  );
  await expect(page.locator('[data-view=dash-g-enrol] .cl-panel__title')).toHaveText(
    'Randomizations per month',
  );
  // the other charts keep the title written from their request
  await expect(page.locator('[data-view=dash-g-armbor] .cl-panel__title')).toHaveText(
    'Treatment arm × Best overall response · Patients',
  );
});

test('a value phase 1 wrote is shown as it was and written back as version 3, once', async ({
  page,
}) => {
  const f = fixture('dashboard-v2-d91a891');
  await seed(page, f.efficacy.raw);
  await page.goto('/en/analysis/');
  await waitForData(page);
  // a page other than the dashboard reads without writing
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe(f.efficacy.raw);
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await expect(page.getByTestId('dash-grid')).toHaveAttribute(
    'data-count',
    String(f.efficacy.parsed.tiles.length),
  );
  await expect(page.getByTestId('dash-notice')).toHaveCount(0);
  const s = await stored(page);
  expect(s.version).toBe(3);
  expect(s.tiles.map((t: { id: string }) => t.id)).toEqual(
    f.efficacy.parsed.tiles.map((t: { id: string }) => t.id),
  );
  expect(s.layout).toEqual(f.efficacy.parsed.layout);
  // read again: nothing changes
  const once = await page.evaluate((k) => localStorage.getItem(k), KEY);
  await page.reload();
  await waitForData(page);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe(once);
});

test('entries this version cannot show: kept, said, removed on purpose, undone', async ({
  page,
}) => {
  const future = { id: 'r1', dataset: 'rwd', view: 'km', params: { ep: 'OS' } };
  await seed(
    page,
    JSON.stringify({ version: 3, tiles: [v('k', 'km', { ep: 'PFS' }), future], layout: [] }),
  );
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await expect(page.getByTestId('dash-held')).toContainText(
    '1 saved chart cannot be shown in this version of the site; it is kept as it is.',
  );
  await expect(page.getByTestId('dash-grid')).toHaveAttribute('data-count', '1');
  // reading writes nothing: the entry stays where it was
  const seeded = await stored(page);
  expect(seeded.tiles[1]).toEqual(future);
  await page.getByTestId('dash-held-remove').click();
  await expect(page.getByTestId('dash-held')).toHaveCount(0);
  await expect(page.getByTestId('dash-undo')).toBeFocused();
  const removed = await stored(page);
  expect('held' in removed).toBe(false);
  expect(removed.tiles.map((t: { id: string }) => t.id)).toEqual(['k']);
  await page.getByTestId('dash-undo').click();
  await expect(page.getByTestId('dash-held')).toBeVisible();
  expect(await stored(page)).toEqual(seeded);
});

test('pin to top by keyboard: kept at the top, not moved by others, kept after a reload and in one column', async ({
  page,
}) => {
  const chart = (id: string, field: string) => ({
    id,
    dataset: 'trial',
    view: 'chart',
    body: {
      v: 1,
      type: 'aggregate',
      source: 'ADSL',
      by: [{ field }],
      metric: { count: 'subjects' },
    },
    draw: { form: 'grouped', orientation: 'v' },
  });
  await seed(
    page,
    JSON.stringify({
      version: 3,
      tiles: [chart('a', 'ADSL.SEX'), chart('b', 'ADSL.RACE'), chart('c', 'ADSL.REGION1')],
      layout: [],
    }),
  );
  await page.goto('/en/dashboard/');
  await waitForData(page);
  const grip = (id: string) => page.getByTestId(`dash-cell-${id}`).getByTestId('dash-grip');
  // pin c (under a): by keyboard, the focus stays on the button, now "Unpin"
  await grip('c').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('dash-step-left')).toBeFocused();
  await page.getByTestId('dash-pin').focus();
  await expect(page.getByTestId('dash-pin')).toHaveText('Pin to top');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('dash-pin')).toHaveText('Unpin');
  await expect(page.getByTestId('dash-pin')).toBeFocused();
  await expect(page.getByTestId('dash-step-left')).toHaveCount(0);
  await expect(page.getByTestId('dash-status')).toContainText('Pinned to the top.');
  await page.keyboard.press('Escape');
  await expect(grip('c')).toBeFocused();
  await expect(grip('c')).toHaveAttribute('data-pinned', 'true');
  await expect(grip('c')).toHaveAccessibleName('Pinned to the top: Region · Patients');
  let s = await stored(page);
  expect(s.tiles.find((t: { id: string }) => t.id === 'c').pinned).toBe(true);
  expect(s.layout).toEqual([
    { id: 'a', x: 0, y: 11, w: 3, h: 11 },
    { id: 'b', x: 3, y: 0, w: 3, h: 11 },
    { id: 'c', x: 0, y: 0, w: 3, h: 11 },
  ]);
  // a step that would swap with it is refused and says why
  await grip('a').click();
  await page.getByTestId('dash-step-up').click();
  await expect(page.getByTestId('dash-status')).toHaveText(
    'A pinned chart is in the way. Unpin it first.',
  );
  await page.keyboard.press('Escape');
  // a drag of b onto it: b goes elsewhere, c stays
  const box = await page.getByTestId('dash-cell-c').boundingBox();
  const g = await grip('b').boundingBox();
  await page.mouse.move(g!.x + g!.width / 2, g!.y + g!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + 40, box!.y + 20, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  s = await stored(page);
  expect(s.layout.find((e: { id: string }) => e.id === 'c')).toEqual({
    id: 'c',
    x: 0,
    y: 0,
    w: 3,
    h: 11,
  });
  // kept after a reload; first in the one column of a narrow page
  await page.reload();
  await waitForData(page);
  await expect(grip('c')).toHaveAttribute('data-pinned', 'true');
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(page.getByTestId('dash-grid')).toHaveAttribute('data-mode', 'list');
  const first = await page
    .locator('[data-testid=dash-grid] [data-testid^=dash-cell-]')
    .first()
    .getAttribute('data-testid');
  expect(first).toBe('dash-cell-c');
  // unpinned: it stays where it is and has steps again
  await page.setViewportSize({ width: 1440, height: 1000 });
  await grip('c').click();
  await page.getByTestId('dash-pin').click();
  await expect(page.getByTestId('dash-status')).toContainText('Unpinned');
  await expect(page.getByTestId('dash-step-left')).toBeVisible();
  s = await stored(page);
  expect(s.tiles.some((t: { pinned?: boolean }) => t.pinned)).toBe(false);
  expect(s.layout.find((e: { id: string }) => e.id === 'c')).toMatchObject({ x: 0, y: 0 });
});

for (const locale of ['ja', 'zh'] as const)
  test(`${locale}: the pin, the held entries and the reasons are in the language shown`, async ({
    page,
  }) => {
    await seed(
      page,
      JSON.stringify({
        version: 3,
        tiles: [v('k', 'km', { ep: 'PFS' }), { id: 'r', dataset: 'rwd', view: 'x', params: {} }],
        layout: [],
      }),
    );
    await page.goto(`/${locale}/dashboard/`);
    await waitForData(page);
    const held = await page.getByTestId('dash-held').innerText();
    expect(held).not.toMatch(/[a-z]{4,}/);
    await page.getByTestId('dash-grip').click();
    const pin = await page.getByTestId('dash-pin').innerText();
    expect(pin).toBe(locale === 'ja' ? '先頭に固定' : '置顶');
    await page.goto(`/${locale}/analysis/?ep=DOR`);
    await waitForData(page);
    const why = await page
      .locator('[data-view=analysis-km]')
      .getByTestId('add-dashboard-why')
      .innerText();
    expect(why).not.toMatch(/[a-z]{4,}/);
  });

test('round 2: a narrow page reading version 2 writes it back once as version 3, the places kept', async ({
  page,
}) => {
  const f = fixture('dashboard-v2-d91a891');
  await page.setViewportSize({ width: 800, height: 900 });
  await seed(page, f.efficacy.raw);
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await expect(page.getByTestId('dash-grid')).toHaveAttribute('data-mode', 'list');
  const s = await stored(page);
  expect(s.version).toBe(3);
  expect(s.layout).toEqual(f.efficacy.parsed.layout);
  const once = await page.evaluate((k) => localStorage.getItem(k), KEY);
  await page.reload();
  await waitForData(page);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe(once);
});

test('round 2: a value of a later version is shown read-only, never written or removed', async ({
  page,
}) => {
  const later = JSON.stringify({
    version: 4,
    tiles: [v('k', 'km', { ep: 'PFS' }), { id: 'r', dataset: 'rwd', view: 'km', params: {} }],
    layout: [{ id: 'k', x: 0, y: 0, w: 6, h: 14 }],
    added: 'by a later version',
  });
  await seed(page, later);
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await expect(page.getByTestId('dash-newer')).toContainText(
    'This dashboard was saved by a newer version of the site.',
  );
  await expect(page.getByTestId('dash-grid')).toHaveAttribute('data-count', '1');
  // a change is refused and said; the stored value is untouched
  await page.getByTestId('dash-reset').click();
  await expect(page.getByTestId('dash-status')).toHaveText(
    'This dashboard was saved by a newer version of the site, so it is not changed here.',
  );
  await page.getByTestId('dash-remove').click();
  await expect(page.getByTestId('dash-grid')).toHaveAttribute('data-count', '1');
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe(later);
  // the Charts page: "Add to dashboard" unavailable, with why
  await page.goto('/en/charts/');
  await waitForData(page);
  const t = page.locator('[data-view=charts-age]');
  await expect(t.getByTestId('add-dashboard')).toHaveAttribute('aria-disabled', 'true');
  await expect(t.getByTestId('add-dashboard-why')).toContainText('newer version');
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe(later);
});
