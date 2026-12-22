import type { Page } from '@playwright/test';
import { expect, test, waitForData, waitForRwd } from './fixtures';

/**
 * Step 44b (D85): the cohort's views on the dashboard. Added from the cohort's three pages with
 * the trial's button and feedback; on the dashboard each tile counts the current group of its own
 * data (the trial's `cl-group`, the cohort's `cl-rwd-group`), every tile says its data and a line
 * under the head says which group each data counts; the cohort's worker starts only when the
 * dashboard has a cohort tile (also one added in another tab); reloads, other tabs, pinning, and
 * a cohort tile Step 43 kept in `held` shown now. The storage stays version 3.
 */
test.describe.configure({ mode: 'parallel' });
test.use({ viewport: { width: 1440, height: 1000 } });

const KEY = 'cl-dashboard';
const stored = async (page: Page) =>
  JSON.parse((await page.evaluate((k) => localStorage.getItem(k), KEY))!) as {
    version: number;
    tiles: { id: string; dataset: string; view: string; params?: unknown; pinned?: true }[];
    layout: { id: string; x: number; y: number; w: number; h: number }[];
    held?: unknown[];
  };
const seed = (page: Page, value: string) =>
  page.addInitScript(
    ([k, v]) => {
      if (sessionStorage.getItem('seeded')) return;
      localStorage.setItem(k!, v!);
      sessionStorage.setItem('seeded', '1');
    },
    [KEY, value],
  );
const v3 = (tiles: unknown[], layout: unknown[] = [], held?: unknown[]) =>
  JSON.stringify({ version: 3, tiles, layout, ...(held ? { held } : {}) });
const trial = (id: string, view: string, params: unknown) => ({
  id,
  dataset: 'trial',
  view,
  params,
});
const rwd = (id: string, view: string, params: unknown) => ({ id, dataset: 'rwd', view, params });
const cell = (page: Page, id: string) => page.getByTestId(`view-dash-${id}`);
const add = (page: Page, tileId: string) =>
  page.locator(`[data-view=${tileId}] [data-testid=add-dashboard]`);
const ready = (page: Page, tileId: string) =>
  expect(add(page, tileId)).not.toHaveAttribute('aria-disabled', 'true', { timeout: 60_000 });

const setTrialGroup = (page: Page, g: unknown) =>
  page.evaluate(
    (x) =>
      (
        window as unknown as { cancerlens: { group: { set: (y: unknown) => boolean } } }
      ).cancerlens.group.set(x),
    g,
  );
const setRwdGroup = (page: Page, g: unknown) =>
  page.evaluate(
    (x) =>
      (
        window as unknown as { cancerlens: { rwdGroup: { set: (y: unknown) => boolean } } }
      ).cancerlens.rwdGroup.set(x),
    g,
  );
const LUNG = { v: 1, where: { and: [{ field: 'ADSL.CANCTYPE', op: 'in', value: ['NSCLC'] }] } };
const FEMALE = { v: 1, population: 'ITT', where: { field: 'ADSL.SEX', op: 'in', value: ['F'] } };

/** The workers a page starts (the trial's and, when asked for, the cohort's). */
const countWorkers = (page: Page) => {
  const c = { n: 0 };
  page.on('worker', () => c.n++);
  return c;
};

test('the overview: the button on its four views, the same feedback as the trial’s @smoke', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await seed(page, v3([]));
  await page.goto('/en/rwd/');
  await waitForRwd(page);
  const views = {
    'rwd-km': 'rwSurvival',
    'rwd-composition': 'rwCancers',
    'rwd-enrolment': 'rwYears',
    'rwd-completeness': 'rwCompleteness',
  };
  // the four buttons, before any is used (L4)
  await expect(page.locator('main [data-testid=add-dashboard]')).toHaveCount(4);
  for (const [id, view] of Object.entries(views)) {
    await ready(page, id);
    await add(page, id).click();
    const done = page.locator(`[data-view=${id}] [data-testid=add-dashboard-done]`);
    await expect(done).toContainText('On the dashboard');
    await expect(done.getByTestId('open-dashboard')).toBeFocused();
    expect((await stored(page)).tiles.at(-1)).toMatchObject({ dataset: 'rwd', view, params: {} });
  }
  // no button on the figures, the medians' table or the banner
  await expect(page.locator('[data-testid=rwd-survival] [data-testid=add-dashboard]')).toHaveCount(
    0,
  );
  await expect(page.locator('main [data-testid=add-dashboard]')).toHaveCount(0);
  expect((await stored(page)).version).toBe(3);
});

test('the search page: the distributions and the flow of the cancer shown; not the time line', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await seed(page, v3([]));
  await page.goto('/en/rwd/explore/');
  await waitForRwd(page);
  const views = {
    'rwdx-age': 'rwAge',
    'rwdx-stage': 'rwStage',
    'rwdx-ecog': 'rwEcog',
    'rwdx-markers': 'rwMarkers',
    'rwdx-rate': 'rwTesting',
  };
  for (const [id, view] of Object.entries(views)) {
    await ready(page, id);
    await add(page, id).click();
    await expect(page.locator(`[data-view=${id}] [data-testid=add-dashboard-done]`)).toBeVisible();
    expect((await stored(page)).tiles.at(-1)).toMatchObject({ dataset: 'rwd', view });
  }
  await expect(page.locator('[data-view=rwdx-timeline] [data-testid=add-dashboard]')).toHaveCount(
    0,
  );
  // the flow: the cancer shown is kept; another cancer is another tile
  await page.locator('[data-testid=rwdx-flow-cancer] [data-cancer=BREAST]').click();
  await ready(page, 'rwdx-flow');
  await add(page, 'rwdx-flow').click();
  expect((await stored(page)).tiles.at(-1)).toMatchObject({
    view: 'rwFlow',
    params: { cancer: 'BREAST' },
  });
  await page.locator('[data-testid=rwdx-flow-cancer] [data-cancer=RCC]').click();
  await expect(add(page, 'rwdx-flow')).toBeVisible();
  await page.locator('[data-testid=rwdx-flow-cancer] [data-cancer=BREAST]').click();
  await expect(
    page.locator('[data-view=rwdx-flow] [data-testid=add-dashboard-done]'),
  ).toBeVisible();
});

test('the endpoints: rwOS, rwTTNT and the CIF with the split and the event; not the HR panel', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await seed(page, v3([]));
  await page.goto('/en/rwd/endpoints/');
  await waitForRwd(page);
  await ready(page, 'rwde-rwos');
  await add(page, 'rwde-rwos').click();
  expect((await stored(page)).tiles.at(-1)).toEqual(
    expect.objectContaining({ view: 'rwKm', params: { ep: 'rwos', by: null } }),
  );
  await add(page, 'rwde-cif').click();
  expect((await stored(page)).tiles.at(-1)).toEqual(
    expect.objectContaining({ view: 'rwCif', params: { by: null, cause: 'nextLine' } }),
  );
  // split by sex: another tile each; the CIF keeps the event chosen
  await page.getByTestId('rwde-split-select').selectOption('ADSL.SEX');
  await expect(add(page, 'rwde-rwttnt')).toBeVisible();
  await add(page, 'rwde-rwttnt').click();
  expect((await stored(page)).tiles.at(-1)).toEqual(
    expect.objectContaining({ view: 'rwKm', params: { ep: 'rwttnt', by: 'ADSL.SEX' } }),
  );
  await page.locator('[data-testid=rwde-cif-cause] [data-cause=death]').click();
  await add(page, 'rwde-cif').click();
  expect((await stored(page)).tiles.at(-1)).toEqual(
    expect.objectContaining({ view: 'rwCif', params: { by: 'ADSL.SEX', cause: 'death' } }),
  );
  await expect(page.locator('[data-testid=rwde-hr-panel] [data-testid=add-dashboard]')).toHaveCount(
    0,
  );
});

test('on the dashboard: each tile’s data marked, each data’s group said, links to the pages @smoke', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await seed(
    page,
    v3([
      trial('k', 'km', { ep: 'PFS' }),
      rwd('c', 'rwCancers', {}),
      rwd('f', 'rwFlow', { cancer: 'RCC' }),
      rwd('s', 'rwKm', { ep: 'rwttnt', by: 'ADSL.SEX' }),
    ]),
  );
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await expect(page.getByTestId('dash-set')).toHaveCount(4 + 2);
  await expect(cell(page, 'k').getByTestId('dash-set')).toHaveAttribute('data-set', 'trial');
  await expect(cell(page, 'c').getByTestId('dash-set')).toHaveAttribute('data-set', 'rwd');
  await expect(cell(page, 'c').getByTestId('dash-set')).toHaveText(
    'CohortOSKELAN-RW real-world cohort',
  );
  await expect(page.getByTestId('dash-sets-trial')).toContainText(
    'Current group: all 467 patients of the trial.',
  );
  await expect(page.getByTestId('dash-sets-rwd')).toContainText(
    'Current group: all 2,600 patients of the cohort.',
    { timeout: 60_000 },
  );
  await expect(page.locator('[data-testid=dash-sets-rwd] a')).toHaveAttribute(
    'href',
    '/en/rwd/explore/',
  );
  // titles as their pages write them; the flow names its cancer; a split says what it does
  await expect(page.locator('#dash-c-title')).toHaveText('Patients by cancer');
  await expect(page.locator('#dash-f-title')).toHaveText('Treatment lines: Kidney (RCC)');
  await expect(cell(page, 's').getByTestId('dash-split')).toContainText('Split by Sex');
  await expect(cell(page, 'f').getByTestId('rwdx-flow-cancer')).toHaveCount(0);
  await expect(cell(page, 'c').locator('.cl-chart[data-rendered]')).toBeVisible();
  await expect(cell(page, 's').locator('.cl-chart[data-rendered]')).toBeVisible();
  // "Open in …": the cohort's page, at the tile
  await expect(cell(page, 'c').getByTestId('dash-open')).toHaveText(/Open in Real-world cohort/);
  await expect(cell(page, 'c').getByTestId('dash-open')).toHaveAttribute(
    'title',
    /opens as it always does/,
  );
  await expect(cell(page, 'k').getByTestId('dash-open')).not.toHaveAttribute('title', /./);
  await expect(cell(page, 'c').getByTestId('dash-open')).toHaveAttribute(
    'href',
    '/en/rwd/#rwd-composition-title',
  );
  await expect(cell(page, 's').getByTestId('dash-open')).toHaveAttribute(
    'href',
    '/en/rwd/endpoints/#rwde-rwttnt-title',
  );
  // the Inspector traces the cohort's variables in the cohort's specification
  await cell(page, 'c').getByTestId('tile-inspect').click();
  await expect(page.getByTestId('inspector-data')).toContainText('OSKELAN-RW');
  await expect(page.getByTestId('inspector-data')).toContainText('not from the trial’s ADaM');
});

test('three languages: the marks, the group lines and the titles', async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, v3([trial('k', 'km', { ep: 'PFS' }), rwd('a', 'rwAge', {})]));
  const want = {
    ja: {
      set: 'コホート',
      line: '現在のグループ：コホートの全 2,600 人。',
      open: '検索と分布で開く',
    },
    zh: { set: '队列', line: '当前组：队列中的全部 2,600 名患者。', open: '在检索与分布打开' },
  };
  for (const [locale, w] of Object.entries(want)) {
    await page.goto(`/${locale}/dashboard/`);
    await waitForData(page);
    await expect(cell(page, 'a').getByTestId('dash-set').locator('[aria-hidden]')).toHaveText(
      w.set,
    );
    await expect(page.getByTestId('dash-sets-rwd')).toContainText(w.line, { timeout: 60_000 });
    await expect(cell(page, 'a').getByTestId('dash-open')).toHaveText(w.open);
    await expect(cell(page, 'a').locator('.cl-chart[data-rendered]')).toBeVisible();
    const text = await page.locator('main').innerText();
    expect(text).not.toMatch(/Cohort|Trial|Current group|Open in/);
  }
});

test('each current group changes its own tiles only', async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, v3([trial('k', 'km', { ep: 'OS' }), rwd('c', 'rwCancers', {})]));
  await page.goto('/en/dashboard/');
  await waitForData(page);
  const summary = (id: string) => cell(page, id).getByTestId('tile-summary').innerText();
  await expect(cell(page, 'c').getByTestId('tile-summary')).toContainText('910', {
    timeout: 60_000,
  });
  await expect(cell(page, 'k').getByTestId('tile-summary')).toBeAttached();
  const k0 = await summary('k');
  const c0 = await summary('c');
  // the trial's group: the trial's tile changes, the cohort's does not
  expect(await setTrialGroup(page, FEMALE)).toBe(true);
  await expect.poll(() => summary('k')).not.toBe(k0);
  // held for a while: a late recount of the cohort's tile would show here (m4)
  await expect.poll(() => summary('c'), { intervals: [100, 200, 300], timeout: 1000 }).toBe(c0);
  await page.waitForTimeout(600);
  expect(await summary('c')).toBe(c0);
  await expect(page.getByTestId('dash-sets-trial')).toContainText(/Current group: \d+ of 467/);
  await expect(page.getByTestId('dash-sets-rwd')).toContainText('all 2,600 patients');
  const k1 = await summary('k');
  // the cohort's group: the cohort's tile changes, the trial's does not
  expect(await setRwdGroup(page, LUNG)).toBe(true);
  await expect.poll(() => summary('c')).not.toBe(c0);
  await page.waitForTimeout(600);
  expect(await summary('k')).toBe(k1);
  await expect(page.getByTestId('dash-sets-rwd')).toContainText('910 of 2,600');
  await expect(page.getByTestId('dash-sets-trial')).toContainText(/Current group: \d+ of 467/);
  // the two keys apart
  const keys = await page.evaluate(() => [
    localStorage.getItem('cl-group'),
    localStorage.getItem('cl-rwd-group'),
  ]);
  expect(keys[0]).toContain('ADSL.SEX');
  expect(keys[0]).not.toContain('CANCTYPE');
  expect(keys[1]).toContain('ADSL.CANCTYPE');
  expect(keys[1]).not.toContain('ITT');
  // after a reload, each tile still counts its own group
  await page.reload();
  await waitForData(page);
  await expect(page.getByTestId('dash-sets-rwd')).toContainText('910 of 2,600', {
    timeout: 60_000,
  });
  await expect(cell(page, 'c').getByTestId('tile-summary')).toHaveText(await summary('c'));
});

test('no cohort tile: no cohort worker, no mark, no group line; one added in another tab starts it', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const workers = countWorkers(page);
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await expect(page.locator('[data-testid=dash-grid] .cl-chart[data-rendered]')).toHaveCount(5);
  await page.waitForTimeout(1000);
  expect(workers.n).toBe(1);
  await expect(page.getByTestId('dash-set')).toHaveCount(0);
  await expect(page.getByTestId('dash-sets')).toHaveCount(0);
  // another tab adds a cohort tile: this one reads it, loads the cohort's code and starts its worker
  const other = await context.newPage();
  await other.goto('/en/rwd/');
  await waitForRwd(other);
  await ready(other, 'rwd-composition');
  await add(other, 'rwd-composition').click();
  await expect(page.getByTestId('dash-sets')).toBeVisible();
  await expect(page.locator('[data-testid=dash-grid] .cl-chart[data-rendered]')).toHaveCount(6, {
    timeout: 60_000,
  });
  expect(workers.n).toBe(2);
  await expect(page.getByTestId('dash-set')).toHaveCount(6 + 2);
  // removed again: the marks go; the worker has done its work once
  const id = (await stored(page)).tiles.find((t) => t.dataset === 'rwd')!.id;
  await cell(page, id).getByTestId('dash-remove').click();
  await expect(page.getByTestId('dash-set')).toHaveCount(0);
  await expect(page.getByTestId('dash-sets')).toHaveCount(0);
  await page.reload();
  await waitForData(page);
  await page.waitForTimeout(1000);
  expect(workers.n).toBe(3);
});

test('reloads, another tab’s change, pinning a cohort tile, removing and undoing it @smoke', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await seed(
    page,
    v3(
      [trial('k', 'km', { ep: 'PFS' }), rwd('a', 'rwAge', {}), rwd('y', 'rwYears', {})],
      [
        { id: 'k', x: 0, y: 0, w: 6, h: 14 },
        { id: 'a', x: 0, y: 14, w: 3, h: 13 },
        { id: 'y', x: 3, y: 14, w: 3, h: 13 },
      ],
    ),
  );
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await expect(cell(page, 'y').locator('.cl-chart[data-rendered]')).toBeVisible({
    timeout: 60_000,
  });
  // pin the cohort tile by keyboard
  await cell(page, 'y').getByTestId('dash-grip').focus();
  await page.keyboard.press('Enter');
  await page.getByTestId('dash-pin').click();
  await expect(page.getByTestId('dash-pin')).toBeFocused();
  await expect(page.getByTestId('dash-pin')).toHaveText('Unpin');
  await page.keyboard.press('Escape');
  let s = await stored(page);
  expect(s.version).toBe(3);
  expect(s.tiles.find((t) => t.id === 'y')).toMatchObject({ dataset: 'rwd', pinned: true });
  expect(s.layout.find((e) => e.id === 'y')).toMatchObject({ x: 0, y: 0, w: 3, h: 13 });
  // a reload keeps it; another tab sees it pinned
  await page.reload();
  await waitForData(page);
  await expect(cell(page, 'y').getByTestId('dash-grip')).toHaveAttribute('data-pinned', 'true');
  const other = await context.newPage();
  await other.goto('/en/dashboard/');
  await waitForData(other);
  await expect(other.getByTestId(`view-dash-y`).getByTestId('dash-grip')).toHaveAttribute(
    'data-pinned',
    'true',
  );
  // removed in the other tab: gone here too
  await other.getByTestId('view-dash-a').getByTestId('dash-remove').click();
  await expect(cell(page, 'a')).toHaveCount(0);
  // removed here and undone: back pinned, at its place
  await cell(page, 'y').getByTestId('dash-remove').click();
  await page.getByTestId('dash-undo').click();
  await expect(cell(page, 'y').getByTestId('dash-grip')).toHaveAttribute('data-pinned', 'true');
  s = await stored(page);
  expect(s.tiles.map((t) => t.id)).toEqual(['k', 'y']);
  expect(s.layout.find((e) => e.id === 'y')).toMatchObject({ x: 0, y: 0 });
  // below 1024 px the pinned tile comes first in the one column
  await page.setViewportSize({ width: 800, height: 1000 });
  await expect(page.getByTestId('dash-grid')).toHaveAttribute('data-mode', 'list');
  const order = await page
    .locator('[data-testid=dash-grid] section[aria-labelledby]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-labelledby')));
  expect(order[0]).toBe('dash-y-title');
});

test('a cohort tile Step 43 kept in held is shown now, and written back once as version 3', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const future = { id: 'h1', dataset: 'registry', view: 'x', params: {} };
  const value = v3(
    [trial('k', 'km', { ep: 'PFS' })],
    [{ id: 'k', x: 0, y: 0, w: 6, h: 14 }],
    [rwd('r1', 'rwCompleteness', {}), future],
  );
  await seed(page, value);
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await expect(cell(page, 'r1').getByTestId('rwd-heat')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('dash-held')).toContainText('1 saved chart');
  const s = await stored(page);
  expect(s.version).toBe(3);
  expect(s.tiles.map((t) => t.id)).toEqual(['k', 'r1']);
  expect(s.held).toEqual([future]);
  await page.reload();
  await waitForData(page);
  expect(await stored(page)).toEqual(s);
});

test('the presets and the reset are the trial’s, unchanged', async ({ page }) => {
  await seed(page, v3([rwd('a', 'rwAge', {})]));
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await page.getByTestId('dash-reset').click();
  await expect(page.getByTestId('dash-set')).toHaveCount(0);
  const s = await stored(page);
  expect(s.tiles.every((t) => t.dataset === 'trial')).toBe(true);
  expect(s.tiles.map((t) => t.id)).toEqual([
    'overview-km-pfs',
    'overview-response',
    'overview-enrolment',
    'overview-stage',
    'overview-aeworst',
  ]);
});

/** Layout shifts in the window, from the first paint (Chrome's layout-shift entries). */
const watchShifts = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { __cls: number; __first: number[] | null };
    w.__cls = 0;
    w.__first = null;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[])
        if (!e.hadRecentInput) w.__cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
    new MutationObserver(() => {
      const ts = [...document.querySelectorAll('[data-testid=dash-grid] section')];
      if (!w.__first && ts.length) w.__first = ts.map((t) => t.getBoundingClientRect().height);
    }).observe(document, { childList: true, subtree: true });
  });

for (const [width, locale] of [
  [390, 'ja'],
  [800, 'zh'],
  [1024, 'ja'],
  [1280, 'en'],
] as const)
  test(`first visit at ${width} (${locale}): the cohort's KM and CIF tiles at the top do not move the page (M1)`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    await watchShifts(page);
    await seed(
      page,
      v3([
        rwd('s', 'rwKm', { ep: 'rwos', by: 'ADSL.SEX' }),
        rwd('x', 'rwCif', { by: 'ADSL.SEX', cause: 'death' }),
        rwd('o', 'rwSurvival', {}),
        trial('k', 'km', { ep: 'PFS' }),
      ]),
    );
    await page.goto(`/${locale}/dashboard/`);
    await waitForData(page);
    await expect(page.locator('[data-testid=dash-grid] .cl-chart[data-rendered]')).toHaveCount(4, {
      timeout: 60_000,
    });
    await page.waitForTimeout(1500);
    const r = await page.evaluate(() => {
      const w = window as unknown as { __cls: number; __first: number[] };
      return {
        cls: w.__cls,
        first: w.__first,
        now: [...document.querySelectorAll('[data-testid=dash-grid] section')].map(
          (t) => t.getBoundingClientRect().height,
        ),
      };
    });
    // the trial's dashboard keeps its tiles' first heights; the cohort's pages, a CLS under 0.1
    expect(r.cls).toBeLessThan(0.05);
    // on the grid every cell keeps its height (one column: a split may draw taller than the
    // page's reserve, as on the endpoints page, below the window)
    if (width >= 1024) expect(r.now).toEqual(r.first);
  });

test('a group without the split’s cancer, then one with it: the tiles fit their cells again (M2)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1024, height: 900 });
  await seed(
    page,
    v3(
      [
        rwd('k', 'rwKm', { ep: 'rwttnt', by: 'ADSL.RECEPTOR' }),
        rwd('c', 'rwCif', { by: 'ADSL.RECEPTOR', cause: 'death' }),
      ],
      [
        { id: 'k', x: 0, y: 0, w: 5, h: 17 },
        { id: 'c', x: 0, y: 17, w: 3, h: 21 },
      ],
    ),
  );
  await page.goto('/en/dashboard/');
  await waitForData(page);
  const fits = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('[data-testid=dash-grid] section')].map((t) => {
        const b = t.querySelector<HTMLElement>('.cl-tile__body')!;
        return b.scrollHeight <= b.clientHeight + 1 && t.scrollHeight <= t.clientHeight + 1;
      }),
    );
  await expect(page.locator('[data-testid=dash-grid] .cl-chart[data-rendered]')).toHaveCount(2, {
    timeout: 60_000,
  });
  await page.waitForTimeout(500);
  expect(await fits()).toEqual([true, true]);
  // lung cancer only: no patient with a receptor status, an empty tile each
  expect(await setRwdGroup(page, LUNG)).toBe(true);
  await expect(page.getByTestId('tile-empty')).toHaveCount(2);
  expect(await fits()).toEqual([true, true]);
  // breast cancer: drawn again, and measured again
  expect(
    await setRwdGroup(page, {
      v: 1,
      where: { and: [{ field: 'ADSL.CANCTYPE', op: 'in', value: ['BREAST'] }] },
    }),
  ).toBe(true);
  await expect(page.getByTestId('tile-empty')).toHaveCount(0);
  await expect(page.locator('[data-testid=dash-grid] .cl-chart[data-rendered]')).toHaveCount(2);
  await page.waitForTimeout(800);
  expect(await fits()).toEqual([true, true]);
  // the same as after a reload
  const heights = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[data-testid=dash-grid] .cl-chart')].map(
        (c) => c.getBoundingClientRect().height,
      ),
    );
  const live = await heights();
  await page.reload();
  await waitForData(page);
  await expect(page.locator('[data-testid=dash-grid] .cl-chart[data-rendered]')).toHaveCount(2, {
    timeout: 60_000,
  });
  await page.waitForTimeout(800);
  expect(await heights()).toEqual(live);
});

test.describe('visual', () => {
  for (const mode of ['light', 'dark'] as const)
    test(`a dashboard of both data, ${mode}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.emulateMedia({ colorScheme: mode });
      await seed(
        page,
        v3(
          [rwd('c', 'rwCancers', {}), rwd('a', 'rwAge', {}), trial('e', 'enrolment', {})],
          [
            { id: 'c', x: 0, y: 0, w: 3, h: 12 },
            { id: 'a', x: 3, y: 0, w: 3, h: 13 },
            { id: 'e', x: 0, y: 13, w: 3, h: 11 },
          ],
        ),
      );
      await page.goto('/en/dashboard/');
      await waitForData(page);
      await expect(page.locator('[data-testid=dash-grid] .cl-chart[data-rendered]')).toHaveCount(
        3,
        { timeout: 60_000 },
      );
      await page.waitForTimeout(500);
      await expect(page.getByTestId('dash-grid')).toHaveScreenshot(`dashboard-cohort-${mode}.png`);
    });
});
